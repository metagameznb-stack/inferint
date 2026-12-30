'use strict';
// Slack adapter (master doc item 6, Tier 1): official Socket Mode + Web API
// proven with injectable transports — dual-token validation, envelope ACK
// discipline, echo/subtype filtering, interactive actions, Block Kit approvals,
// file uploads, 429 retry-after, reconnect honesty, and end-to-end inbound
// routing through the reviewed chat action catalog.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { createSlackAdapter } = require('../src/channels/slack.cjs');
const { ChannelService } = require('../src/channels/service.cjs');
const { SecretVault } = require('../src/storage/secret-vault.cjs');

const CRED = JSON.stringify({ appToken: 'xapp-test', botToken: 'xoxb-test' });

function mockWs() {
  const ws = {
    readyState: 1,
    sent: [],
    send(d) { ws.sent.push(JSON.parse(d)); },
    close() { ws.readyState = 3; if (ws.onclose) ws.onclose({ code: 1000 }); },
    fire(data) { if (ws.onmessage) ws.onmessage({ data: typeof data === 'string' ? data : JSON.stringify(data) }); },
    onopen: null, onmessage: null, onclose: null, onerror: null,
  };
  return ws;
}

function mockTransport() {
  const calls = [];
  const queues = new Map();
  const sleeps = [];
  const sockets = [];
  const request = async (url, opts = {}) => {
    calls.push({ url, opts });
    const method = url.split('/').pop();
    const q = queues.get(method) || [];
    const next = q.length ? q.shift() : { status: 200, data: { ok: true, url: 'wss://mock.invalid/socket' } };
    return { status: next.status, headers: next.headers || {}, json: async () => next.data, bytes: async () => Buffer.alloc(0) };
  };
  const connect = (url) => {
    const ws = mockWs();
    ws.url = url;
    sockets.push(ws);
    setTimeout(() => { if (ws.onopen) ws.onopen(); }, 0); // open lands after attach() wires handlers
    return ws;
  };
  return {
    calls, sleeps, sockets, request, connect,
    sleep: async (ms) => { sleeps.push(ms); },
    push(method, response) { if (!queues.has(method)) queues.set(method, []); queues.get(method).push(response); },
    callsTo(method) { return calls.filter((c) => c.url.endsWith('/' + method)); },
  };
}

async function waitFor(predicate, label) {
  for (let i = 0; i < 200; i++) { if (predicate()) return; await new Promise((r) => setTimeout(r, 10)); }
  throw Error('timed out waiting for ' + label);
}

const envelope = (id, payload) => ({ envelope_id: id, type: payload.type, payload });
const messageEvent = (text, extra = {}) => ({ type: 'message', text, channel: 'C123', ts: '1.1', user: 'U1', ...extra });

async function started(t, extra = {}) {
  const adapter = createSlackAdapter({ target: 'C123', request: t.request, connect: t.connect, sleep: t.sleep, reconnectDelayMs: 5, ...extra });
  const inbound = [];
  await adapter.start({ credential: CRED, onInbound: (m) => inbound.push(m) });
  return { adapter, inbound };
}

test('start validates both tokens and refuses honestly on rejection', async () => {
  const t = mockTransport();
  t.push('auth.test', { status: 200, data: { ok: false, error: 'invalid_auth' } });
  const adapter = createSlackAdapter({ request: t.request, connect: t.connect, sleep: t.sleep });
  await assert.rejects(() => adapter.start({ credential: CRED, onInbound: async () => {} }), /invalid_auth/);
  assert.equal(t.callsTo('apps.connections.open').length, 0, 'no socket open after a rejected bot token');
});

test('malformed or partial credentials are refused before any network call', async () => {
  const t = mockTransport();
  const adapter = createSlackAdapter({ request: t.request, connect: t.connect, sleep: t.sleep });
  await assert.rejects(() => adapter.start({ credential: 'not-json', onInbound: async () => {} }), /JSON/);
  await assert.rejects(() => adapter.start({ credential: JSON.stringify({ appToken: 'xapp-' }), onInbound: async () => {} }), /appToken.*botToken|botToken/);
  assert.equal(t.calls.length, 0, 'no calls on malformed credentials');
});

test('start connects Socket Mode: apps.connections.open then the socket', async () => {
  const t = mockTransport();
  const { adapter } = await started(t);
  assert.equal(t.callsTo('auth.test').length, 1);
  assert.equal(t.callsTo('apps.connections.open').length, 1);
  assert.equal(t.sockets.length, 1);
  assert.equal(adapter.status().connected, true);
  await adapter.stop();
});

test('every envelope is ACKed with its envelope_id (Slack redelivers unacked)', async () => {
  const t = mockTransport();
  const { adapter, inbound } = await started(t);
  const ws = t.sockets[0];
  ws.fire(envelope('env-1', { type: 'events_api', event: messageEvent('hello slack') }));
  ws.fire(envelope('env-2', { type: 'events_api', event: messageEvent('second') }));
  await waitFor(() => inbound.length >= 2, 'two inbounds');
  assert.deepEqual(ws.sent.map((s) => s.envelope_id), ['env-1', 'env-2'], 'ACKs match envelope ids in order');
  await adapter.stop();
});

test('bot messages, subtypes, and empty text never route inbound (no echo loops)', async () => {
  const t = mockTransport();
  const { adapter, inbound } = await started(t);
  const ws = t.sockets[0];
  ws.fire(envelope('e1', { type: 'events_api', event: messageEvent('mine', { bot_id: 'B1' }) }));
  ws.fire(envelope('e2', { type: 'events_api', event: messageEvent('edited', { subtype: 'message_changed' }) }));
  ws.fire(envelope('e3', { type: 'events_api', event: messageEvent('   ') }));
  ws.fire(envelope('e4', { type: 'events_api', event: messageEvent('real') }));
  await waitFor(() => inbound.length >= 1, 'the one real message');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(inbound.length, 1);
  assert.equal(inbound[0].text, 'real');
  assert.equal(t.sockets[0].sent.length, 4, 'still ACKed all four envelopes');
  await adapter.stop();
});

test('interactive block actions route as inbound with action id and value', async () => {
  const t = mockTransport();
  const { adapter, inbound } = await started(t);
  t.sockets[0].fire({
    envelope_id: 'i1', type: 'interactive',
    payload: { type: 'block_actions', actions: [{ action_id: 'approve', value: 'approve:abc' }], channel: { id: 'C123' }, user: { id: 'U1' }, response_url: 'https://hooks' },
  });
  await waitFor(() => inbound.length >= 1, 'interactive inbound');
  assert.equal(inbound[0].text, 'approve:approve:abc');
  assert.equal(inbound[0].meta.interaction, true);
  await adapter.stop();
});

test('outbound text posts to the configured channel; empty and missing-target refuse honestly', async () => {
  const t = mockTransport();
  const { adapter } = await started(t);
  await adapter.send({ kind: 'text', payload: { text: 'hi from inferint' } });
  const post = t.callsTo('chat.postMessage').pop();
  assert.equal(post.opts.body.channel, 'C123');
  assert.equal(post.opts.body.text, 'hi from inferint');
  await assert.rejects(() => adapter.send({ kind: 'text', payload: { text: '' } }), /Empty message/);
  await adapter.stop();

  const t2 = mockTransport();
  const noTarget = createSlackAdapter({ request: t2.request, connect: t2.connect, sleep: t2.sleep });
  await noTarget.start({ credential: CRED, onInbound: async () => {} });
  await assert.rejects(() => noTarget.send({ kind: 'text', payload: { text: 'x' } }), /target/);
  await noTarget.stop();
});

test('approvals render as Block Kit buttons with approve/decline values', async () => {
  const t = mockTransport();
  const { adapter } = await started(t);
  await adapter.send({ kind: 'approval', payload: { id: 'n1', prompt: 'Run rm -rf /tmp/x?' } });
  const post = t.callsTo('chat.postMessage').pop();
  const blocks = post.opts.body.blocks;
  const buttons = blocks.find((b) => b.type === 'actions').elements;
  assert.deepEqual(buttons.map((b) => b.value), ['approve:n1', 'decline:n1']);
  await adapter.stop();
});

test('file delivery uploads through files.uploadV2 and needs a real path', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-slack-file-'));
  const file = path.join(root, 'report.txt');
  fs.writeFileSync(file, 'alpha evidence');
  const t = mockTransport();
  const { adapter } = await started(t);
  await adapter.send({ kind: 'file', payload: { path: file, text: 'see attached' } });
  assert.equal(t.callsTo('files.uploadV2').length, 1);
  await assert.rejects(() => adapter.send({ kind: 'file', payload: {} }), /path/);
  await adapter.stop();
  fs.rmSync(root, { recursive: true, force: true });
});

test('429 is honored with the platform retry-after and retried once', async () => {
  const t = mockTransport();
  t.push('chat.postMessage', { status: 429, headers: { 'retry-after': '2' }, data: { ok: false, error: 'rate_limited' } });
  const { adapter } = await started(t);
  await adapter.send({ kind: 'text', payload: { text: 'slow down' } });
  assert.deepEqual(t.sleeps, [2000], 'slept exactly the platform retry-after');
  assert.equal(t.callsTo('chat.postMessage').length, 2, 'one retry');
  await adapter.stop();
});

test('a dropped socket reconnects with a fresh Socket Mode URL; stop orphans pending reconnects', async () => {
  const t = mockTransport();
  const { adapter } = await started(t);
  assert.equal(t.sockets.length, 1);
  t.sockets[0].close();
  // Wait for the ACTUAL reconnected state: the fresh socket's onopen lands a
  // tick after connect() returns, so checking socket creation alone races the
  // connected flag (observed flaky on Windows CI).
  await waitFor(() => t.sockets.length >= 2 && t.callsTo('apps.connections.open').length >= 2 && adapter.status().connected, 'reconnect');
  assert.equal(adapter.status().connected, true);
  await adapter.stop();
  const opens = t.callsTo('apps.connections.open').length;
  t.sockets[t.sockets.length - 1].close();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(t.callsTo('apps.connections.open').length, opens, 'no reconnect after stop');
});

test('service integration: real adapter routes inbound through the reviewed catalog', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-slack-svc-'));
  const vault = new SecretVault({ storage: { encryptString: (v) => Buffer.from(v), decryptString: (b) => b.toString() }, file: path.join(root, 'vault.json') });
  const calls = [];
  const chatId = crypto.randomUUID();
  const store = { root, state: { chats: [{ id: chatId }] } };
  const invoke = async (name, payload) => { calls.push({ name, payload }); return { ok: true }; };
  const service = new ChannelService({ store, invoke, vault, adapters: {} });
  const id = crypto.randomUUID();
  vault.put(SecretVault.alias('channel', id), CRED);
  service.configure({ id, platform: 'slack', chatId, credentialAlias: SecretVault.alias('channel', id), target: 'C123' });
  const t = mockTransport();
  service.adapters[id] = createSlackAdapter({ target: 'C123', request: t.request, connect: t.connect, sleep: t.sleep, reconnectDelayMs: 5 });
  await service.connect(id);
  assert.equal(service.view(id).phase, 'connected');
  t.sockets[0].fire(envelope('svc-1', { type: 'events_api', event: messageEvent('slack hello') }));
  await waitFor(() => calls.length >= 1, 'chat-input-add routing');
  assert.equal(calls[0].name, 'chat-input-add');
  assert.equal(calls[0].payload.chatId, chatId);
  assert.equal(calls[0].payload.text, 'slack hello');
  assert.deepEqual(calls[0].payload.channel, { id, platform: 'slack' });
  await service.disconnect(id);
  assert.equal(service.view(id).phase, 'disconnected');
  fs.rmSync(root, { recursive: true, force: true });
});
test('failed authentication and Socket Mode setup both allow retry on the same adapter', async () => {
  const t = mockTransport();
  const adapter = createSlackAdapter(t);
  for (const method of ['auth.test', 'apps.connections.open']) {
    t.push(method, { status: 401, data: { ok: false, error: 'invalid_auth' } });
    await assert.rejects(adapter.start({ credential: CRED }), /invalid_auth/);
  }
  await adapter.start({ credential: CRED });
  assert.equal(t.sockets.length, 1);
  await adapter.stop();
});
