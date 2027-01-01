'use strict';
// Discord Bot API adapter (master doc item 6, Tier 1): official Gateway +
// REST contract proven with injectable transports — identify validation,
// heartbeat, resume-on-drop honesty, echo-loop prevention, component acks,
// the 8 MB attachment cap, 429 handling, and inbound routing through the
// reviewed chat action catalog.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { createDiscordAdapter, INTENTS } = require('../src/channels/discord.cjs');
const { ChannelService } = require('../src/channels/service.cjs');
const { SecretVault } = require('../src/storage/secret-vault.cjs');

// Mock Gateway socket. Default responder models a well-behaved Discord:
// Hello on connect, READY after identify, RESUMED after resume, ACK after
// heartbeat. Tests can take manual control by replacing `responder`.
const sockets = [];
class MockSocket {
  constructor(url, opts = {}) {
    this.url = url;
    this.readyState = 1;
    this.sent = [];
    this.hb = opts.hb || 60000;
    this.onopen = this.onmessage = this.onerror = this.onclose = null;
    this.responder = opts.responder || ((sock, payload) => {
      if (payload.op === 2) sock.emit({ op: 0, t: 'READY', s: 1, d: { session_id: 'sess-1', user: { id: 'bot-1', bot: true } } });
      else if (payload.op === 6) sock.emit({ op: 0, t: 'RESUMED', s: 2, d: {} });
      else if (payload.op === 1) sock.emit({ op: 11 });
    });
    sockets.push(this);
    setTimeout(() => this.emit({ op: 10, d: { heartbeat_interval: this.hb } }), 0);
  }
  send(data) {
    const payload = JSON.parse(data);
    this.sent.push(payload);
    this.responder(this, payload);
  }
  emit(payload) { if (this.onmessage) this.onmessage({ data: JSON.stringify(payload) }); }
  close(code = 1000) {
    if (this.readyState === 3) return;
    this.readyState = 3;
    if (this.onclose) this.onclose({ code });
  }
}
function resetSockets() { sockets.length = 0; }
async function waitFor(predicate, label) {
  for (let i = 0; i < 300; i++) { if (predicate()) return; await new Promise((r) => setTimeout(r, 10)); }
  throw Error('timed out waiting for ' + label);
}
const messageCreate = (s, text, opts = {}) => ({ op: 0, t: 'MESSAGE_CREATE', s, d: { channel_id: 'ch-1', content: text, author: { id: 'u1', username: 'mike', bot: opts.bot || false } } });

function mockRest() {
  const calls = [];
  const queues = new Map();
  const request = async (url, opts = {}) => {
    calls.push({ url, opts });
    const q = queues.get(url) || [];
    const next = q.length ? q.shift() : { status: 200, data: { id: 'msg-1', content: 'ok' } };
    return { status: next.status, headers: {}, json: async () => next.data, bytes: async () => Buffer.alloc(0) };
  };
  return { calls, queues, request, push(url, response) { if (!queues.has(url)) queues.set(url, []); queues.get(url).push(response); } };
}

test('intents constant requests GUILDS|GUILD_MESSAGES|DIRECT_MESSAGES|MESSAGE_CONTENT', () => {
  assert.equal(INTENTS, (1 << 0) | (1 << 9) | (1 << 12) | (1 << 14));
  assert.equal(INTENTS, 20993);
});

test('start identifies with the token and intents; READY means connected', async () => {
  resetSockets();
  const adapter = createDiscordAdapter({ connect: (url) => new MockSocket(url), reconnectDelayMs: 5 });
  await adapter.start({ credential: 'bot-token', onInbound: async () => {} });
  const identify = sockets[0].sent.find((p) => p.op === 2);
  assert.ok(identify, 'identify sent');
  assert.equal(identify.d.token, 'bot-token');
  assert.equal(identify.d.intents, INTENTS);
  assert.equal(adapter.status().connected, true);
  assert.equal(adapter.status().session, 'active');
  await adapter.stop();
});

test('a credential the platform rejects never claims connected', async () => {
  resetSockets();
  const adapter = createDiscordAdapter({
    connect: (url) => new MockSocket(url, { responder: (sock, payload) => { if (payload.op === 2) sock.close(4004); } }),
    reconnectDelayMs: 5,
  });
  await assert.rejects(() => adapter.start({ credential: 'bad', onInbound: async () => {} }), /rejected|closed before READY/);
  assert.equal(adapter.status().connected, false);
  await adapter.stop();
});

test('inbound: user messages route, bot messages (including ours) never do', async () => {
  resetSockets();
  const got = [];
  const adapter = createDiscordAdapter({ connect: (url) => new MockSocket(url), reconnectDelayMs: 5 });
  await adapter.start({ credential: 'tok', onInbound: (m) => { got.push(m); } });
  sockets[0].emit(messageCreate(2, 'hello discord'));
  await waitFor(() => got.length === 1, 'user message');
  assert.equal(got[0].text, 'hello discord');
  assert.equal(got[0].meta.channelId, 'ch-1');
  sockets[0].emit(messageCreate(3, 'echo from myself', { bot: true }));
  sockets[0].emit(messageCreate(4, 'another bot', { bot: true }));
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(got.length, 1, 'bot messages never routed — no echo loops');
  await adapter.stop();
});

test('component interactions are ACKed (type 6) and surfaced as inbound data', async () => {
  resetSockets();
  const got = [];
  const adapter = createDiscordAdapter({ connect: (url) => new MockSocket(url), reconnectDelayMs: 5 });
  await adapter.start({ credential: 'tok', onInbound: (m) => { got.push(m); } });
  sockets[0].emit({ op: 0, t: 'INTERACTION_CREATE', s: 5, d: { id: 'ix-1', type: 3, channel_id: 'ch-1', data: { custom_id: 'approve:job-1' }, message: { id: 'm-1' } } });
  await waitFor(() => got.length === 1, 'interaction inbound');
  assert.equal(got[0].text, 'approve:job-1');
  assert.equal(got[0].meta.interaction, true);
  const ack = sockets[0].sent.find((p) => p.op === 4);
  assert.ok(ack, 'interaction ACK sent');
  assert.equal(ack.d.id, 'ix-1');
  assert.equal(ack.d.type, 6, 'DEFERRED_UPDATE_MESSAGE — no loading state for components');
  await adapter.stop();
});

test('resume honesty: a non-fatal drop resumes the session, fatal closes stop honestly', async () => {
  resetSockets();
  const adapter = createDiscordAdapter({ connect: (url) => new MockSocket(url), reconnectDelayMs: 5 });
  await adapter.start({ credential: 'tok', onInbound: async () => {} });
  sockets[0].emit(messageCreate(7, 'before drop'));
  await waitFor(() => adapter.status().seq === 7, 'seq tracked');
  sockets[0].close(1006); // abnormal, non-fatal
  await waitFor(() => sockets.length === 2 && sockets[1].sent.some((p) => p.op === 6), 'resume sent on new socket');
  const resume = sockets[1].sent.find((p) => p.op === 6);
  assert.equal(resume.d.session_id, 'sess-1');
  assert.equal(resume.d.seq, 7);
  await waitFor(() => adapter.status().connected === true, 'resumed connected');
  await adapter.stop();
  // Fatal close: stop honestly, no reconnect storm.
  resetSockets();
  const a2 = createDiscordAdapter({ connect: (url) => new MockSocket(url, { responder: (sock, p) => { if (p.op === 2) sock.close(4004); } }), reconnectDelayMs: 5 });
  await assert.rejects(() => a2.start({ credential: 'tok', onInbound: async () => {} }), /rejected|closed before READY/);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(sockets.length, 1, 'no reconnect after a fatal close');
  await a2.stop();
});

test('outbound: text sends to the configured channel via REST v10', async () => {
  resetSockets();
  const rest = mockRest();
  const adapter = createDiscordAdapter({ target: 'ch-42', connect: (url) => new MockSocket(url), request: rest.request, reconnectDelayMs: 5 });
  await adapter.start({ credential: 'tok', onInbound: async () => {} });
  const res = await adapter.send({ kind: 'text', payload: { text: 'result ready' } });
  assert.equal(res.id, 'msg-1');
  const call = rest.calls[0];
  assert.ok(call.url.includes('/channels/ch-42/messages'));
  assert.equal(call.opts.headers.authorization, 'Bot tok');
  assert.equal(call.opts.body.content, 'result ready');
  await adapter.stop();
});

test('outbound: approvals use button components with approve/decline custom ids', async () => {
  resetSockets();
  const rest = mockRest();
  const adapter = createDiscordAdapter({ target: 'ch-1', connect: (url) => new MockSocket(url), request: rest.request, reconnectDelayMs: 5 });
  await adapter.start({ credential: 'tok', onInbound: async () => {} });
  await adapter.send({ kind: 'approval', payload: { id: 'job-9', prompt: 'Run the job?' } });
  const body = rest.calls[0].opts.body;
  const buttons = body.components[0].components;
  assert.equal(buttons[0].label, 'Approve');
  assert.equal(buttons[0].custom_id, 'approve:job-9');
  assert.equal(buttons[1].label, 'Decline');
  assert.equal(buttons[1].custom_id, 'decline:job-9');
  await adapter.stop();
});

test('outbound: the 8 MB attachment cap is enforced before any upload', async () => {
  resetSockets();
  const rest = mockRest();
  const adapter = createDiscordAdapter({ target: 'ch-1', connect: (url) => new MockSocket(url), request: rest.request, reconnectDelayMs: 5 });
  await adapter.start({ credential: 'tok', onInbound: async () => {} });
  await assert.rejects(() => adapter.send({ kind: 'file', payload: { bytes: Buffer.alloc(8 * 1024 * 1024 + 1) } }), /8 MB/);
  assert.equal(rest.calls.length, 0, 'no upload attempted past the cap');
  await adapter.stop();
});

test('outbound: a 429 is honored with the platform retry_after, then delivered', async () => {
  resetSockets();
  const rest = mockRest();
  const sleeps = [];
  const adapter = createDiscordAdapter({ target: 'ch-1', connect: (url) => new MockSocket(url), request: rest.request, sleep: async (ms) => { sleeps.push(ms); }, reconnectDelayMs: 5 });
  await adapter.start({ credential: 'tok', onInbound: async () => {} });
  const url = 'https://discord.com/api/v10/channels/ch-1/messages';
  rest.queues.set(url, [{ status: 429, data: { retry_after: 2 } }]);
  const res = await adapter.send({ kind: 'text', payload: { text: 'late but delivered' } });
  assert.equal(res.id, 'msg-1');
  assert.ok(sleeps.includes(2000), 'slept the platform retry_after');
  assert.equal(rest.calls.length, 2, 'retried exactly once');
  await adapter.stop();
});

test('service integration: real adapter routes inbound through the reviewed catalog', async () => {
  resetSockets();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-dc-svc-'));
  const vault = new SecretVault({ storage: { encryptString: (v) => Buffer.from(v), decryptString: (b) => b.toString() }, file: path.join(root, 'vault.json') });
  const calls = [];
  const chatId = crypto.randomUUID();
  const store = { root, state: { chats: [{ id: chatId }] } };
  const invoke = async (name, payload) => { calls.push({ name, payload }); return { ok: true }; };
  const service = new ChannelService({ store, invoke, vault, adapters: {} });
  const id = crypto.randomUUID();
  vault.put(SecretVault.alias('channel', id), 'tok-secret');
  service.configure({ id, platform: 'discord', chatId, credentialAlias: SecretVault.alias('channel', id), target: 'ch-1' });
  service.adapters[id] = createDiscordAdapter({ target: 'ch-1', connect: (url) => new MockSocket(url), reconnectDelayMs: 5 });
  await service.connect(id);
  assert.equal(service.view(id).phase, 'connected');
  sockets[0].emit(messageCreate(2, 'channel hello'));
  await waitFor(() => calls.length >= 1, 'chat-input-add routing');
  assert.equal(calls[0].name, 'chat-input-add');
  assert.equal(calls[0].payload.chatId, chatId);
  assert.equal(calls[0].payload.text, 'channel hello');
  assert.deepEqual(calls[0].payload.channel, { id, platform: 'discord' });
  await service.disconnect(id);
  assert.equal(service.view(id).phase, 'disconnected');
  fs.rmSync(root, { recursive: true, force: true });
});
test('invalid session (op 9) re-identifies immediately — no silent stall', async () => {
  resetSockets();
  const adapter = createDiscordAdapter({ connect: (url) => new MockSocket(url), reconnectDelayMs: 5 });
  await adapter.start({ credential: 'bot-token', onInbound: async () => {} });
  const sock = sockets[0];
  const identifiesBefore = sock.sent.filter((p) => p.op === 2).length;
  assert.ok(identifiesBefore >= 1, 'initial identify happened');
  // The gateway invalidates the session. The adapter must send a FRESH identify
  // right away: waiting for a new Hello would stall silently, because the
  // heartbeat keeps ACKing the dead session and the socket never drops.
  sock.emit({ op: 9 });
  await waitFor(() => sock.sent.filter((p) => p.op === 2).length > identifiesBefore, 're-identify after op 9');
  const last = sock.sent.filter((p) => p.op === 2).at(-1);
  assert.equal(last.d.token, 'bot-token');
  assert.equal(last.d.intents, INTENTS);
  await adapter.stop();
});
