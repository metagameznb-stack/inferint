'use strict';
// Telegram Bot API adapter (master doc item 6, Tier 1): official-API contract
// proven with an injectable transport — credential validation, long-polling
// inbound, acked-offset restart honesty, 429 handling, the 50 MB document cap,
// inline-keyboard approvals, and end-to-end inbound routing through the
// reviewed chat action catalog.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { createTelegramAdapter, DOCUMENT_CAP_BYTES } = require('../src/channels/telegram.cjs');
const { ChannelService } = require('../src/channels/service.cjs');
const { SecretVault } = require('../src/storage/secret-vault.cjs');

// Transport mock with realistic long-polling semantics: getUpdates blocks
// (like Telegram's 25s hold) until a response is queued — no busy loops.
function mockTransport() {
  const calls = [];
  const queues = new Map(); // method -> array of canned responses
  const pollWaiters = [];
  const sleeps = [];
  function queueFor(method) {
    if (!queues.has(method)) queues.set(method, []);
    return queues.get(method);
  }
  const wrap = (next) => ({ status: next.status, json: async () => next.data, bytes: async () => next.bytes || Buffer.alloc(0) });
  const request = async (url, opts = {}) => {
    calls.push({ url, opts });
    const method = url.split('/').pop();
    if (method === 'getUpdates' && queueFor('getUpdates').length === 0) {
      const next = await new Promise((resolve) => pollWaiters.push(resolve));
      return wrap(next);
    }
    const q = queueFor(method);
    const next = q.length ? q.shift() : { status: 200, data: { ok: true, result: { message_id: 1 } } };
    return wrap(next);
  };
  return {
    calls, queues, sleeps, request,
    sleep: async (ms) => { sleeps.push(ms); },
    push(method, response) {
      const q = queueFor(method);
      if (method === 'getUpdates' && pollWaiters.length) pollWaiters.shift()(response);
      else q.push(response);
    },
    callsTo(method) { return calls.filter((c) => c.url.endsWith('/' + method)); },
  };
}

const ok = (result) => ({ status: 200, data: { ok: true, result } });
const messageUpdate = (id, text, chatId = 42) => ({ update_id: id, message: { message_id: id, chat: { id: chatId }, from: { username: 'mike' }, text } });

async function waitFor(predicate, label) {
  for (let i = 0; i < 200; i++) { if (predicate()) return; await new Promise((r) => setTimeout(r, 10)); }
  throw Error('timed out waiting for ' + label);
}

test('start validates the credential against getMe and refuses honestly on rejection', async () => {
  const t = mockTransport();
  t.push('getMe', { status: 401, data: { ok: false, description: 'Unauthorized' } });
  const adapter = createTelegramAdapter({ request: t.request, sleep: t.sleep });
  await assert.rejects(() => adapter.start({ credential: 'bad-token', onInbound: async () => {} }), /Unauthorized/);
  assert.equal(t.callsTo('deleteWebhook').length, 0, 'no webhook call after a rejected credential');
});

test('inbound: long-polling delivers message text and acks the offset', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-tg-'));
  const t = mockTransport();
  const got = [];
  const adapter = createTelegramAdapter({ request: t.request, sleep: t.sleep, stateDir: dir });
  await adapter.start({ credential: 'tok', onInbound: (m) => { got.push(m); } });
  t.push('getUpdates', ok([messageUpdate(101, 'hello from telegram')]));
  await waitFor(() => got.length === 1, 'inbound message');
  assert.equal(got[0].text, 'hello from telegram');
  assert.equal(got[0].meta.chatId, 42);
  await waitFor(() => fs.existsSync(path.join(dir, 'telegram-offset.json')), 'offset ack');
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'telegram-offset.json'), 'utf8'));
  assert.equal(saved.offset, 102, 'offset acked past the processed update');
  await adapter.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('restart honesty: a new adapter resumes from the acked offset, nothing replayed', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-tg-'));
  fs.writeFileSync(path.join(dir, 'telegram-offset.json'), JSON.stringify({ offset: 500 }));
  const t = mockTransport();
  const adapter = createTelegramAdapter({ request: t.request, sleep: t.sleep, stateDir: dir });
  await adapter.start({ credential: 'tok', onInbound: async () => {} });
  await waitFor(() => t.callsTo('getUpdates').length >= 1, 'first poll');
  const body = t.callsTo('getUpdates')[0].opts.body;
  assert.equal(body.offset, 500, 'resumes from the ack point — no replay of processed updates');
  await adapter.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('callback_query: answered on the platform and surfaced as inbound data', async () => {
  const t = mockTransport();
  const got = [];
  const adapter = createTelegramAdapter({ request: t.request, sleep: t.sleep });
  await adapter.start({ credential: 'tok', onInbound: (m) => { got.push(m); } });
  t.push('getUpdates', ok([{ update_id: 7, callback_query: { id: 'cq1', data: 'approve:abc', message: { chat: { id: 42 } } } }]));
  await waitFor(() => got.length === 1, 'callback inbound');
  assert.equal(got[0].text, 'approve:abc');
  assert.equal(got[0].meta.callbackQuery, true);
  await waitFor(() => t.callsTo('answerCallbackQuery').length === 1, 'callback ack');
  await adapter.stop();
});

test('outbound: text sends to the configured target via the official API', async () => {
  const t = mockTransport();
  const adapter = createTelegramAdapter({ target: '123456', request: t.request, sleep: t.sleep });
  await adapter.start({ credential: 'tok', onInbound: async () => {} });
  const res = await adapter.send({ kind: 'text', payload: { text: 'result ready' } });
  assert.equal(res.message_id, 1);
  const sent = t.callsTo('sendMessage')[0];
  assert.equal(sent.opts.body.chat_id, '123456');
  assert.equal(sent.opts.body.text, 'result ready');
  await adapter.stop();
});

test('outbound: approvals use inline-keyboard buttons with callback data', async () => {
  const t = mockTransport();
  const adapter = createTelegramAdapter({ target: '@ops', request: t.request, sleep: t.sleep });
  await adapter.start({ credential: 'tok', onInbound: async () => {} });
  await adapter.send({ kind: 'approval', payload: { id: 'job-9', prompt: 'Run the research job?' } });
  const kb = t.callsTo('sendMessage')[0].opts.body.reply_markup.inline_keyboard;
  assert.equal(kb[0][0].text, 'Approve');
  assert.equal(kb[0][0].callback_data, 'approve:job-9');
  assert.equal(kb[0][1].text, 'Decline');
  assert.equal(kb[0][1].callback_data, 'decline:job-9');
  await adapter.stop();
});

test('outbound: the 50 MB sendDocument cap is enforced before any upload', async () => {
  const t = mockTransport();
  const adapter = createTelegramAdapter({ target: '1', request: t.request, sleep: t.sleep });
  await adapter.start({ credential: 'tok', onInbound: async () => {} });
  const big = Buffer.alloc(DOCUMENT_CAP_BYTES + 1, 1);
  await assert.rejects(() => adapter.send({ kind: 'file', payload: { bytes: big } }), /50 MB/);
  assert.equal(t.callsTo('sendDocument').length, 0, 'no upload attempted past the cap');
  await adapter.stop();
});

test('outbound: a 429 is honored with the platform retry_after, then delivered', async () => {
  const t = mockTransport();
  const adapter = createTelegramAdapter({ target: '1', request: t.request, sleep: t.sleep });
  await adapter.start({ credential: 'tok', onInbound: async () => {} });
  t.push('sendMessage', { status: 429, data: { ok: false, parameters: { retry_after: 3 } } });
  const res = await adapter.send({ kind: 'text', payload: { text: 'late but delivered' } });
  assert.equal(res.message_id, 1, 'platform result after the retry');
  assert.ok(t.sleeps.includes(3000), 'slept the platform retry_after');
  assert.equal(t.callsTo('sendMessage').length, 2, 'retried exactly once');
  await adapter.stop();
});

test('service integration: real adapter routes inbound through the reviewed catalog', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-tg-svc-'));
  const vault = new SecretVault({ storage: { encryptString: (v) => Buffer.from(v), decryptString: (b) => b.toString() }, file: path.join(root, 'vault.json') });
  const calls = [];
  const chatId = crypto.randomUUID();
  const store = { root, state: { chats: [{ id: chatId }] } };
  const invoke = async (name, payload) => { calls.push({ name, payload }); return { ok: true }; };
  const service = new ChannelService({ store, invoke, vault, adapters: {} });
  const id = crypto.randomUUID();
  vault.put(SecretVault.alias('channel', id), 'tok-secret');
  service.configure({ id, platform: 'telegram', chatId, credentialAlias: SecretVault.alias('channel', id), target: '777' });
  const t = mockTransport();
  service.adapters[id] = createTelegramAdapter({ target: '777', request: t.request, sleep: t.sleep, stateDir: root });
  await service.connect(id);
  assert.equal(service.view(id).phase, 'connected');
  const got = [];
  t.push('getUpdates', ok([messageUpdate(9, 'channel hello')]));
  // The adapter's onInbound routes into the service; watch the catalog call.
  await waitFor(() => calls.length >= 1, 'chat-input-add routing');
  assert.equal(calls[0].name, 'chat-input-add');
  assert.equal(calls[0].payload.chatId, chatId);
  assert.equal(calls[0].payload.text, 'channel hello');
  assert.deepEqual(calls[0].payload.channel, { id, platform: 'telegram' });
  await service.disconnect(id);
  assert.equal(service.view(id).phase, 'disconnected');
  fs.rmSync(root, { recursive: true, force: true });
});