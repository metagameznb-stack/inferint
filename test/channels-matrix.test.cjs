'use strict';
// Matrix adapter (master doc item 6, Tier 1): official Client-Server API
// proven with an injectable transport — token validation (whoami), room join,
// first-sync history discard, room-scope + self-loop guardrails, acked
// next_batch cursor restart honesty, txnId idempotency, 429 handling, media
// uploads, and end-to-end inbound routing through the reviewed chat catalog.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { createMatrixAdapter } = require('../src/channels/matrix.cjs');
const { ChannelService } = require('../src/channels/service.cjs');
const { SecretVault } = require('../src/storage/secret-vault.cjs');

const HS = 'https://matrix.example.org';
const ROOM = '!room1:example.org';
const CRED = JSON.stringify({ homeserver: HS, accessToken: 'syt_bot_token', userId: '@bot:example.org' });

// Transport mock with Matrix sync long-poll semantics: /sync blocks (like the
// 30s server hold) until a response is queued — no busy loops. Other methods
// serve queued responses by substring match, then honest defaults.
function mockTransport() {
  const calls = [];
  const queues = []; // { match, responses: [] } for non-sync methods
  const syncQueue = [];
  const syncWaiters = [];
  const sleeps = [];
  function qFor(match) {
    let e = queues.find((q) => q.match === match);
    if (!e) { e = { match, responses: [] }; queues.push(e); }
    return e;
  }
  const request = async (url, opts = {}) => {
    calls.push({ url, opts });
    if (url.includes('/_matrix/client/v3/sync')) {
      if (syncQueue.length) return syncQueue.shift();
      return await new Promise((resolve) => syncWaiters.push(resolve)); // server holds the connection
    }
    const e = queues.find((q) => url.includes(q.match) && q.responses.length);
    if (e) return e.responses.shift();
    if (url.includes('/whoami')) return { status: 200, json: async () => ({ user_id: '@bot:example.org' }) };
    if (url.includes('/join')) return { status: 200, json: async () => ({ room_id: ROOM }) };
    return { status: 200, json: async () => ({}) };
  };
  return {
    calls, sleeps, request,
    sleep: async (ms) => { sleeps.push(ms); },
    pushSync(response) {
      if (syncWaiters.length) syncWaiters.shift()(response); // wake a held connection
      else syncQueue.push(response);
    },
    push(match, response) { qFor(match).responses.push(response); },
    callsTo(frag) { return calls.filter((c) => c.url.includes(frag)); },
  };
}

const syncBatch = (nextBatch, events, room = ROOM) => ({
  status: 200,
  json: async () => ({ next_batch: nextBatch, rooms: { join: { [room]: { timeline: { events } } } } }),
});
const msgEvent = (sender, text, extra = {}) => ({
  type: 'm.room.message', event_id: '$' + Math.random().toString(36).slice(2), sender,
  origin_server_ts: 1, content: { msgtype: 'm.text', body: text, ...extra },
});

async function waitFor(predicate, label) {
  for (let i = 0; i < 300; i++) { if (predicate()) return; await new Promise((r) => setTimeout(r, 10)); }
  throw Error('timed out waiting for ' + label);
}

// Start with an empty first sync pre-queued so the adapter connects without
// waiting on the 20s deadline; every test then pushes its own batches.
async function started(t, { stateDir = null, target = ROOM } = {}) {
  t.pushSync(syncBatch('s1', []));
  const adapter = createMatrixAdapter({ target, stateDir, request: t.request, sleep: t.sleep });
  const inbound = [];
  await adapter.start({ credential: CRED, onInbound: (m) => inbound.push(m) });
  return { adapter, inbound };
}

test('malformed credentials are refused before any network call', async () => {
  const t = mockTransport();
  const adapter = createMatrixAdapter({ request: t.request, sleep: t.sleep });
  await assert.rejects(() => adapter.start({ credential: 'not-json', onInbound: async () => {} }), /JSON/);
  await assert.rejects(() => adapter.start({ credential: JSON.stringify({ homeserver: 'ftp://x', accessToken: 't' }), onInbound: async () => {} }), /homeserver URL/);
  await assert.rejects(() => adapter.start({ credential: JSON.stringify({ homeserver: HS }), onInbound: async () => {} }), /accessToken/);
  assert.equal(t.calls.length, 0, 'no calls on malformed credentials');
});

test('start validates the token via whoami and refuses honestly on rejection', async () => {
  const t = mockTransport();
  t.push('whoami', { status: 401, json: async () => ({ errcode: 'M_UNKNOWN_TOKEN', error: 'Unknown token' }) });
  const adapter = createMatrixAdapter({ request: t.request, sleep: t.sleep });
  await assert.rejects(() => adapter.start({ credential: CRED, onInbound: async () => {} }), /auth rejected|Unknown token/);
  assert.equal(t.callsTo('/join').length, 0, 'no join after a rejected token');
  assert.equal(t.callsTo('/sync').length, 0, 'no sync after a rejected token');
});

test('a userId that contradicts the token owner is refused', async () => {
  const t = mockTransport();
  const cred = JSON.stringify({ homeserver: HS, accessToken: 'syt', userId: '@someoneelse:example.org' });
  const adapter = createMatrixAdapter({ request: t.request, sleep: t.sleep });
  await assert.rejects(() => adapter.start({ credential: cred, onInbound: async () => {} }), /does not match/);
});

test('first sync discards history; only post-cursor batches route inbound', async () => {
  const t = mockTransport();
  // The very first sync carries a backlog — it must be discarded, not replayed.
  t.pushSync(syncBatch('s2', [msgEvent('@mike:example.org', 'old backlog')]));
  const adapter = createMatrixAdapter({ target: ROOM, request: t.request, sleep: t.sleep });
  const inbound = [];
  await adapter.start({ credential: CRED, onInbound: (m) => inbound.push(m) });
  assert.equal(inbound.length, 0, 'first-sync backlog never routes');
  await waitFor(() => t.callsTo('/sync').length >= 2, 'second sync issued');
  assert.match(t.callsTo('/sync')[1].url, /since=s2/, 'cursor acked and used');
  t.pushSync(syncBatch('s3', [msgEvent('@mike:example.org', 'hello matrix')]));
  await waitFor(() => inbound.length >= 1, 'inbound routing');
  assert.equal(inbound[0].text, 'hello matrix');
  assert.equal(inbound[0].meta.room, ROOM);
  await adapter.stop();
});

test('room-scope filter: other rooms never route', async () => {
  const t = mockTransport();
  const { adapter, inbound } = await started(t);
  const batch = {
    status: 200,
    json: async () => ({
      next_batch: 's2',
      rooms: { join: {
        '!other:example.org': { timeline: { events: [msgEvent('@mike:example.org', 'wrong room')] } },
        [ROOM]: { timeline: { events: [] } },
      } },
    }),
  };
  t.pushSync(batch);
  await waitFor(() => t.callsTo('/sync').length >= 3, 'batch consumed');
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(inbound.length, 0, 'other-room events ignored');
  await adapter.stop();
});

test('self-loop guard: the bot\'s own messages never route', async () => {
  const t = mockTransport();
  const { adapter, inbound } = await started(t);
  t.pushSync(syncBatch('s2', [msgEvent('@bot:example.org', 'my own echo')]));
  await waitFor(() => t.callsTo('/sync').length >= 3, 'batch consumed');
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(inbound.length, 0, 'own sender filtered');
  await adapter.stop();
});

test('non-text msgtypes (notices, files, encrypted, blank) never route as text', async () => {
  const t = mockTransport();
  const { adapter, inbound } = await started(t);
  const events = [
    { type: 'm.room.message', sender: '@mike:example.org', content: { msgtype: 'm.notice', body: 'a notice' } },
    { type: 'm.room.message', sender: '@mike:example.org', content: { msgtype: 'm.file', url: 'mxc://x', body: 'f.txt' } },
    { type: 'm.room.message', sender: '@mike:example.org', content: { msgtype: 'm.room.encrypted', ciphertext: {} } },
    msgEvent('@mike:example.org', '   '),
  ];
  t.pushSync(syncBatch('s2', events));
  await waitFor(() => t.callsTo('/sync').length >= 3, 'batch consumed');
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(inbound.length, 0, 'only m.text routes');
  await adapter.stop();
});

test('outbound text uses PUT send with a stable txnId; 429 retries once with the same txnId', async () => {
  const t = mockTransport();
  const { adapter } = await started(t);
  t.push('send/m.room.message', { status: 429, json: async () => ({ errcode: 'M_LIMIT_EXCEEDED', retry_after_ms: 1500 }) });
  await adapter.send({ kind: 'text', payload: { text: 'hi matrix' } });
  const sends = t.callsTo('/send/m.room.message/');
  assert.equal(sends.length, 2, 'one retry');
  const txn1 = sends[0].url.split('/').pop();
  const txn2 = sends[1].url.split('/').pop();
  assert.equal(txn1, txn2, 'same txnId across the retry (spec idempotency)');
  assert.ok(t.sleeps.includes(1500), 'slept the platform retry_after_ms (got ' + JSON.stringify(t.sleeps) + ')');
  assert.equal(sends[1].opts.body.body, 'hi matrix');
  await adapter.stop();
});

test('approvals are refused with the documented limit; missing target refuses honestly', async () => {
  const t = mockTransport();
  const { adapter } = await started(t);
  await assert.rejects(() => adapter.send({ kind: 'approval', payload: {} }), /approvals/);
  await adapter.stop();

  const t2 = mockTransport();
  const adapter2 = createMatrixAdapter({ request: t2.request, sleep: t2.sleep });
  await assert.rejects(() => adapter2.start({ credential: CRED, onInbound: async () => {} }), /target/);
  assert.equal(t2.callsTo('/join').length, 0, 'no join without a target');
});

test('file delivery uploads via the media API then sends m.file', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-matrix-file-'));
  const file = path.join(root, 'report.txt');
  fs.writeFileSync(file, 'matrix evidence');
  const t = mockTransport();
  t.push('media/v3/upload', { status: 200, json: async () => ({ content_uri: 'mxc://example.org/abc123' }) });
  const { adapter } = await started(t, { stateDir: root });
  await adapter.send({ kind: 'file', payload: { path: file } });
  assert.equal(t.callsTo('/media/v3/upload').length, 1);
  const sends = t.callsTo('/send/m.room.message/');
  assert.equal(sends[sends.length - 1].opts.body.msgtype, 'm.file');
  assert.equal(sends[sends.length - 1].opts.body.url, 'mxc://example.org/abc123');
  await adapter.stop();
  fs.rmSync(root, { recursive: true, force: true });
});

test('restart resumes from the acked cursor — backlog is never replayed', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-matrix-cursor-'));
  fs.writeFileSync(path.join(root, 'matrix-cursor.json'), JSON.stringify({ nextBatch: 's500' }));
  const t = mockTransport();
  const { adapter, inbound } = await started(t, { stateDir: root });
  await waitFor(() => t.callsTo('/sync').length >= 2, 'first sync after restart');
  assert.match(t.callsTo('/sync')[0].url, /since=s500/, 'restarts from the ack point');
  t.pushSync(syncBatch('s501', [msgEvent('@mike:example.org', 'after restart')]));
  await waitFor(() => inbound.length >= 1, 'post-cursor routing');
  assert.equal(inbound[0].text, 'after restart');
  const cursor = JSON.parse(fs.readFileSync(path.join(root, 'matrix-cursor.json'), 'utf8'));
  assert.equal(cursor.nextBatch, 's501', 'cursor acked forward');
  await adapter.stop();
  fs.rmSync(root, { recursive: true, force: true });
});

test('service integration: real adapter routes inbound through the reviewed catalog', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-matrix-svc-'));
  const vault = new SecretVault({ storage: { encryptString: (v) => Buffer.from(v), decryptString: (b) => b.toString() }, file: path.join(root, 'vault.json') });
  const calls = [];
  const chatId = crypto.randomUUID();
  const store = { root, state: { chats: [{ id: chatId }] } };
  const invoke = async (name, payload) => { calls.push({ name, payload }); return { ok: true }; };
  const service = new ChannelService({ store, invoke, vault, adapters: {} });
  const id = crypto.randomUUID();
  vault.put(SecretVault.alias('channel', id), CRED);
  service.configure({ id, platform: 'matrix', chatId, credentialAlias: SecretVault.alias('channel', id), target: ROOM });
  const t = mockTransport();
  t.pushSync(syncBatch('s1', []));
  service.adapters[id] = createMatrixAdapter({ target: ROOM, request: t.request, sleep: t.sleep });
  await service.connect(id);
  assert.equal(service.view(id).phase, 'connected');
  t.pushSync(syncBatch('s2', [msgEvent('@mike:example.org', 'matrix hello')]));
  await waitFor(() => calls.length >= 1, 'chat-input-add routing');
  assert.equal(calls[0].name, 'chat-input-add');
  assert.equal(calls[0].payload.chatId, chatId);
  assert.equal(calls[0].payload.text, 'matrix hello');
  assert.deepEqual(calls[0].payload.channel, { id, platform: 'matrix' });
  await service.disconnect(id);
  assert.equal(service.view(id).phase, 'disconnected');
  fs.rmSync(root, { recursive: true, force: true });
});