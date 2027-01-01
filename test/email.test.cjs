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
      { match: 'STORE', repeat: true, respond: '{TAG} OK stored' + CRLF },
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

test('MIME extraction: plain, multipart, alternative, nested, html fallback, and honest null', () => {
  assert.deepEqual(extractTextPlain('Content-Type: text/plain; charset=utf-8' + CRLF + CRLF + 'hello'), { text: 'hello', html: false });
  const multipart = [
    'Content-Type: multipart/mixed; boundary="B"', '',
    '--B', 'Content-Type: text/plain', '', 'part one', '--B',
    'Content-Type: application/pdf', 'Content-Transfer-Encoding: base64', '', 'aGk=', '--B--', '',
  ].join(CRLF);
  assert.deepEqual(extractTextPlain(multipart), { text: 'part one', html: false });
  // Regression (confirmed defect): Gmail-style multipart/alternative used to
  // come through as raw MIME soup with boundary markers — the old parser only
  // knew multipart/mixed.
  const alternative = [
    'Content-Type: multipart/alternative; boundary="PART123"', '',
    '--PART123', 'Content-Type: text/plain; charset="UTF-8"', '', 'Hello from Gmail',
    '--PART123', 'Content-Type: text/html; charset="UTF-8"', '', '<p>Hello</p>',
    '--PART123--', '',
  ].join(CRLF);
  const alt = extractTextPlain(alternative);
  assert.equal(alt.text, 'Hello from Gmail');
  assert.equal(alt.html, false);
  assert.doesNotMatch(alt.text, /PART123|<p>/, 'no boundary markers, no html in the plain path');
  // Nested mixed > alternative (a very common forward shape).
  const nested = [
    'Content-Type: multipart/mixed; boundary="outer"', '',
    '--outer', 'Content-Type: multipart/alternative; boundary="inner"', '',
    '--inner', 'Content-Type: text/plain', '', 'nested plain', '--inner--', '',
    '--outer', 'Content-Type: application/pdf', '', 'x', '--outer--', '',
  ].join(CRLF);
  assert.deepEqual(extractTextPlain(nested), { text: 'nested plain', html: false });
  // HTML-only message: honest stripped fallback, flagged html:true (never
  // presented as plain text).
  const htmlOnly = 'Content-Type: text/html; charset="UTF-8"' + CRLF + CRLF + '<html><body><p>Hi <b>there</b></p></body></html>';
  const h = extractTextPlain(htmlOnly);
  assert.equal(h.html, true);
  assert.equal(h.text, 'Hi there');
  // Attachments-only: honest null.
  const attsOnly = [
    'Content-Type: multipart/mixed; boundary="B"', '',
    '--B', 'Content-Type: application/pdf', 'Content-Transfer-Encoding: base64', '', 'aGk=', '--B--', '',
  ].join(CRLF);
  assert.equal(extractTextPlain(attsOnly), null);
});

test('quoted-printable and base64 decode at the byte level — UTF-8 survives intact', () => {
  // Regression (confirmed defect): the old QP decoder built one JS character
  // per byte, so 'Caf=C3=A9 =E2=98=95' came back mojibake.
  const qp = 'Content-Type: text/plain; charset="UTF-8"' + CRLF + 'Content-Transfer-Encoding: quoted-printable' + CRLF + CRLF + 'Caf=C3=A9 =E2=98=95';
  assert.equal(extractTextPlain(qp).text, 'Café ☕');
  // Soft line breaks (=CRLF) are removed, not kept.
  const soft = 'Content-Type: text/plain; charset="UTF-8"' + CRLF + 'Content-Transfer-Encoding: quoted-printable' + CRLF + CRLF + 'hello=\r\nworld';
  assert.equal(extractTextPlain(soft).text, 'helloworld');
  const b64 = 'Content-Type: text/plain; charset="UTF-8"' + CRLF + 'Content-Transfer-Encoding: base64' + CRLF + CRLF + Buffer.from('Café ☕').toString('base64');
  assert.equal(extractTextPlain(b64).text, 'Café ☕');
  // Legacy charset: iso-8859-1 bytes decode through the declared charset.
  const latin = Buffer.concat([
    Buffer.from('Content-Type: text/plain; charset="iso-8859-1"' + CRLF + CRLF, 'utf8'),
    Buffer.from([0x43, 0x61, 0x66, 0xe9]), // 'Café' in latin1
  ]);
  assert.equal(extractTextPlain(latin).text, 'Café');
});

test('headers: From/Subject/Date extracted, RFC 2047 encoded-words decoded', () => {
  const { extractHeaders } = require('../src/channels/email.cjs');
  const raw = [
    'From: =?UTF-8?B?SsO2cm4gS8O8Y2tlbiA8bWlrZUBleGFtcGxlLmNvbT4=?=',
    'Subject: =?UTF-8?Q?Re=3A_Caf=C3=A9_run?= ',
    'Date: Wed, 31 Dec 2026 12:00:00 +0000',
    'Content-Type: text/plain', '', 'body',
  ].join(CRLF);
  const h = extractHeaders(Buffer.from(raw, 'utf8'));
  assert.equal(h.from, 'Jörn Kücken <mike@example.com>');
  assert.equal(h.subject, 'Re: Café run');
  assert.match(h.date, /2026/);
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
// ---- Reliability regressions (confirmed-defect slice, 2026-12-31) ----

// A mock emitting responses as latin1 bytes (a JS char per byte) so literal
// byte counts in scripted FETCH announcements are exact — the production
// reader must slice BYTES, and the old one sliced characters.
class RawByteMockSocket extends MockSocket {
  write(data) {
    const s = String(data);
    this.writes.push(s);
    const tag = s.trim().split(' ')[0] || 'a0';
    const entry = this.script.find((e) => !e.used && s.includes(e.match));
    if (entry) {
      if (!entry.repeat) entry.used = true;
      this.emit('data', Buffer.from(entry.respond.replaceAll('{TAG}', tag), 'latin1'));
    }
    return true;
  }
}

test('IMAP literal fetch is byte-exact: UTF-8 bodies survive, no protocol tail', async (t) => {
  // Regression (confirmed defect): the old reader sliced CHARACTERS by the
  // announced BYTE count, so every non-ASCII body was corrupted and trailing
  // protocol lines leaked into the message.
  const h = harness(t, { pollMs: 20 });
  const body = Buffer.from('Content-Type: text/plain; charset="UTF-8"' + CRLF + CRLF + 'Grüße aus München ☕', 'utf8');
  const respond = '* 1 FETCH (UID 101 BODY[TEXT] {' + body.length + '}' + CRLF
    + body.toString('latin1') + CRLF + '{TAG} OK fetch done' + CRLF;
  const adapter = createEmailAdapter({
    target: 'mike@example.com', stateDir: h.root, pollMs: 20,
    connectSocket: ({ port }) => (port === 993
      ? new RawByteMockSocket({
          greeting: '* OK ready' + CRLF,
          script: [
            { match: 'LOGIN', respond: '{TAG} OK LOGIN completed' + CRLF },
            { match: 'SELECT', respond: '* 3 EXISTS' + CRLF + '{TAG} OK selected' + CRLF },
            { match: 'UID SEARCH', respond: '* SEARCH 101' + CRLF + '{TAG} OK search' + CRLF },
            { match: 'UID FETCH', repeat: true, respond },
            { match: 'STORE', repeat: true, respond: '{TAG} OK stored' + CRLF },
            { match: 'LOGOUT', respond: '* BYE' + CRLF + '{TAG} OK logout' + CRLF },
          ],
        })
      : smtpMock()),
  });
  const inbound = [];
  await adapter.start({ credential: creds, onInbound: (m) => inbound.push(m) });
  await new Promise((r) => setTimeout(r, 80));
  await adapter.stop();
  assert.equal(inbound.length, 1, 'exactly one message routed');
  assert.equal(inbound[0].text, 'Grüße aus München ☕');
  assert.doesNotMatch(inbound[0].text, /OK fetch|FETCH/, 'no protocol tail leaked into the body');
});

test('a dropped connection reconnects with backoff and resumes polling', async (t) => {
  // Regression (confirmed defect): a dead IMAP socket was polled forever —
  // the channel silently stopped receiving mail while claiming "connected".
  const h = harness(t, { pollMs: 20 });
  const sockets = [];
  const adapter = createEmailAdapter({
    target: 'mike@example.com', stateDir: h.root, pollMs: 20, reconnectBaseMs: 200,
    connectSocket: ({ port }) => {
      const s = port === 993 ? imapMock() : smtpMock();
      sockets.push(s);
      return s;
    },
  });
  const inbound = [];
  await adapter.start({ credential: creds, onInbound: (m) => inbound.push(m) });
  await new Promise((r) => setTimeout(r, 60));
  assert.ok(inbound.length >= 1, 'first connection routed mail');
  const live = sockets.filter((s) => !s.destroyed).pop();
  live.destroy(); // what a network failure does to the socket
  await new Promise((r) => setTimeout(r, 50)); // inside the 200ms backoff window
  assert.equal(adapter.status().phase, 'reconnecting');
  await new Promise((r) => setTimeout(r, 400)); // backoff fires, reconnect lands
  assert.equal(adapter.status().phase, 'connected');
  assert.ok(sockets.length >= 2, 'a fresh IMAP connection was made');
  await adapter.stop();
});

test('one poisonous message never stalls the inbox: bounded retries then a durable skip record', async (t) => {
  // Regression (confirmed defect): a message that fails routing used to abort
  // the whole batch and block every later message behind it, forever.
  const badMime = Buffer.from('Content-Type: text/plain' + CRLF + CRLF + 'poison');
  const goodMime = Buffer.from('Content-Type: text/plain' + CRLF + CRLF + 'good message');
  const literalOf = (uid, buf) => '* 1 FETCH (UID ' + uid + ' BODY[TEXT] {' + buf.length + '}'
    + CRLF + buf.toString('latin1') + CRLF + '{TAG} OK fetch' + CRLF;
  const h = harness(t, { pollMs: 15 });
  const adapter = createEmailAdapter({
    target: 'mike@example.com', stateDir: h.root, pollMs: 15, maxRetriesPerUid: 2,
    connectSocket: ({ port }) => (port === 993
      ? new RawByteMockSocket({
          greeting: '* OK ready' + CRLF,
          script: [
            { match: 'LOGIN', respond: '{TAG} OK LOGIN completed' + CRLF },
            { match: 'SELECT', respond: '* 2 EXISTS' + CRLF + '{TAG} OK selected' + CRLF },
            { match: 'UID SEARCH', repeat: true, respond: '* SEARCH 101 102' + CRLF + '{TAG} OK search' + CRLF },
            { match: 'UID FETCH 101', repeat: true, respond: literalOf(101, badMime) },
            { match: 'UID FETCH 102', repeat: true, respond: literalOf(102, goodMime) },
            { match: 'STORE', repeat: true, respond: '{TAG} OK stored' + CRLF },
            { match: 'LOGOUT', respond: '* BYE' + CRLF + '{TAG} OK logout' + CRLF },
          ],
        })
      : smtpMock()),
  });
  const inbound = [];
  await adapter.start({
    credential: creds,
    // uid 101 always fails routing; 102 must still get through.
    onInbound: async (m) => { if (m.text.includes('poison')) throw Error('chat backend exploded'); inbound.push(m); },
  });
  await new Promise((r) => setTimeout(r, 120));
  await adapter.stop();
  assert.ok(inbound.some((m) => m.text === 'good message'), 'the good message was never blocked by the poison one');
  const skips = fs.readFileSync(path.join(h.root, 'email-skips.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const poisonSkip = skips.find((s) => s.uid === '101' && s.reason === 'routing-failed');
  assert.ok(poisonSkip, 'the unrouteable message left a durable skip record');
  assert.equal(poisonSkip.attempts, 2);
});

test('outbound attachment cap is enforced before anything is read or sent', async (t) => {
  const h = harness(t, { pollMs: 30 });
  const adapter = createEmailAdapter({
    target: 'mike@example.com', stateDir: h.root, pollMs: 30,
    smtpMaxAttachmentBytes: 64,
    connectSocket: ({ port }) => (port === 993 ? imapMock() : smtpMock()),
  });
  await adapter.start({ credential: creds });
  await assert.rejects(
    () => adapter.send({ kind: 'file', payload: { text: 'x', bytes: Buffer.alloc(128), name: 'big.bin' } }),
    /exceeds the 64 byte outbound limit/,
  );
  await adapter.stop();
});

test('a transient SMTP failure is retried once; the retry delivers', async (t) => {
  const h = harness(t, { pollMs: 30 });
  let smtpAttempts = 0;
  const adapter = createEmailAdapter({
    target: 'mike@example.com', stateDir: h.root, pollMs: 30, sleepFn: async () => {},
    connectSocket: ({ port }) => {
      if (port !== 993) {
        smtpAttempts += 1;
        if (smtpAttempts === 1) {
          // Greet, then die with a transient-looking error at EHLO.
          const s = new MockSocket({ greeting: '220 ready' + CRLF, script: [] });
          const origWrite = s.write.bind(s);
          s.write = (data) => {
            if (String(data).startsWith('EHLO')) throw Object.assign(Error('read ECONNRESET'), { code: 'ECONNRESET' });
            return origWrite(data);
          };
          return s;
        }
      }
      return port === 993 ? imapMock() : smtpMock();
    },
  });
  await adapter.start({ credential: creds });
  const res = await adapter.send({ kind: 'text', payload: { text: 'hello', subject: 's' } });
  assert.equal(res.delivered, true);
  assert.equal(smtpAttempts, 2, 'one transient retry was made');
  await adapter.stop();
});

test('SMTP: a pipelined response after the matched line is not discarded', async (t) => {
  const h = harness(t, { pollMs: 30 });
  const userB64 = Buffer.from('inferint@example.com').toString('base64');
  const passB64 = Buffer.from('app-password').toString('base64');
  const adapter = createEmailAdapter({
    target: 'mike@example.com', stateDir: h.root, pollMs: 30, sleepFn: async () => {},
    connectSocket: ({ port }) => {
      if (port === 993) return imapMock();
      // The server pipelines the MAIL FROM '250' into the same chunk as the
      // '235' auth result. expect() must consume only up to the MATCHED line —
      // the old consumed=lines.length bookkeeping discarded the pipelined '250'
      // and the send stranded until the 30s timeout.
      return new MockSocket({
        greeting: '220 mock ESMTP ready' + CRLF,
        script: [
          { match: 'EHLO', respond: '250-mock greets' + CRLF + '250 AUTH LOGIN' + CRLF },
          { match: 'AUTH LOGIN', respond: '334 VXNlcm5hbWU6' + CRLF },
          { match: userB64, respond: '334 UGFzc3dvcmQ6' + CRLF },
          { match: passB64, respond: '235 auth ok' + CRLF + '250 ok' + CRLF },
          // MAIL FROM deliberately gets NO scripted reply: its 250 already
          // arrived pipelined with the 235 above.
          { match: 'RCPT TO', respond: '250 ok' + CRLF },
          { match: 'DATA', respond: '354 send it' + CRLF },
          { match: 'Subject:', respond: '250 queued' + CRLF },
          { match: 'QUIT', respond: '221 bye' + CRLF },
        ],
      });
    },
  });
  await adapter.start({ credential: creds });
  const res = await adapter.send({ kind: 'text', payload: { text: 'hello', subject: 's' } });
  assert.equal(res.delivered, true, 'pipelined 250 satisfied the MAIL FROM wait');
  await adapter.stop();
});
