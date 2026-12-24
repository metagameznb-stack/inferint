'use strict';
// Email adapter (master doc item 6): minimal IMAP/SMTP over injected sockets.
// Tests script the full protocol conversation — no network, no credentials.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { EventEmitter } = require('node:events');
const { createEmailAdapter, extractTextPlain, buildMessage } = require('../src/channels/email.cjs');

const CRLF = '\r\n';

// Socket mock: emits an optional greeting, then scripted responses per write.
// '{TAG}' in a scripted response is replaced with the command's own tag, so
// multi-command sessions (fetch literal re-read) stay coherent.
class MockSocket extends EventEmitter {
  constructor({ greeting = null, script = [], defaultResponse = '' } = {}) {
    super();
    this.writes = [];
    this.script = script.map((s) => ({ ...s, used: false }));
    this.defaultResponse = defaultResponse;
    this.destroyed = false;
    if (greeting) process.nextTick(() => this.emit('data', Buffer.from(greeting)));
  }
  write(data) {
    const s = String(data);
    this.writes.push(s);
    const tag = s.trim().split(' ')[0] || 'a0';
    const entry = this.script.find((e) => !e.used && s.includes(e.match));
    if (entry) { if (!entry.repeat) entry.used = true; this.emit('data', Buffer.from(entry.respond.replaceAll('{TAG}', tag))); }
    else if (this.defaultResponse) this.emit('data', Buffer.from(this.defaultResponse));
    return true;
  }
  end() { this.destroy(); }
  destroy() { this.destroyed = true; this.emit('close'); }
}

function imapMock(extra = {}) {
  return new MockSocket({
    greeting: '* OK [CAPABILITY IMAP4rev1] ready' + CRLF,
    script: [
      { match: 'LOGIN', respond: '{TAG} OK LOGIN completed' + CRLF },
      { match: 'AUTHENTICATE XOAUTH2', respond: '{TAG} OK XOAUTH2 done' + CRLF },
      { match: 'SELECT', respond: '* 3 EXISTS' + CRLF + '{TAG} OK [READ-WRITE] selected' + CRLF },
      { match: 'UID SEARCH', respond: '* SEARCH 101 102' + CRLF + '{TAG} OK search done' + CRLF },
      { match: 'UID FETCH', repeat: true, respond: '* 1 FETCH (UID 101 BODY[TEXT] {53}' + CRLF + 'Content-Type: text/plain' + CRLF + 'From: x@y' + CRLF + CRLF + 'Hello inferint' + CRLF + '{TAG} OK fetch done' + CRLF },
      { match: 'STORE', respond: '{TAG} OK stored' + CRLF },
      { match: 'LOGOUT', respond: '* BYE' + CRLF + '{TAG} OK logout' + CRLF },
      ...extra.script || [],
    ],
  });
}

function smtpMock(extra = {}) {
  return new MockSocket({
    greeting: '220 mock ESMTP ready' + CRLF,
    script: [
      { match: 'EHLO', respond: '250-mock greets' + CRLF + '250 AUTH LOGIN' + CRLF },
      { match: 'AUTH LOGIN', respond: '334 VXNlcm5hbWU6' + CRLF },
      { match: Buffer.from('inferint@example.com').toString('base64'), respond: '334 UGFzc3dvcmQ6' + CRLF },
      { match: Buffer.from('app-password').toString('base64'), respond: '235 auth ok' + CRLF },
      { match: 'MAIL FROM', respond: '250 ok' + CRLF },
      { match: 'RCPT TO', respond: '250 ok' + CRLF },
      { match: 'DATA', respond: '354 send it' + CRLF },
      { match: 'Subject:', respond: '250 queued' + CRLF },
      { match: 'QUIT', respond: '221 bye' + CRLF },
      ...extra.script || [],
    ],
  });
}

const creds = JSON.stringify({ host: 'imap.example.com', user: 'inferint@example.com', pass: 'app-password' });

function harness(t, { pollMs = 30 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-email-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sockets = [];
  const connectSocket = ({ port }) => {
    const s = port === 993 ? imapMock() : smtpMock();
    sockets.push(s);
    return s;
  };
  const adapter = createEmailAdapter({ target: 'mike@example.com', stateDir: root, connectSocket, pollMs });
  return { root, sockets, adapter };
}

test('MIME extraction: plain, multipart base64, and honest null', () => {
  assert.equal(extractTextPlain('Content-Type: text/plain; charset=utf-8' + CRLF + CRLF + 'hello'), 'hello');
  const multipart = [
    'Content-Type: multipart/mixed; boundary="B"', '',
    '--B', 'Content-Type: text/plain', '', 'part one', '--B',
    'Content-Type: application/pdf', 'Content-Transfer-Encoding: base64', '', 'aGk=', '--B--', '',
  ].join(CRLF);
  assert.equal(extractTextPlain(multipart), 'part one');
  assert.equal(extractTextPlain('Content-Type: text/html' + CRLF + CRLF + '<b>x</b>'), null);
});

test('buildMessage: text headers and attachment multipart', () => {
  const text = buildMessage({ from: 'a@b.c', to: 'd@e.f', subject: 's', text: 'body' });
  assert.match(text, /^From: a@b\.c/);
  assert.match(text, /Content-Type: text\/plain/);
  const withAtt = buildMessage({ from: 'a@b.c', to: 'd@e.f', subject: 's', text: 'body', attachment: { name: 'f.txt', bytes: Buffer.from('hi') } });
  assert.match(withAtt, /multipart\/mixed/);
  assert.match(withAtt, /aGk=/);
});

test('start authenticates IMAP with app password and connects', async (t) => {
  const h = harness(t);
  const res = await h.adapter.start({ credential: creds });
  assert.equal(res.phase, 'connected');
  const imap = h.sockets[0];
  assert.match(imap.writes.join(''), /LOGIN "inferint@example.com"/);
  await h.adapter.stop();
});

test('XOAUTH2 credential uses SASL bearer, never the app-password path', async (t) => {
  const h = harness(t);
  const oauth = JSON.stringify({ host: 'imap.gmail.com', user: 'inferint@gmail.com', oauth2: 'ya29.token' });
  await h.adapter.start({ credential: oauth });
  assert.match(h.sockets[0].writes.join(''), /AUTHENTICATE XOAUTH2/);
  await h.adapter.stop();
});

test('inbound polling routes unseen mail once, marks seen, persists cursor', async (t) => {
  const h = harness(t, { pollMs: 20 });
  const inbound = [];
  await h.adapter.start({ credential: creds, onInbound: (m) => { inbound.push(m); } });
  await new Promise((r) => setTimeout(r, 120));
  await h.adapter.stop();
  assert.ok(inbound.length >= 1, 'at least one unseen message routed');
  assert.match(inbound[0].text, /Hello inferint/);
  const imap = h.sockets[0];
  assert.match(imap.writes.join(''), /UID STORE 101 \+FLAGS/);
  const cursor = JSON.parse(fs.readFileSync(path.join(h.root, 'email-cursor.json'), 'utf8'));
  assert.ok(cursor.cursor >= 101, 'cursor acked past routed uid');
});

test('restart resumes from the acked cursor — no double routing', async (t) => {
  const h = harness(t, { pollMs: 20 });
  fs.writeFileSync(path.join(h.root, 'email-cursor.json'), JSON.stringify({ cursor: 500 }));
  const inbound = [];
  await h.adapter.start({ credential: creds, onInbound: (m) => inbound.push(m) });
  await new Promise((r) => setTimeout(r, 120));
  await h.adapter.stop();
  assert.equal(inbound.length, 0, 'uids at/below the ack point are never re-routed');
  assert.doesNotMatch(h.sockets[0].writes.join(''), /UID STORE 101/, 'acked mail is never re-marked or re-routed');
});

test('outbound sends over SMTP with AUTH LOGIN and delivers to the target', async (t) => {
  const h = harness(t);
  await h.adapter.start({ credential: creds });
  const res = await h.adapter.send({ kind: 'text', payload: { text: 'hello from inferint', subject: 'greetings' } });
  assert.equal(res.delivered, true);
  const smtp = h.sockets[1];
  const joined = smtp.writes.join('');
  assert.match(joined, /MAIL FROM:<inferint@example\.com>/);
  assert.match(joined, /RCPT TO:<mike@example\.com>/);
  assert.match(joined, /Subject: greetings/);
  await h.adapter.stop();
});

test('email refuses interactive approvals with the documented limit', async (t) => {
  const h = harness(t);
  await h.adapter.start({ credential: creds });
  await assert.rejects(() => h.adapter.send({ kind: 'approval', payload: {} }), /approvals/);
  await h.adapter.stop();
});

test('a missing target is refused honestly, not silently dropped', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-email-nt-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const adapter = createEmailAdapter({ stateDir: root, connectSocket: ({ port }) => (port === 993 ? imapMock() : smtpMock()), pollMs: 30 });
  await adapter.start({ credential: creds });
  await assert.rejects(() => adapter.send({ kind: 'text', payload: { text: 'x' } }), /target/);
  await adapter.stop();
});