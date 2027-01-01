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
// Reliability-hardened 2026-12-31 (confirmed-defect slice; every fix is pinned
// by a regression test in test/email.test.cjs):
// - MIME: recursive part walker (mixed/alternative/related), text/plain
//   preferred with an honest html-stripped fallback (flagged html:true, never
//   presented as plain text); charset-aware base64/quoted-printable decoding
//   at the BYTE level; RFC 2047 encoded-word headers. The old parser only
//   understood multipart/mixed and fed Gmail-style multipart/alternative mail
//   through as raw MIME soup with boundary markers; QP-encoded UTF-8 came
//   back mojibake.
// - IMAP literals are sliced by BYTE count (they ARE byte counts) from a
//   binary-safe reader. The old reader sliced CHARACTERS, corrupting every
//   non-ASCII message and appending protocol tail garbage to the body.
// - The channel survives network/provider drops: socket close/error triggers
//   reconnect with exponential backoff (fast attempts, then a slow 5-minute
//   cadence — never a silent give-up); polling never runs against a dead
//   socket; status() reports phase + lastError + attempts honestly.
// - One bad message never stalls the inbox: per-uid bounded retries, then a
//   DURABLE skip record (email-skips.jsonl) + seen-mark — a documented loss,
//   never a silent one, and the queue keeps moving. The ack cursor only
//   advances past uids that left the unseen queue (failed uids hold it back
//   so a restart never skips unprocessed mail).
// - Oversized messages are recorded + marked seen instead of stalling.
// - Inbound meta carries from/subject/date (structured context, never faked).
// - Outbound: attachment size cap enforced BEFORE reading/sending (honest
//   error); one transient retry (network/421) before surfacing the failure;
//   a failure after the message was handed to DATA is never retried (no
//   duplicate sends).
// - XOAUTH2 tokens are static vault credentials; refresh = an owner-side
//   credential rotation (reconnect picks up the new token). Documented limit.
//
// Honesty rules baked in:
// - Email has NO interactive approvals (registry fact): the framework refuses
//   approval deliveries with the documented limit; replies are plain text.
// - Inbound cursor persists per channel: a restart resumes from the ack point,
//   unseen mail is never silently dropped nor double-routed.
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

// ---- Charsets (TextDecoder names; honest fallbacks, never fabricated) ----
function decoderFor(charset) {
  const cs = String(charset || 'utf-8').toLowerCase().replace(/['"]/g, '').trim();
  const map = {
    utf8: 'utf-8', 'utf-8': 'utf-8', ucs2: 'utf-16le', ucs_2: 'utf-16le',
    ascii: 'latin1', 'us-ascii': 'latin1',
    'iso-8859-1': 'latin1', 'iso-8859-2': 'latin1', 'iso-8859-15': 'latin1',
    latin1: 'latin1', cp819: 'latin1',
    'windows-1252': 'windows-1252', cp1252: 'windows-1252', 'windows-1253': 'windows-1252',
  };
  const name = map[cs] || 'utf-8';
  try { return new TextDecoder(name); } catch { return new TextDecoder('utf-8'); }
}

// ---- Minimal MIME: recursive part walker, text/plain preferred ----
function parseHeaderBlock(block) {
  // RFC 5322 header block: `Key: value`; continuation lines start with space/tab.
  const headers = new Map();
  const lines = String(block).split(/\r?\n/);
  let key = null;
  for (const line of lines) {
    if (!line) continue;
    if (/^[ \t]/.test(line) && key) {
      headers.set(key, headers.get(key) + ' ' + line.trim());
      continue;
    }
    const m = /^([!-9;-~]+):\s*(.*)$/.exec(line);
    if (m) { key = m[1].toLowerCase(); if (!headers.has(key)) headers.set(key, m[2]); }
    else key = null;
  }
  return headers;
}

function decodeHeaderValue(value) {
  // RFC 2047 encoded-words: =?charset?B|Q?data?= (B = base64, Q = QP-like with
  // underscores as spaces). Unknown charsets fall back to utf-8 honestly.
  // Trailing whitespace after a final encoded-word is insignificant (real mail
  // has it), so the decoded value is trimmed.
  const decoded = String(value == null ? '' : value).replace(
    /=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g,
    (whole, charset, enc, data) => {
      try {
        if (enc.toUpperCase() === 'B') {
          return decoderFor(charset).decode(Buffer.from(data, 'base64'));
        }
        const bytes = decodeQPBytes(Buffer.from(data.replace(/_/g, ' '), 'latin1'));
        return decoderFor(charset).decode(bytes);
      } catch { return whole; }
    },
  );
  return decoded.trim();
}

function decodeQPBytes(buf) {
  // Quoted-printable at the BYTE level: soft breaks (=CRLF / =LF) removed,
  // =XX -> the byte it names. Multi-byte UTF-8 sequences survive intact.
  const out = [];
  for (let i = 0; i < buf.length; i++) {
    const c = buf[i];
    if (c !== 0x3d) { out.push(c); continue; } // '='
    if (i + 2 < buf.length && /^[0-9A-Fa-f]{2}$/.test(buf.subarray(i + 1, i + 3).toString('latin1'))) {
      out.push(parseInt(buf.subarray(i + 1, i + 3).toString('latin1'), 16));
      i += 2;
      continue;
    }
    if (buf[i + 1] === 0x0d && buf[i + 2] === 0x0a) { i += 2; continue; } // soft break CRLF
    if (buf[i + 1] === 0x0a) { i += 1; continue; } // soft break LF
    out.push(c);
  }
  return Buffer.from(out);
}

function decodeBodyBytes(buf, transferEncoding) {
  const enc = String(transferEncoding || '7bit').toLowerCase().trim();
  if (enc === 'base64') {
    const ascii = buf.toString('latin1').replace(/[\r\n\t ]+/g, '');
    return Buffer.from(ascii, 'base64');
  }
  if (enc === 'quoted-printable') return decodeQPBytes(buf);
  return buf; // 7bit / 8bit / binary / unknown: passthrough (honest)
}

function splitHeadersAndBody(raw) {
  // First blank line separates headers from body. Handles CRLF and LF variants.
  const i = raw.indexOf('\r\n\r\n');
  const j = raw.indexOf('\n\n');
  let cut;
  if (i >= 0 && j >= 0) cut = Math.min(i, j);
  else cut = i >= 0 ? i : j;
  if (cut < 0) return { headers: parseHeaderBlock(raw.toString('utf8')), body: Buffer.alloc(0) };
  const sepLen = raw[cut] === 0x0d ? 4 : 2;
  return {
    headers: parseHeaderBlock(raw.subarray(0, cut).toString('utf8')),
    body: raw.subarray(cut + sepLen),
  };
}

function splitMultipart(buf, boundary) {
  // Line-exact boundary scan: a line equal to `--boundary` ends a part and
  // starts the next; `--boundary--` ends the multipart. Preamble/epilogue
  // discarded. Line separators are re-emitted as CRLF (normalisation).
  const marker = Buffer.from('--' + boundary);
  const terminator = Buffer.from('--' + boundary + '--');
  const parts = [];
  let current = null;
  let off = 0;
  while (off < buf.length) {
    const nl = buf.indexOf(0x0a, off);
    const lineEnd = nl < 0 ? buf.length : nl;
    let line = buf.subarray(off, lineEnd);
    if (line.length && line[line.length - 1] === 0x0d) line = line.subarray(0, line.length - 1);
    if (nl < 0) {
      if (current) current.push(Buffer.concat([line, CRLF_BUF()]));
      break;
    }
    if (line.equals(marker)) {
      if (current) parts.push(Buffer.concat(current));
      current = [];
    } else if (line.equals(terminator)) {
      if (current) parts.push(Buffer.concat(current));
      current = null;
      break;
    } else if (current) {
      current.push(Buffer.concat([line, CRLF_BUF()]));
    }
    off = nl + 1;
  }
  if (current) parts.push(Buffer.concat(current));
  return parts;
}
const CRLF_BUF = () => Buffer.from('\r\n');

function contentTypeOf(headers) {
  const raw = headers.get('content-type') || '';
  const m = /^([^;\s]+)(?:;([^]*))?$/.exec(raw.trim());
  const type = m ? m[1].toLowerCase() : 'text/plain'; // RFC default for bare bodies
  const params = new Map();
  if (m && m[2]) {
    for (const pm of m[2].matchAll(/([^;\s]+)\s*=\s*(?:"([^"]*)"|([^;\s]*))/g)) {
      params.set(pm[1].toLowerCase(), (pm[2] !== undefined ? pm[2] : pm[3] || '').trim());
    }
  }
  return { type, params };
}

// Extract { text, html } — the FIRST text/plain part wins (alternative parts
// are ordered worst-to-best and plain usually precedes html); if the message
// is html-only, the first text/html part is returned with html:true and tags
// stripped (an honest approximation, flagged — never presented as plain text).
// Returns null when there is no routable text (attachments-only, undecodable).
function extractTextPlain(raw, { maxPartBytes = 2 * 1024 * 1024, maxParts = 64 } = {}) {
  if (!Buffer.isBuffer(raw)) raw = Buffer.from(String(raw), 'utf8');
  let seen = 0;
  let htmlFallback = null;
  function walk(buf, headers) {
    if (++seen > maxParts) return null;
    const { type, params } = contentTypeOf(headers);
    if (type.startsWith('multipart/')) {
      const boundary = params.get('boundary');
      if (!boundary) return null;
      for (const part of splitMultipart(buf, boundary)) {
        const { headers: ph, body } = splitHeadersAndBody(part);
        const result = walk(body, ph);
        if (result) return result;
      }
      return null;
    }
    if (buf.length > maxPartBytes) return null; // oversized part: honest null
    const text = decodeBodyBytes(buf, headers.get('content-transfer-encoding'));
    if (type === 'text/plain') {
      const decoded = decoderFor(params.get('charset')).decode(text);
      if (decoded && decoded.trim()) return { text: decoded.trim(), html: false };
      return null;
    }
    if (type === 'text/html') {
      const decoded = decoderFor(params.get('charset')).decode(text);
      if (!htmlFallback && decoded && decoded.trim()) htmlFallback = { text: decoded, html: true };
      return null; // keep walking: a plain part later in the message wins
    }
    return null; // attachments and other types: not routable text
  }
  const { headers, body } = splitHeadersAndBody(raw);
  const plain = walk(body, headers);
  if (plain) return plain;
  if (htmlFallback) {
    const stripped = htmlFallback.text
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return stripped ? { text: stripped, html: true } : null;
  }
  return null;
}

// Structured inbound context: From / Subject / Date (RFC 2047 decoded).
function extractHeaders(raw) {
  if (!Buffer.isBuffer(raw)) raw = Buffer.from(String(raw), 'utf8');
  const { headers } = splitHeadersAndBody(raw);
  return {
    from: headers.has('from') ? decodeHeaderValue(headers.get('from')) : null,
    subject: headers.has('subject') ? decodeHeaderValue(headers.get('subject')) : null,
    date: headers.has('date') ? decodeHeaderValue(headers.get('date')) : null,
  };
}

// ---- IMAP literal parsing (byte-exact) ----
function hasTaggedLine(buf, tag) {
  // True when a tagged completion line (tag + OK|NO|BAD) is present. A final
  // unterminated line still counts (the literal precedes the tagged line, so
  // everything needed is already accumulated).
  let off = 0;
  while (off < buf.length) {
    const nl = buf.indexOf(0x0a, off);
    const complete = nl >= 0;
    const end = complete ? nl : buf.length;
    let line = buf.subarray(off, end);
    if (line.length && line[line.length - 1] === 0x0d) line = line.subarray(0, line.length - 1);
    const s = line.toString('utf8');
    if (s.startsWith(tag + ' ') && new RegExp('^' + tag + ' (OK|NO|BAD)(\\b|$)').test(s)) return true;
    if (!complete) break;
    off = nl + 1;
  }
  return false;
}

function parseFetchLiteral(raw, maxBytes) {
  // Walk lines with byte offsets; on the `* N FETCH ... {SIZE}` announcement,
  // slice SIZE BYTES right after that line's terminator.
  let off = 0;
  while (off < raw.length) {
    const nl = raw.indexOf(0x0a, off);
    const end = nl < 0 ? raw.length : nl;
    let line = raw.subarray(off, end);
    if (line.length && line[line.length - 1] === 0x0d) line = line.subarray(0, line.length - 1);
    const s = line.toString('utf8');
    const m = /^\* \d+ FETCH\b.*\{(\d+)\}\s*$/.exec(s);
    if (m) {
      const n = Number(m[1]);
      if (!Number.isSafeInteger(n) || n < 0) return null;
      if (n > maxBytes) return { tooLarge: n };
      const start = end + (nl < 0 ? 0 : 1); // first byte after this line's CRLF
      if (raw.length < start + n) return null; // stream ended mid-literal: honest null
      return raw.subarray(start, start + n);
    }
    if (nl < 0) break;
    off = nl + 1;
  }
  return null;
}

// ---- Minimal IMAP4rev1 client (LOGIN / XOAUTH2, SELECT, UID SEARCH/FETCH/STORE).
// Binary-safe: lines are decoded for matching; literals are sliced by byte
// count from the raw stream (IMAP literal sizes are byte counts).
class ImapSession {
  constructor(socket) {
    this.socket = socket;
    this.buf = Buffer.alloc(0);
    this.tag = 0;
    this.waiters = [];
    this.closed = false;
    socket.on('data', (chunk) => {
      this.buf = Buffer.concat([this.buf, chunk]);
      this.drain();
    });
    const markClosed = () => { this.closed = true; };
    socket.on('close', markClosed);
    socket.on('error', markClosed);
  }
  drain() {
    // IMAP lines are CRLF-terminated. Every complete line is offered to every
    // CURRENT waiter — waiters remove themselves when their tag arrives, so a
    // multi-line response (e.g. '* n EXISTS' then 'aX OK') reaches its waiter.
    for (;;) {
      const idx = this.buf.indexOf('\r\n');
      if (idx < 0) return;
      const line = this.buf.subarray(0, idx).toString('utf8');
      this.buf = this.buf.subarray(idx + 2);
      for (const w of [...this.waiters]) w(line);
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
  async greeting() {
    // The server greeting arrives unsolicited and may be split across chunks;
    // accumulate until '* OK' (never a single-chunk guess).
    return new Promise((resolve, reject) => {
      let acc = '';
      const cleanup = () => {
        clearTimeout(timer);
        this.socket.removeListener('data', onData);
        this.socket.removeListener('close', onClose);
      };
      const onData = (chunk) => {
        acc += chunk.toString('utf8');
        if (/\* OK/.test(acc)) { cleanup(); resolve(acc); }
      };
      const onClose = () => { cleanup(); reject(Error('IMAP connection closed before greeting')); };
      const timer = setTimeout(() => { cleanup(); reject(Error('IMAP greeting timeout')); }, 15000);
      this.socket.on('data', onData);
      this.socket.on('close', onClose);
      if (this.closed) { cleanup(); reject(Error('IMAP connection closed before greeting')); }
    });
  }
  async authenticate({ user, pass, oauth2 }) {
    await this.greeting();
    if (oauth2) {
      const sasl = Buffer.from('user=' + user + '\x01auth=Bearer ' + oauth2 + '\x01\x01').toString('base64');
      const res = await this.command('AUTHENTICATE XOAUTH2 ' + sasl);
      if (!/\bOK\b/.test(res.status)) throw Error('IMAP XOAUTH2 rejected: ' + res.status.slice(0, 120));
      return;
    }
    const res = await this.command('LOGIN "' + String(user).replaceAll('"', '') + '" "' + String(pass).replaceAll('"', '') + '"');
    if (!/\bOK\b/.test(res.status)) throw Error('IMAP login rejected: ' + res.status.slice(0, 120));
  }
  async selectMailbox(mailbox) {
    const name = String(mailbox || 'INBOX');
    const res = await this.command('SELECT ' + (name === 'INBOX' ? 'INBOX' : '"' + name.replaceAll('"', '') + '"'));
    if (!/\bOK\b/.test(res.status)) throw Error('IMAP SELECT failed: ' + res.status.slice(0, 120));
  }
  async searchUnseen() {
    const res = await this.command('UID SEARCH UNSEEN');
    const line = res.lines.find((l) => l.startsWith('* SEARCH'));
    if (!line) return [];
    return line.replace('* SEARCH', '').trim().split(/\s+/).filter(Boolean);
  }
  // Byte-exact literal fetch: attach the collector BEFORE the write (a mock or
  // fast server may answer synchronously inside write()), accumulate raw bytes
  // until the tagged completion line, then slice the announced literal by
  // BYTE count. Returns: Buffer (the literal), null (no literal / vanished),
  // or { tooLarge: n } when the server announces more than maxBytes.
  async fetchLiteral(uid, maxBytes) {
    if (this.closed) throw Error('IMAP connection closed');
    const tag = 'a' + ++this.tag;
    const collected = this.collectRaw(tag, 30000);
    this.socket.write(tag + ' UID FETCH ' + uid + ' (BODY.PEEK[TEXT])' + CRLF);
    const raw = await collected;
    return parseFetchLiteral(raw, maxBytes);
  }
  collectRaw(tag, timeoutMs) {
    return new Promise((resolve, reject) => {
      let acc = Buffer.alloc(0);
      let settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        this.socket.removeListener('data', onData);
        this.socket.removeListener('close', onClose);
      };
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        cleanup();
        error ? reject(error) : resolve(value);
      };
      const onData = (chunk) => {
        acc = Buffer.concat([acc, chunk]);
        if (hasTaggedLine(acc, tag)) { finish(null, acc); return; }
        if (this.closed) finish(Error('IMAP connection closed mid-response'));
      };
      const onClose = () => finish(Error('IMAP connection closed mid-response'));
      const timer = setTimeout(() => finish(Error('IMAP literal timeout')), timeoutMs);
      if (timer.unref) timer.unref();
      this.socket.on('data', onData);
      this.socket.on('close', onClose);
      if (this.closed) finish(Error('IMAP connection closed'));
    });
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
      // finish records the MATCHED line's index, not the buffer end: lines that
      // arrived after it in the same chunk belong to later commands and must
      // stay visible to the next expect() (a pipelined '250' after a '334'
      // challenge was being discarded, stranding the send until timeout).
      const onLine = (line) => { const r = decide(line); if (r) finish(r, this.lines.length - 1); };
      const drop = () => { const i = this.waiters.indexOf(onLine); if (i >= 0) this.waiters.splice(i, 1); };
      const finish = (r, matchedIndex) => {
        drop();
        this.consumed = matchedIndex + 1;
        r.ok ? resolve(r.line) : reject(Error('SMTP unexpected: ' + r.line.slice(0, 120)));
      };
      for (let i = this.consumed; i < this.lines.length; i++) {
        const r = decide(this.lines[i]);
        if (r) { finish(r, i); return; }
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
  async send({ from, to, message, onBeforeData }) {
    this.socket.write('MAIL FROM:<' + from + '>' + CRLF);
    await this.expect('250');
    this.socket.write('RCPT TO:<' + to + '>' + CRLF);
    await this.expect('250');
    this.socket.write('DATA' + CRLF);
    await this.expect('354');
    if (onBeforeData) onBeforeData(); // the message is about to be committed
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function createEmailAdapter({
  target = null,
  stateDir = null,
  connectSocket = defaultConnectSocket,
  pollMs = 30000,
  from = null,
  maxInboundBytes = 10 * 1024 * 1024,
  maxRetriesPerUid = 3,
  maxReconnects = 8,
  reconnectBaseMs = 1000,
  smtpMaxAttachmentBytes = 20 * 1024 * 1024,
  sleepFn = sleep,
} = {}) {
  let onInbound = null;
  let running = false;
  let creds = null;
  let cursor = 0;
  let imap = null;
  let pollTimer = null;
  let polling = false;
  let phase = 'disconnected'; // disconnected | connected | reconnecting
  let lastError = null;
  let reconnectAttempts = 0;
  let reconnectTimer = null;
  const uidFailures = new Map();
  const routedUids = new Set(); // uids whose inbound routing already succeeded this session — never re-routed, even if the seen-mark or ack fails later (duplicate answers are worse than a documented retry)
  const cursorFile = stateDir ? path.join(stateDir, 'email-cursor.json') : null;
  const skipsFile = stateDir ? path.join(stateDir, 'email-skips.jsonl') : null;

  function loadCursor() {
    if (!cursorFile) return 0;
    try { const v = JSON.parse(fs.readFileSync(cursorFile, 'utf8')); return Number.isSafeInteger(v.cursor) ? v.cursor : 0; } catch { return 0; }
  }
  function ackCursor(next) {
    if (!Number.isSafeInteger(next) || next < cursor) return; // never rewind
    cursor = next;
    // Prune routing memory for uids the cursor now covers: pollOnce skips
    // uids <= cursor, so their routedUids entries are dead weight — without
    // this the set grows with every message for the life of the connection.
    for (const uid of routedUids) if (Number(uid) <= cursor) routedUids.delete(uid);
    if (cursorFile) { const { atomic } = require('../core.cjs'); atomic(cursorFile, { cursor }); }
  }
  function recordSkip(entry) {
    lastError = entry.error || lastError;
    if (!skipsFile) return;
    try {
      const { atomic } = require('../core.cjs');
      const existing = fs.existsSync(skipsFile) ? fs.readFileSync(skipsFile, 'utf8') : '';
      const line = JSON.stringify({ at: new Date().toISOString(), ...entry });
      atomic(skipsFile, undefined, existing + line + '\n'); // serialized: append-only JSONL
    } catch { /* the skip is reported in status/lastError regardless */ }
  }

  async function connectOnce() {
    const session = new ImapSession(connectSocket({ host: creds.host, port: 993 }));
    session.socket.on('close', () => {
      if (running && imap === session) scheduleReconnect('IMAP connection closed');
    });
    imap = session;
    await session.authenticate({ user: creds.user, pass: creds.pass, oauth2: creds.oauth2 });
    await session.selectMailbox(creds.mailbox);
    return session;
  }

  function scheduleReconnect(reason) {
    if (!running || reconnectTimer) return;
    reconnectAttempts += 1;
    phase = 'reconnecting';
    lastError = reason;
    // Fast exponential backoff for the first maxReconnects attempts, then a
    // slow 5-minute cadence — the channel never silently gives up; the owner
    // sees phase/lastError in status() and can reconnect manually.
    const delay = reconnectAttempts <= maxReconnects
      ? Math.min(60000, reconnectBaseMs * Math.pow(2, reconnectAttempts - 1))
      : 300000;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      (async () => {
        if (!running) return;
        try {
          if (imap) { try { imap.socket.destroy(); } catch { /* already gone */ } }
          await connectOnce();
          reconnectAttempts = 0;
          phase = 'connected';
          lastError = null;
        } catch (error) {
          lastError = 'reconnect failed: ' + String(error.message || error).slice(0, 200);
          scheduleReconnect(lastError);
        }
      })();
    }, delay);
    if (reconnectTimer.unref) reconnectTimer.unref();
  }

  const adapter = {
    platform: 'email',

    async start({ credential, onInbound: sink }) {
      if (running) throw Error('Adapter already running');
      if (typeof credential !== 'string' || !credential.trim()) throw Error('Email credential missing');
      let parsed;
      try { parsed = JSON.parse(credential); } catch { throw Error('Email credential must be JSON {host, user, pass|oauth2, smtpHost?, smtpPort?}'); }
      const { host, user, pass, oauth2, smtpHost, smtpPort, mailbox, from: credFrom } = parsed;
      if (!host || !user) throw Error('Email credential needs host and user');
      if (!pass && !oauth2) throw Error('Email credential needs pass (app password) or oauth2 (XOAUTH2 token)');
      creds = { host, user, pass, oauth2, smtpHost: smtpHost || host, smtpPort: smtpPort || 465, mailbox: mailbox || 'INBOX', from: credFrom || null };
      onInbound = sink;
      running = true;
      cursor = loadCursor();
      // Validate the credential against the real mailbox before claiming connected.
      try {
        await connectOnce();
      } catch (error) {
        running = false;
        try { imap && imap.socket.destroy(); } catch { /* already gone */ }
        imap = null;
        throw error;
      }
      reconnectAttempts = 0;
      phase = 'connected';
      pollTimer = setInterval(() => { pollOnce().catch(() => { /* honest: next tick retries */ }); }, pollMs);
      if (pollTimer.unref) pollTimer.unref();
      return { phase: 'connected', platform: 'email' };
    },

    async stop() {
      running = false;
      phase = 'disconnected';
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = null;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = null;
      reconnectAttempts = 0;
      uidFailures.clear();
      routedUids.clear();
      try { if (imap && !imap.closed) await imap.logout(); } catch { /* honest best-effort */ }
      try { imap && imap.socket.destroy(); } catch { /* already gone */ }
      imap = null;
      onInbound = null;
      return { phase: 'disconnected', platform: 'email' };
    },

    async send({ kind = 'text', payload = {} }) {
      if (!running) throw Error('Adapter not running');
      if (!target) throw Error('Channel has no target configured; set a recipient email address before delivering');
      if (kind === 'approval') throw Error('Email does not support interactive approvals — replies are plain text (documented platform limit)');
      let attachment = null;
      if (payload.path) {
        const stat = fs.statSync(payload.path);
        if (stat.size > smtpMaxAttachmentBytes) {
          throw Error('Attachment of ' + stat.size + ' bytes exceeds the ' + smtpMaxAttachmentBytes + ' byte outbound limit');
        }
        attachment = { name: path.basename(payload.path), bytes: fs.readFileSync(payload.path) };
      } else if (payload.bytes) {
        if (payload.bytes.length > smtpMaxAttachmentBytes) {
          throw Error('Attachment of ' + payload.bytes.length + ' bytes exceeds the ' + smtpMaxAttachmentBytes + ' byte outbound limit');
        }
        attachment = { name: payload.name || 'attachment', bytes: payload.bytes };
      }
      const message = buildMessage({
        from: creds.from || from || creds.user,
        to: String(target),
        subject: payload.subject,
        text: String(payload.text || ''),
        attachment,
      });
      let lastFailure = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        const smtp = new SmtpSession(connectSocket({ host: creds.smtpHost, port: creds.smtpPort }));
        let dataCommitted = false;
        try {
          await smtp.connect(creds.smtpHost);
          await smtp.authenticate({ user: creds.user, pass: creds.pass, oauth2: creds.oauth2 });
          await smtp.send({
            from: creds.from || from || creds.user,
            to: String(target),
            message,
            onBeforeData: () => { dataCommitted = true; },
          });
          return { delivered: true };
        } catch (error) {
          try { await smtp.quit(); } catch { /* best effort */ }
          try { smtp.socket.destroy(); } catch { /* already gone */ }
          lastFailure = error;
          // One transient retry — but NEVER after the message was committed to
          // DATA (a retry then risks a duplicate send).
          const transient = /ECONNRESET|ETIMEDOUT|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|\b421\b|timeout/i.test(String(error.message));
          if (dataCommitted || !transient || attempt === 1) throw error;
          await sleepFn(2000);
        }
      }
      throw lastFailure;
    },

    status() {
      return {
        running, phase, platform: 'email', target: target || null, cursor,
        mailbox: creds ? creds.mailbox : null,
        lastError: lastError ? String(lastError).slice(0, 300) : null,
        reconnectAttempts,
      };
    },
  };

  // Returns 'routed' | 'skipped'; throws on transport/routing failure so the
  // caller can apply bounded per-uid retries. Never acks the cursor itself —
  // the caller owns the ack point so a failed uid holds it back. A uid whose
  // routing already succeeded is NEVER re-routed on retry (duplicate answers
  // are worse than a documented skip): retries only redo the seen-mark.
  async function processUid(imapSession, uid) {
    if (routedUids.has(uid)) {
      await imapSession.storeSeen(uid); // routing done earlier; only the seen-mark remains
      return 'routed';
    }
    const raw = await imapSession.fetchLiteral(uid, maxInboundBytes);
    if (raw === null) {
      // Vanished or inline-empty: nothing routable. Best-effort seen-mark so a
      // glitch never loops; a failure here propagates to the retry machinery.
      await imapSession.storeSeen(uid);
      return 'skipped';
    }
    if (raw.tooLarge !== undefined) {
      await imapSession.storeSeen(uid);
      recordSkip({ uid, reason: 'oversized', bytes: raw.tooLarge });
      return 'skipped'; // left the unseen queue with a durable record — safe to ack past
    }
    const { from, subject, date } = extractHeaders(raw);
    const extracted = extractTextPlain(raw, { maxPartBytes: maxInboundBytes });
    const text = extracted && extracted.text;
    if (text && onInbound) {
      await onInbound({ text, meta: { uid, mailbox: creds.mailbox, from, subject, date, html: !!extracted.html } });
    }
    routedUids.add(uid); // routing succeeded — from here a failure must not re-route
    await imapSession.storeSeen(uid);
    return 'routed';
  }

  async function pollOnce() {
    if (!running || !imap || imap.closed || polling || phase === 'reconnecting') return; // re-entrancy + dead-socket guards
    polling = true;
    let ackCandidate = null; // highest uid that safely left the unseen queue
    let stalled = false; // a uid failed this batch and stays unseen — hold the ack below it
    try {
      const uids = await imap.searchUnseen();
      uids.sort((a, b) => Number(a) - Number(b));
      for (const uid of uids) {
        const numeric = Number(uid);
        if (Number.isSafeInteger(numeric) && numeric <= cursor) continue; // ack point: never double-route
        try {
          await processUid(imap, uid);
          uidFailures.delete(uid);
          if (!stalled && Number.isSafeInteger(numeric)) ackCandidate = numeric;
        } catch (error) {
          const attempts = (uidFailures.get(uid) || 0) + 1;
          uidFailures.set(uid, attempts);
          if (attempts >= maxRetriesPerUid) {
            // Bounded retries exhausted: mark seen + record the loss durably so
            // the queue moves on — a documented loss, never a silent one.
            try { await imap.storeSeen(uid); } catch { /* best effort */ }
            recordSkip({ uid, reason: 'routing-failed', attempts, error: String(error.message || error).slice(0, 300) });
            if (!stalled && Number.isSafeInteger(numeric)) ackCandidate = numeric;
            uidFailures.delete(uid);
          } else {
            stalled = true;
            lastError = 'uid ' + uid + ' failed (attempt ' + attempts + '/' + maxRetriesPerUid + '): ' + String(error.message || error).slice(0, 200);
          }
        }
      }
      if (ackCandidate !== null) ackCursor(ackCandidate);
    } catch (error) {
      lastError = String(error.message || error).slice(0, 300);
      if (imap && imap.closed && running) scheduleReconnect('IMAP connection closed');
    } finally {
      polling = false;
    }
    if (imap && imap.closed && running) scheduleReconnect('IMAP connection closed');
  }

  return adapter;
}

module.exports = { createEmailAdapter, extractTextPlain, extractHeaders, buildMessage, decodeQPBytes };