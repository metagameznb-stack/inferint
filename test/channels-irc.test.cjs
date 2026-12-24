'use strict';
// IRC adapter (master doc item 6, Tier-1 "cheap add"): the protocol itself over
// an injectable socket — RFC 2812 registration handshake, NickServ IDENTIFY,
// PING/PONG, bounded nick-collision retries, bounded KICK rejoins, echo/CTCP/
// NOTICE guards, serialized flood-aware sends, honest reconnect, and the
// documented platform limits (no mailbox → lost-while-down, no files, no
// approvals) enforced through the capability registry.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { createIrcAdapter, parseLine, nickOf } = require('../src/channels/irc.cjs');
const { ChannelService } = require('../src/channels/service.cjs');
const { SecretVault } = require('../src/storage/secret-vault.cjs');

const CRED = JSON.stringify({ host: 'irc.example.org', nick: 'testnick', password: 's3cret' });
const CHANNEL = '#test';

// Mock IRC server: records what the client writes, can auto-answer the
// handshake (001 on NICK, 366 on JOIN) or stay silent for manual scripting.
function mockServer({ auto = true } = {}) {
  const conns = [];
  const connectSocket = () => {
    const sock = new EventEmitter();
    sock.sent = [];
    sock.write = (d) => {
      const line = String(d).replace(/\r?\n$/, '');
      sock.sent.push(line);
      if (!auto) return;
      queueMicrotask(() => {
        if (/^NICK /.test(line)) sock.emit('data', Buffer.from(':irc.example.org 001 testnick :Welcome\r\n'));
        if (/^JOIN /.test(line)) {
          const ch = line.split(' ')[1];
          sock.emit('data', Buffer.from(`:irc.example.org 366 testnick ${ch} :End of /NAMES list\r\n`));
        }
      });
    };
    sock.end = () => sock.emit('close');
    sock.destroy = () => sock.emit('close');
    sock.fire = (line) => sock.emit('data', Buffer.from(line + '\r\n'));
    sock.drop = () => sock.emit('close');
    conns.push(sock);
    return sock;
  };
  return { conns, connectSocket };
}

async function waitFor(predicate, label) {
  for (let i = 0; i < 200; i++) { if (predicate()) return; await new Promise((r) => setTimeout(r, 10)); }
  throw Error('timed out waiting for ' + label);
}

test('the line parser and nick extractor handle prefix/params/trailing', () => {
  const m = parseLine(':mike!m@host PRIVMSG #test :hello world');
  assert.equal(m.prefix, 'mike!m@host');
  assert.equal(m.command, 'PRIVMSG');
  assert.deepEqual(m.params, ['#test']);
  assert.equal(m.trailing, 'hello world');
  assert.equal(nickOf(':mike!m@host'), 'mike');
  assert.equal(nickOf(null), '');
  assert.equal(parseLine('PING :abc').command, 'PING');
});

test('start refuses malformed or partial credentials before any socket', async () => {
  const t = mockServer();
  const adapter = createIrcAdapter({ target: CHANNEL, connectSocket: t.connectSocket });
  await assert.rejects(() => adapter.start({ credential: 'not-json', onInbound: () => {} }), /must be JSON/);
  await assert.rejects(() => adapter.start({ credential: JSON.stringify({ nick: 'x' }), onInbound: () => {} }), /needs a host/);
  await assert.rejects(() => adapter.start({ credential: JSON.stringify({ host: 'h' }), onInbound: () => {} }), /needs a nick/);
  assert.equal(t.conns.length, 0, 'no socket on refused credentials');
});

test('the registration handshake joins the configured channel and claims connected honestly', async () => {
  const t = mockServer();
  const adapter = createIrcAdapter({ target: CHANNEL, connectSocket: t.connectSocket });
  const res = await adapter.start({ credential: CRED, onInbound: () => {} });
  assert.equal(res.phase, 'connected');
  const sent = t.conns[0].sent;
  assert.ok(sent.some((l) => l === 'NICK testnick'), 'NICK sent');
  assert.ok(sent.some((l) => /^USER testnick 0 \* :/.test(l)), 'RFC 2812 USER sent');
  assert.ok(sent.some((l) => l === 'JOIN ' + CHANNEL), 'JOIN sent after welcome');
  assert.ok(sent.some((l) => l === 'PRIVMSG NickServ :IDENTIFY s3cret'), 'NickServ IDENTIFY sent when a password is given');
  assert.equal(adapter.status().connected, true);
  await adapter.stop();
  assert.equal(adapter.status().connected, false);
});

test('PING is answered with PONG carrying the token verbatim', async () => {
  const t = mockServer({ auto: false });
  const adapter = createIrcAdapter({ target: CHANNEL, connectSocket: t.connectSocket });
  const started = adapter.start({ credential: CRED, onInbound: () => {} });
  await waitFor(() => t.conns.length === 1 && t.conns[0].sent.some((l) => /^NICK /.test(l)), 'registration');
  t.conns[0].fire('PING :abc123');
  await waitFor(() => t.conns[0].sent.includes('PONG :abc123'), 'PONG');
  t.conns[0].fire(':irc.example.org 001 testnick :Welcome');
  t.conns[0].fire(':irc.example.org 366 testnick #test :End of /NAMES');
  await started;
  await adapter.stop();
});

test('nick collisions retry with a derived nick, bounded', async () => {
  const t = mockServer({ auto: false });
  const adapter = createIrcAdapter({ target: CHANNEL, connectSocket: t.connectSocket });
  const started = adapter.start({ credential: CRED, onInbound: () => {} });
  await waitFor(() => t.conns.length === 1, 'connect');
  t.conns[0].fire(':irc.example.org 433 testnick testnick :Nickname is already in use');
  await waitFor(() => t.conns[0].sent.some((l) => l === 'NICK testnick_'), 'derived nick retry');
  t.conns[0].fire(':irc.example.org 001 testnick_ :Welcome');
  t.conns[0].fire(`:irc.example.org 366 testnick_ ${CHANNEL} :End of /NAMES`);
  await started;
  await adapter.stop();
});

test('channel and PM inbound route; own-nick echo, NOTICE and CTCP never do', async () => {
  const t = mockServer();
  const inbound = [];
  const adapter = createIrcAdapter({ target: CHANNEL, connectSocket: t.connectSocket });
  await adapter.start({ credential: CRED, onInbound: (m) => inbound.push(m) });
  const s = t.conns[0];
  s.fire(':mike!m@host PRIVMSG #test :hello channel');
  s.fire(':mike!m@host PRIVMSG testnick :hello pm');
  s.fire(':testnick!t@h PRIVMSG #test :my own echo');       // echo guard
  s.fire(':svc!s@host NOTICE #test :a notice');               // never routes
  s.fire(':mike!m@host PRIVMSG #test :\x01VERSION\x01');      // CTCP ignored
  s.fire(':mike!m@host PRIVMSG #other :wrong channel');       // out of scope
  await waitFor(() => inbound.length === 2, 'two routed messages');
  assert.equal(inbound[0].text, 'hello channel');
  assert.equal(inbound[0].meta.channel, CHANNEL);
  assert.equal(inbound[1].text, 'hello pm');
  assert.equal(inbound[1].meta.pm, true);
  await adapter.stop();
});

test('KICK triggers a bounded rejoin, then stops trying', async () => {
  const t = mockServer();
  const adapter = createIrcAdapter({ target: CHANNEL, connectSocket: t.connectSocket });
  await adapter.start({ credential: CRED, onInbound: () => {} });
  const s = t.conns[0];
  const joins = () => s.sent.filter((l) => l === 'JOIN ' + CHANNEL).length;
  const before = joins();
  s.fire(':op!op@host KICK #test testnick :bye');
  await waitFor(() => joins() > before, 'first rejoin');
  s.fire(':op!op@host KICK #test testnick :bye again');
  await waitFor(() => joins() > before + 1, 'second rejoin');
  s.fire(':op!op@host KICK #test testnick :bye third');
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(joins(), before + 2, 'rejoins stay bounded');
  await adapter.stop();
});

test('sends serialize with a minimum interval; empty text and missing target refuse honestly', async () => {
  const t = mockServer();
  const sleeps = [];
  const adapter = createIrcAdapter({ target: CHANNEL, connectSocket: t.connectSocket, sleep: async (ms) => { sleeps.push(ms); }, minSendIntervalMs: 50 });
  await adapter.start({ credential: CRED, onInbound: () => {} });
  const s = t.conns[0];
  await adapter.send({ kind: 'text', payload: { text: 'first' } });
  await adapter.send({ kind: 'text', payload: { text: 'second' } });
  assert.ok(s.sent.includes('PRIVMSG #test :first'));
  assert.ok(s.sent.includes('PRIVMSG #test :second'));
  assert.ok(sleeps.some((ms) => ms > 0), 'a minimum interval was slept between rapid sends');
  await assert.rejects(() => adapter.send({ kind: 'text', payload: { text: '   ' } }), /empty/);
  await assert.rejects(() => adapter.send({ kind: 'file', payload: {} }), /text only/);
  const noTarget = createIrcAdapter({ target: null, connectSocket: t.connectSocket });
  // Without a target there is no channel to join — start refuses honestly
  // instead of hanging until the join deadline.
  await assert.rejects(() => noTarget.start({ credential: CRED, onInbound: () => {} }), /target .* is required/i);
  await adapter.stop();
});

test('a dropped connection reconnects; stop orphans pending reconnects', async () => {
  const t = mockServer({ reconnectDelayMs: undefined });
  const adapter = createIrcAdapter({ target: CHANNEL, connectSocket: t.connectSocket, reconnectDelayMs: 5 });
  await adapter.start({ credential: CRED, onInbound: () => {} });
  assert.equal(t.conns.length, 1);
  t.conns[0].drop();
  await waitFor(() => t.conns.length >= 2, 'reconnect after drop');
  assert.equal(adapter.status().connected, true, 'the fresh connection re-registers and rejoins');
  await adapter.stop();
  t.conns[t.conns.length - 1].drop();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(t.conns.length, 2, 'no reconnect after stop');
});

test('a server that never completes the handshake fails honestly (no fake connected)', async () => {
  const t = mockServer({ auto: false });
  const adapter = createIrcAdapter({ target: CHANNEL, connectSocket: t.connectSocket, joinTimeoutMs: 120 });
  await assert.rejects(() => adapter.start({ credential: CRED, onInbound: () => {} }), /did not complete in time/);
  assert.equal(adapter.status().connected, false);
  await adapter.stop();
});

test('service integration: real adapter routes inbound through the reviewed catalog and refuses unsupported ops with the documented limit', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-irc-svc-'));
  const vault = new SecretVault({ storage: { encryptString: (v) => Buffer.from(v), decryptString: (b) => b.toString() }, file: path.join(root, 'vault.json') });
  const calls = [];
  const chatId = crypto.randomUUID();
  const store = { root, state: { chats: [{ id: chatId }] } };
  const invoke = async (name, payload) => { calls.push({ name, payload }); return { ok: true }; };
  const service = new ChannelService({ store, invoke, vault, adapters: {} });
  const id = crypto.randomUUID();
  vault.put(SecretVault.alias('channel', id), CRED);
  service.configure({ id, platform: 'irc', chatId, credentialAlias: SecretVault.alias('channel', id), target: CHANNEL });
  const t = mockServer();
  service.adapters[id] = createIrcAdapter({ target: CHANNEL, connectSocket: t.connectSocket });
  await service.connect(id);
  assert.equal(service.view(id).phase, 'connected');
  t.conns[0].fire(':mike!m@host PRIVMSG #test :irc hello');
  await waitFor(() => calls.length >= 1, 'chat-input-add routing');
  assert.equal(calls[0].name, 'chat-input-add');
  assert.equal(calls[0].payload.chatId, chatId);
  assert.equal(calls[0].payload.text, 'irc hello');
  assert.deepEqual(calls[0].payload.channel, { id, platform: 'irc' });
  await assert.rejects(() => service.deliver(id, { kind: 'file', payload: {} }), /does not support files/);
  await assert.rejects(() => service.deliver(id, { kind: 'approval', payload: {} }), /does not support approvals/);
  await service.disconnect(id);
  assert.equal(service.view(id).phase, 'disconnected');
  fs.rmSync(root, { recursive: true, force: true });
});