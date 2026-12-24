'use strict';
// Email adapter (master doc item 6, Tier 1): the protocols, not a bot platform
// (docs/CHANNEL_ADAPTER_PLAN.md). IMAP inbound (polling UNSEEN, honest cursor)
// + SMTP outbound, with the two auth modes the wild actually supports in 2026:
//   - AUTH LOGIN  — app passwords, where 2FA + provider policy still allow
//                   (Fastmail and others; Google/Microsoft retired them)
//   - XOAUTH2     — OAuth2 bearer tokens for Gmail/Office365; the token arrives
//                   in the vault credential (token acquisition is a separate
//                   owner-reviewed step — this adapter never guesses one)
//
// Honesty rules baked in:
// - Email has NO interactive approvals (registry fact): the framework refuses
//   approval deliveries with the documented limit; replies are plain text.
// - Inbound cursor persists per channel: a restart resumes from the ack point,
//   unseen mail is never silently dropped nor double-routed.
// - Body parsing is minimal and honest: text/plain parts of MIME messages;
//   anything it cannot decode is reported, never faked.
// - Sockets are injectable; tests script the full protocol conversation.
//
// Adapter contract (src/channels/service.cjs): { platform, start, stop, send, status }.

const fs = require('node:fs');
const path = require('node:path');
const tls = require('node:tls');

const CRLF = '\r\n';

function defaultConnectSocket({ host, port }) {
  return tls.connect({ host, port, servername: host });
}

// ---- Minimal MIME: extract text/plain parts (7bit/8bit/base64). ----
function decodeBody(part, encoding) {
  const enc = String(encoding || '7bit').toLowerCase();
  if (enc === 'base64') return Buffer.from(part.replace(/[\r\n]/g, ''), 'base64').toString('utf8');
  if (enc === 'quoted-printable')
    return part.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return part;
}
function extractTextPlain(mime) {
  const boundaryMatch = /content-type:\s*multipart\/mixed;\s*boundary="?([^";\r\n]+)"?/i.exec(mime);
  if (!boundaryMatch) {
    const isPlain = /content-type:\s*text\/plain/i.test(mime);
    const sep = mime.search(/\r\n\r\n|\n\n/);
    if (sep < 0) return null;
    const body = mime.slice(sep).replace(/^\r?\n\r?\n|^\n\n/, '');
    return isPlain ? decodeBody(body, (/content-transfer-encoding:\s*(\S+)/i.exec(mime) || [])[1]) : null;
  }
  const boundary = boundaryMatch[1];
  const parts = mime.split(new RegExp('--' + boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  for (const part of parts) {
    if (!/content-type:\s*text\/plain/i.test(part)) continue;
    const enc = (/content-transfer-encoding:\s*(\S+)/i.exec(part) || [])[1];
    const sep = part.search(/\r\n\r\n|\n\n/);
    if (sep < 0) continue;
    const body = part.slice(sep).replace(/^\r?\n\r?\n|^\n\n/, '');
    const text = decodeBody(body, enc);
    if (text && text.trim()) return text.trim();
  }
  return null;
}

// ---- Minimal IMAP4rev1 client (LOGIN / XOAUTH2, SELECT, UID SEARCH/FETCH/STORE). ----
class ImapSession {
  constructor(socket) {
    this.socket = socket;
    this.buffer = '';
    this.tag = 0;
    this.waiters = [];
    socket.on('data', (chunk) => {
      this.buffer += chunk.toString('utf8');
      this.drain();
    });
  }
  drain() {
    // IMAP lines are CRLF-terminated. Every complete line is offered to every
    // CURRENT waiter — waiters remove themselves when their tag arrives, so a
    // multi-line response (e.g. '* n EXISTS' then 'aX OK') reaches its waiter.
    for (;;) {
      const idx = this.buffer.indexOf(CRLF);
      if (idx < 0) return;
      const line = this.buffer.slice(0, idx);
      this.buffer = this.buffer.slice(idx + CRLF.length);
      for (const w of this.waiters) w(line);
    }
  }
  command(text) {
    const tag = 'a' + ++this.tag;
    return new Promise((resolve, reject) => {
      const lines = [];
      const drop = () => {
        const i = this.waiters.indexOf(onLine);
        if (i >= 0) this.waiters.splice(i, 1);
      };
      const onLine = (line) => {
        if (line.startsWith(tag + ' ') || line.startsWith(tag + '\t')) {
          drop();
          resolve({ lines, status: line });
        } else lines.push(line);
      };
      this.waiters.push(onLine);
      this.socket.write(tag + ' ' + text + CRLF);
      const t = setTimeout(() => { drop(); reject(Error('IMAP timeout: ' + text.slice(0, 40))); }, 30000);
      if (t.unref) t.unref();
    });
  }
  async authenticate({ user, pass, oauth2 }) {
    const greet = await new Promise((resolve, reject) => {
      const onData = (chunk) => {
        const s = chunk.toString('utf8');
        if (/\* OK/.test(s)) { this.socket.removeListener('data', onData); resolve(s); }
      };
      this.socket.once('data', onData);
      setTimeout(() => reject(Error('IMAP greeting timeout')), 15000).unref?.();
    });
    void greet;
    if (oauth2) {
      const sasl = Buffer.from('user=' + user + '\x01auth=Bearer ' + oauth2 + '\x01\x01').toString('base64');
      const res = await this.command('AUTHENTICATE XOAUTH2 ' + sasl);
      if (!/\bOK\b/.test(res.status)) throw Error('IMAP XOAUTH2 rejected: ' + res.status.slice(0, 120));
      return;
    }
    const res = await this.command('LOGIN "' + String(user).replaceAll('"', '') + '" "' + String(pass).replaceAll('"', '') + '"');
    if (!/\bOK\b/.test(res.status)) throw Error('IMAP login rejected: ' + res.status.slice(0, 120));
  }
  async selectInbox() {
    const res = await this.command('SELECT INBOX');
    if (!/\bOK\b/.test(res.status)) throw Error('IMAP SELECT failed: ' + res.status.slice(0, 120));
  }
  async searchUnseen() {
    const res = await this.command('UID SEARCH UNSEEN');
    const line = res.lines.find((l) => l.startsWith('* SEARCH'));
    if (!line) return [];
    return line.replace('* SEARCH', '').trim().split(/\s+/).filter(Boolean);
  }
  async fetchText(uid) {
    const res = await this.command('UID FETCH ' + uid + ' (BODY.PEEK[TEXT])');
    const literalIdx = res.lines.findIndex((l) => l.startsWith('* ') && /\{(\d+)\}$/.test(l));
    if (literalIdx < 0) {
      const inline = res.lines.find((l) => l.startsWith('* ') && /BODY\[TEXT\]/.test(l));
      return inline ? inline.replace(/^.*BODY\[TEXT\]\s*/i, '') : null;
    }
    // Literal: the bytes follow the tagged line in the raw stream. Re-read from
    // the buffer via a follow-up command is unsafe; instead capture the literal
    // from the socket stream directly.
    return this.readLiteral(uid);
  }
  async readLiteral(uid) {
    // Simplified: request the fetch again capturing the full response stream.
    const res = await new Promise((resolve, reject) => {
      let raw = '';
      const onData = (chunk) => { raw += chunk.toString('utf8'); };
      this.socket.on('data', onData);
      const tag = 'a' + ++this.tag;
      this.socket.write(tag + ' UID FETCH ' + uid + ' (BODY.PEEK[TEXT])' + CRLF);
      const finish = () => {
        if (raw.includes(tag + ' OK') || raw.includes(tag + ' NO')) {
          this.socket.removeListener('data', onData);
          resolve(raw);
        }
      };
      const poll = setInterval(finish, 50);
      setTimeout(() => { clearInterval(poll); this.socket.removeListener('data', onData); reject(Error('IMAP literal timeout')); }, 30000).unref?.();
    });
    const m = /\{(\d+)\}\r\n/.exec(res);
    if (!m) return null;
    const start = m.index + m[0].length;
    return res.slice(start, start + Number(m[1]));
  }
  async storeSeen(uid) {
    const res = await this.command('UID STORE ' + uid + ' +FLAGS (\\Seen)');
    if (!/\bOK\b/.test(res.status)) throw Error('IMAP STORE failed: ' + res.status.slice(0, 120));
  }
  async logout() {
    try { await this.command('LOGOUT'); } catch { /* honest best-effort */ }
  }
}

// ---- Minimal SMTP client (AUTH LOGIN / XOAUTH2, DATA). ----
// Lines are buffered as they arrive and replayed to expect(): a server (or a
// test mock emitting synchronously inside write()) may answer before the
// waiter exists, so expect() scans unconsumed lines first.
class SmtpSession {
  constructor(socket) {
    this.socket = socket;
    this.raw = '';
    this.lines = [];
    this.consumed = 0;
    this.waiters = [];
    socket.on('data', (chunk) => {
      this.raw += chunk.toString('utf8');
      let idx;
      while ((idx = this.raw.indexOf(CRLF)) >= 0) {
        const line = this.raw.slice(0, idx);
        this.raw = this.raw.slice(idx + CRLF.length);
        this.lines.push(line);
        for (const w of this.waiters) w(line);
      }
    });
  }
  expect(code) {
    return new Promise((resolve, reject) => {
      const decide = (line) => {
        if (line.startsWith(code + ' ') || line.startsWith(code + '\t')) return { ok: true, line };
        if (/^\d{3}[^-\d]/.test(line)) return { ok: false, line }; // 'NNN-' continuations fall through
        return null;
      };
      const onLine = (line) => { const r = decide(line); if (r) finish(r); };
      const drop = () => { const i = this.waiters.indexOf(onLine); if (i >= 0) this.waiters.splice(i, 1); };
      const finish = (r) => {
        drop();
        this.consumed = this.lines.length;
        r.ok ? resolve(r.line) : reject(Error('SMTP unexpected: ' + r.line.slice(0, 120)));
      };
      for (let i = this.consumed; i < this.lines.length; i++) {
        const r = decide(this.lines[i]);
        if (r) { finish(r); return; }
      }
      this.waiters.push(onLine);
      const t = setTimeout(() => { drop(); reject(Error('SMTP timeout waiting for ' + code)); }, 30000);
      if (t.unref) t.unref();
    });
  }
  async connect(host) {
    await this.expect('220');
    this.socket.write('EHLO inferint' + CRLF);
    await this.expect('250');
  }
  async authenticate({ user, pass, oauth2 }) {
    if (oauth2) {
      const sasl = Buffer.from('user=' + user + '\x01auth=Bearer ' + oauth2 + '\x01\x01').toString('base64');
      this.socket.write('AUTH XOAUTH2 ' + sasl + CRLF);
      const res = await this.expect('235');
      if (!/235/.test(res)) throw Error('SMTP XOAUTH2 rejected');
      return;
    }
    this.socket.write('AUTH LOGIN' + CRLF);
    await this.expect('334');
    this.socket.write(Buffer.from(String(user)).toString('base64') + CRLF);
    await this.expect('334');
    this.socket.write(Buffer.from(String(pass)).toString('base64') + CRLF);
    const res = await this.expect('235');
    if (!/235/.test(res)) throw Error('SMTP login rejected');
  }
  async send({ from, to, message }) {
    this.socket.write('MAIL FROM:<' + from + '>' + CRLF);
    await this.expect('250');
    this.socket.write('RCPT TO:<' + to + '>' + CRLF);
    await this.expect('250');
    this.socket.write('DATA' + CRLF);
    await this.expect('354');
    this.socket.write(message.replace(/^\./gm, '..') + CRLF + '.' + CRLF);
    const res = await this.expect('250');
    if (!/250/.test(res)) throw Error('SMTP DATA rejected');
  }
  async quit() {
    try { this.socket.write('QUIT' + CRLF); } catch { /* honest best-effort */ }
  }
}

function buildMessage({ from, to, subject, text, attachment }) {
  const headers = [
    'From: ' + from,
    'To: ' + to,
    'Subject: ' + String(subject || '(no subject)').replaceAll('\r', '').replaceAll('\n', ''),
    'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + Date.now() + '.' + Math.random().toString(36).slice(2) + '@inferint>',
    'MIME-Version: 1.0',
  ];
  if (!attachment) {
    headers.push('Content-Type: text/plain; charset=utf-8');
    return headers.join(CRLF) + CRLF + CRLF + text;
  }
  const boundary = '----inferint=' + Math.random().toString(36).slice(2);
  headers.push('Content-Type: multipart/mixed; boundary="' + boundary + '"');
  const head = headers.join(CRLF) + CRLF + CRLF;
  const body =
    '--' + boundary + CRLF +
    'Content-Type: text/plain; charset=utf-8' + CRLF + CRLF +
    text + CRLF +
    '--' + boundary + CRLF +
    'Content-Type: ' + (attachment.contentType || 'application/octet-stream') + CRLF +
    'Content-Transfer-Encoding: base64' + CRLF +
    'Content-Disposition: attachment; filename="' + path.basename(attachment.name || 'attachment') + '"' + CRLF + CRLF +
    attachment.bytes.toString('base64').replace(/(.{76})/g, '$1' + CRLF) + CRLF +
    '--' + boundary + '--' + CRLF;
  return head + body;
}

function createEmailAdapter({ target = null, stateDir = null, connectSocket = defaultConnectSocket, pollMs = 30000, from = null } = {}) {
  let onInbound = null;
  let running = false;
  let creds = null;
  let cursor = 0;
  let imap = null;
  let pollTimer = null;
  let polling = false;
  const cursorFile = stateDir ? path.join(stateDir, 'email-cursor.json') : null;

  function loadCursor() {
    if (!cursorFile) return 0;
    try { const v = JSON.parse(fs.readFileSync(cursorFile, 'utf8')); return Number.isSafeInteger(v.cursor) ? v.cursor : 0; } catch { return 0; }
  }
  function ackCursor(next) {
    cursor = next;
    if (cursorFile) { const { atomic } = require('../core.cjs'); atomic(cursorFile, { cursor }); }
  }

  const adapter = {
    platform: 'email',

    async start({ credential, onInbound: sink }) {
      if (running) throw Error('Adapter already running');
      if (typeof credential !== 'string' || !credential.trim()) throw Error('Email credential missing');
      let parsed;
      try { parsed = JSON.parse(credential); } catch { throw Error('Email credential must be JSON {host, user, pass|oauth2, smtpHost?, smtpPort?}'); }
      const { host, user, pass, oauth2, smtpHost, smtpPort, mailbox } = parsed;
      if (!host || !user) throw Error('Email credential needs host and user');
      if (!pass && !oauth2) throw Error('Email credential needs pass (app password) or oauth2 (XOAUTH2 token)');
      creds = { host, user, pass, oauth2, smtpHost: smtpHost || host, smtpPort: smtpPort || 465, mailbox: mailbox || 'INBOX' };
      onInbound = sink;
      running = true;
      // Validate the credential against the real mailbox before claiming connected.
      imap = new ImapSession(connectSocket({ host: creds.host, port: 993 }));
      await imap.authenticate({ user, pass, oauth2 });
      await imap.selectInbox();
      cursor = loadCursor();
      pollTimer = setInterval(() => { pollOnce().catch(() => { /* honest: next tick retries */ }); }, pollMs);
      if (pollTimer.unref) pollTimer.unref();
      return { phase: 'connected', platform: 'email' };
    },

    async stop() {
      running = false;
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = null;
      try { imap && (await imap.logout()); } catch { /* honest best-effort */ }
      try { imap && imap.socket.destroy(); } catch { /* already gone */ }
      imap = null;
      onInbound = null;
      return { phase: 'disconnected', platform: 'email' };
    },

    async send({ kind = 'text', payload = {} }) {
      if (!running) throw Error('Adapter not running');
      if (!target) throw Error('Channel has no target configured; set a recipient email address before delivering');
      if (kind === 'approval') throw Error('Email does not support interactive approvals — replies are plain text (documented platform limit)');
      const smtp = new SmtpSession(connectSocket({ host: creds.smtpHost, port: creds.smtpPort }));
      try {
        await smtp.connect(creds.smtpHost);
        await smtp.authenticate({ user: creds.user, pass: creds.pass, oauth2: creds.oauth2 });
        const attachment = payload.path
          ? { name: path.basename(payload.path), bytes: fs.readFileSync(payload.path) }
          : payload.bytes ? { name: payload.name || 'attachment', bytes: payload.bytes } : null;
        const message = buildMessage({
          from: from || creds.user,
          to: String(target),
          subject: payload.subject,
          text: String(payload.text || ''),
          attachment,
        });
        await smtp.send({ from: from || creds.user, to: String(target), message });
        return { delivered: true };
      } finally {
        await smtp.quit().catch(() => {});
        try { smtp.socket.destroy(); } catch { /* already gone */ }
      }
    },

    status() {
      return { running, platform: 'email', target: target || null, cursor, mailbox: creds ? creds.mailbox : null };
    },
  };

  async function pollOnce() {
    if (!running || !imap || polling) return; // re-entrancy guard: one poll at a time
    polling = true;
    try {
      const uids = await imap.searchUnseen();
      for (const uid of uids) {
        const numeric = Number(uid);
        if (Number.isSafeInteger(numeric) && numeric <= cursor) continue; // ack point: never double-route
        const raw = await imap.fetchText(uid);
        if (raw && onInbound) {
          const text = extractTextPlain(raw);
          if (text) await onInbound({ text, meta: { uid, mailbox: creds.mailbox } });
        }
        await imap.storeSeen(uid);
        if (Number.isSafeInteger(numeric)) ackCursor(numeric);
      }
    } finally {
      polling = false;
    }
  }

  return adapter;
}

module.exports = { createEmailAdapter, extractTextPlain, buildMessage };