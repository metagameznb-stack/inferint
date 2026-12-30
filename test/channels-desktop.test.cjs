'use strict';
// Channels desktop wiring (master doc item 6): the desktop surface builds
// official-API adapters per configured platform over the real vault, routes
// inbound through the reviewed chat-input-add seam, and keeps channel
// management on the desktop contract. Tests inject mock transports — no
// credentials, no network.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { register, buildAdapter } = require('../src/channels/desktop.cjs');
const { SecretVault } = require('../src/storage/secret-vault.cjs');

function mockStorage() {
  const store = new Map(); let n = 0;
  return {
    encryptString(value) { const handle = Buffer.from('opaque-handle-' + (++n)); store.set(handle.toString(), value); return handle; },
    decryptString(buf) { return store.get(Buffer.isBuffer(buf) ? buf.toString() : buf); },
  };
}

// Transport whose getUpdates blocks forever (long-poll semantics) so the
// adapter's poll loop parks instead of spinning; everything else is ok.
function okTransport(calls) {
  return async (url, opts = {}) => {
    calls.push({ url, opts });
    const method = url.split('/').pop();
    if (method === 'getUpdates') return new Promise(() => {});
    return { status: 200, headers: {}, json: async () => ({ ok: true, result: { message_id: 1 } }), bytes: async () => Buffer.alloc(0) };
  };
}

function harness(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-ch-desktop-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const vault = new SecretVault({ storage: mockStorage(), file: path.join(root, 'vault.json') });
  const calls = [];
  const handlers = new Map();
  const store = { root, state: { chats: [{ id: crypto.randomUUID() }] } };
  const invoke = async (name, payload) => { calls.push({ name, payload }); return { ok: true }; };
  const handle = (name, fn) => handlers.set(name, fn);
  const channels = register({ store, vault, handle, invoke });
  return { root, vault, calls, handlers, store, invoke, channels, chatId: store.state.chats[0].id };
}

test('desktop wiring registers the six channels handlers on the desktop surface', (t) => {
  const h = harness(t);
  for (const name of ['channels-list', 'channels-status', 'channels-configure', 'channels-connect', 'channels-disconnect', 'channels-deliver'])
    assert.ok(h.handlers.has(name), name + ' registered');
  const contract = require('../src/contracts/actions.cjs');
  for (const name of ['channels-list', 'channels-status', 'channels-configure', 'channels-connect', 'channels-disconnect', 'channels-deliver'])
    assert.ok(contract.portalNames.includes(name) === false, name + ' stays off the remote portal surface');
});

test('channels-credential-set stores the secret in the vault and returns only the alias', (t) => {
  const h = harness(t);
  const id = crypto.randomUUID();
  const res = h.handlers.get('channels-credential-set')({ id, secret: 'tok-secret' });
  assert.equal(res.stored, true);
  assert.equal(res.alias, 'channel:' + id);
  assert.equal(h.vault.has('channel:' + id), true);
  assert.equal(h.vault.get('channel:' + id), 'tok-secret');
  assert.doesNotMatch(JSON.stringify(res), /tok-secret/, 'the secret never travels in the reply');
  assert.throws(() => h.handlers.get('channels-credential-set')({ id, secret: '' }), /needs/);
});

test('configure -> connect builds the official-API adapter for the platform and delivers', async (t) => {
  const h = harness(t);
  const calls = [];
  const id = crypto.randomUUID();
  h.vault.put(SecretVault.alias('channel', id), 'tok-secret');
  const desktop = register({ store: h.store, vault: h.vault, handle: () => {}, invoke: h.invoke, transports: { request: okTransport(calls) } });
  const svc = desktop.service;
  svc.configure({ id, platform: 'telegram', chatId: h.chatId, credentialAlias: SecretVault.alias('channel', id), target: '555' });
  svc.adapterFor = (row) => buildAdapter({ row, store: h.store, transports: { request: okTransport(calls) } });
  const view = await svc.connect(id);
  assert.equal(view.phase, 'connected');
  const sent = await svc.deliver(id, { kind: 'text', payload: { text: 'via wiring' } });
  assert.ok(sent);
  const post = calls.find((c) => c.url.includes('/sendMessage'));
  assert.ok(post, 'sendMessage reached the official Bot API');
  assert.equal(post.opts.body.chat_id, '555');
  assert.equal(post.opts.body.text, 'via wiring');
  await svc.disconnect(id);
  assert.equal(svc.view(id).phase, 'disconnected');
});

test('reconfigure invalidates the cached adapter (no stale target)', async (t) => {
  const h = harness(t);
  const id = crypto.randomUUID();
  h.vault.put(SecretVault.alias('channel', id), 'tok-secret');
  const svc = h.channels.service;
  svc.configure({ id, platform: 'telegram', chatId: h.chatId, credentialAlias: SecretVault.alias('channel', id), target: 'old' });
  const first = svc.adapterFor(svc.row(id));
  svc.adapters[id] = first;
  svc.configure({ id, platform: 'telegram', chatId: h.chatId, credentialAlias: SecretVault.alias('channel', id), target: 'new' });
  assert.equal(svc.adapters[id], undefined, 'stale adapter dropped on reconfigure');
});

test('a platform without an official-API adapter is refused honestly', async (t) => {
  const h = harness(t);
  const id = crypto.randomUUID();
  h.vault.put(SecretVault.alias('channel', id), 'tok-secret');
  const svc = h.channels.service;
  svc.configure({ id, platform: 'whatsapp', chatId: h.chatId, credentialAlias: SecretVault.alias('channel', id) });
  await assert.rejects(() => svc.connect(id), /No official-API adapter/);
});

test('buildAdapter maps every wired platform to its official-API adapter', () => {
  const store = { root: fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-ch-build-')) };
  for (const [platform, expected] of [['telegram', 'telegram'], ['discord', 'discord'], ['slack', 'slack']]) {
    const adapter = buildAdapter({ row: { id: crypto.randomUUID(), platform, target: 'x' }, store });
    assert.equal(adapter.platform, expected);
  }
  fs.rmSync(store.root, { recursive: true, force: true });
});

test('close disconnects every configured channel (honest shutdown)', async (t) => {
  const h = harness(t);
  const calls = [];
  const id = crypto.randomUUID();
  h.vault.put(SecretVault.alias('channel', id), 'tok-secret');
  const svc = h.channels.service;
  svc.configure({ id, platform: 'telegram', chatId: h.chatId, credentialAlias: SecretVault.alias('channel', id), target: '1' });
  svc.adapterFor = (row) => buildAdapter({ row, store: h.store, transports: { request: okTransport(calls) } });
  await svc.connect(id);
  assert.equal(svc.view(id).phase, 'connected');
  await h.channels.close();
  assert.equal(svc.view(id).phase, 'disconnected');
});
test('changing destination requires a completed disconnect and fences stale callbacks', async t => {
  const h = harness(t), svc = h.channels.service, id = crypto.randomUUID();
  const row = { id, platform: 'telegram', chatId: h.chatId, credentialAlias: SecretVault.alias('channel', id) };
  h.vault.put(row.credentialAlias, 'fixture');
  svc.configure({ ...row, target: 'old' });
  let oldSink, stops = 0;
  svc.adapters[id] = { start: async p => { oldSink = p.onInbound; }, stop: async () => { stops++; } };
  await svc.connect(id);
  assert.throws(() => svc.configure({ ...row, target: null }), /Disconnect/);
  await svc.disconnect(id);
  assert.equal(stops, 1);
  svc.configure({ ...row, target: null });
  assert.equal(svc.row(id).target, null);
  svc.adapters[id] = { start: async () => {}, stop: async () => {} };
  await svc.connect(id);
  assert.deepEqual(await oldSink({ text: 'late' }), { accepted: false });
  await svc.disconnect(id);
});
