'use strict';
// Channel framework (master doc item 6): capability honesty, vault-aliased
// credentials, inbound routed through the reviewed chat action catalog,
// outbound capability gating, credential-rotation awareness, restart honesty.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { ChannelService } = require('../src/channels/service.cjs');
const { PLATFORMS, CAPABILITIES, supported, assertSupported } = require('../src/channels/capabilities.cjs');
const { LoopbackAdapter } = require('../src/channels/loopback.cjs');
const { SecretVault } = require('../src/storage/secret-vault.cjs');

function mockStorage() {
  const store = new Map(); let n = 0;
  return {
    encryptString(value) { const handle = Buffer.from('opaque-handle-' + (++n)); store.set(handle.toString(), value); return handle; },
    decryptString(buf) { return store.get(Buffer.isBuffer(buf) ? buf.toString() : buf); },
  };
}

function harness(t, { authorize = null, platform = 'telegram' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-channels-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const vault = new SecretVault({ storage: mockStorage(), file: path.join(root, 'vault.json') });
  const calls = [];
  const store = { root, state: { chats: [{ id: crypto.randomUUID() }] } };
  const invoke = async (name, payload) => { calls.push({ name, payload }); return { ok: true }; };
  const service = new ChannelService({ store, invoke, vault, adapters: {}, authorize });
  const id = crypto.randomUUID();
  return { root, vault, store, calls, service, id, chatId: store.state.chats[0].id, platform };
}

function credential(h, token = 'tok-secret-value') {
  h.vault.put(SecretVault.alias('channel', h.id), token);
  h.service.configure({ id: h.id, platform: h.platform, chatId: h.chatId, credentialAlias: SecretVault.alias('channel', h.id) });
  h.service.adapters[h.id] = new LoopbackAdapter({ platform: h.platform });
  return token;
}

test('capability registry documents every platform and refuses unsupported operations honestly', () => {
  for (const pid of ['telegram', 'discord', 'slack', 'email', 'teams', 'whatsapp']) {
    const caps = PLATFORMS[pid];
    assert.ok(caps, pid + ' documented');
    for (const c of CAPABILITIES) assert.equal(typeof caps[c], 'boolean', pid + '.' + c + ' is a boolean fact');
    assert.ok(caps.notes.length > 20, pid + ' carries documented limits');
  }
  assert.equal(supported('email', 'approvals'), false);
  assert.equal(supported('whatsapp', 'edit'), false);
  assert.equal(supported('telegram', 'files'), true);
  assert.throws(() => assertSupported('email', 'approvals'), /Email .* does not support approvals/);
  assert.throws(() => assertSupported('whatsapp', 'edit'), /WhatsApp .* does not support edit/);
  assert.throws(() => assertSupported('nope', 'inbound'), /Unknown channel platform/);
  assert.throws(() => assertSupported('telegram', 'teleport'), /Unknown channel capability/);
});

test('configure binds to an existing conversation and stores only the vault alias, never a token', (t) => {
  const h = harness(t);
  const token = 'tok-secret-value';
  h.vault.put(SecretVault.alias('channel', h.id), token);
  h.service.configure({ id: h.id, platform: 'telegram', chatId: h.chatId, credentialAlias: 'channel:' + h.id });
  const file = JSON.parse(fs.readFileSync(path.join(h.root, 'channels', 'config.json'), 'utf8'));
  assert.equal(file.schema, 'inferint.channels/1');
  assert.ok(!JSON.stringify(file).includes(token), 'config file never contains the token');
  assert.throws(() => h.service.configure({ id: crypto.randomUUID(), platform: 'myspace', chatId: h.chatId, credentialAlias: 'channel:x' }), /Unknown channel platform/);
  assert.throws(() => h.service.configure({ id: crypto.randomUUID(), platform: 'telegram', chatId: crypto.randomUUID(), credentialAlias: 'channel:x' }), /existing conversation/);
  assert.throws(() => h.service.configure({ id: crypto.randomUUID(), platform: 'telegram', chatId: h.chatId, credentialAlias: token }), /vault alias reference.*never a token/);
});

test('connect resolves the credential from the vault at point of use and status never exposes it', async (t) => {
  const h = harness(t);
  await assert.rejects(() => h.service.connect(h.id), /Channel not configured/);
  const token = credential(h);
  delete h.service.adapters[h.id];
  await assert.rejects(() => h.service.connect(h.id), /No adapter/);
  h.service.adapters[h.id] = new LoopbackAdapter({ platform: 'discord' });
  await assert.rejects(() => h.service.connect(h.id), /Adapter platform mismatch/);
  h.service.adapters[h.id] = new LoopbackAdapter({ platform: h.platform });
  // credential is in the vault; connect must succeed and never echo the token
  const view = await h.service.connect(h.id);
  assert.equal(view.phase, 'connected');
  assert.ok(!JSON.stringify(h.service.list()).includes(token), 'list() never contains the credential');
  await h.service.disconnect(h.id);
  assert.equal(h.service.view(h.id).phase, 'disconnected');
});

test('missing vault credential is refused with the exact alias to fix', async (t) => {
  const h = harness(t);
  h.service.configure({ id: h.id, platform: h.platform, chatId: h.chatId, credentialAlias: 'channel:' + h.id });
  h.service.adapters[h.id] = new LoopbackAdapter({ platform: h.platform });
  await assert.rejects(() => h.service.connect(h.id), new RegExp('credential missing.*' + 'channel:' + h.id));
});

test('inbound messages route through the reviewed chat action catalog into the bound conversation', async (t) => {
  const h = harness(t);
  credential(h);
  await assert.rejects(() => h.service.inbound(h.id, { text: 'hi' }), /not connected/);
  await h.service.connect(h.id);
  await assert.rejects(() => h.service.inbound(h.id, { text: '   ' }), /Empty channel message/);
  await h.service.inbound(h.id, { text: 'hello from telegram' });
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].name, 'chat-input-add');
  assert.equal(h.calls[0].payload.chatId, h.chatId);
  assert.equal(h.calls[0].payload.text, 'hello from telegram');
  assert.equal(h.calls[0].payload.channel.platform, h.platform);
});

test('outbound delivery is capability-gated with the documented platform limit', async (t) => {
  const h = harness(t, { platform: 'email' });
  credential(h);
  await h.service.connect(h.id);
  await assert.rejects(() => h.service.deliver(h.id, { kind: 'approval', payload: {} }), /Email .* does not support approvals/);
  await h.service.deliver(h.id, { kind: 'text', payload: { text: 'report ready' } });
  await h.service.deliver(h.id, { kind: 'file', payload: { name: 'report.md' } });
  const sent = h.service.adapters[h.id].sent;
  assert.equal(sent.length, 2);
  assert.equal(sent[0].kind, 'text');
  assert.equal(sent[1].kind, 'file');
  await h.service.disconnect(h.id);
  await assert.rejects(() => h.service.deliver(h.id, { kind: 'text' }), /not connected/);
});

test('a rotated credential blocks delivery until the channel reconnects', async (t) => {
  const h = harness(t);
  credential(h, 'tok-old');
  await h.service.connect(h.id);
  h.vault.put(SecretVault.alias('channel', h.id), 'tok-new'); // rotation
  await assert.rejects(() => h.service.deliver(h.id, { kind: 'text' }), /credential rotated; reconnect/);
  await h.service.disconnect(h.id);
  await h.service.connect(h.id);
  await h.service.deliver(h.id, { kind: 'text', payload: { text: 'ok' } });
  assert.equal(h.service.adapters[h.id].sent.length, 1);
});

test('restart honesty: channels start disconnected, config survives, nothing is replayed', async (t) => {
  const h = harness(t);
  credential(h);
  await h.service.connect(h.id);
  const root = h.root;
  const calls2 = [];
  const vault2 = new SecretVault({ storage: mockStorage(), file: path.join(root, 'vault.json') });
  const service2 = new ChannelService({ store: { root, state: h.store.state }, invoke: async (n, p) => calls2.push(n), vault: vault2, adapters: { [h.id]: new LoopbackAdapter({ platform: h.platform }) } });
  assert.equal(service2.list().length, 1, 'config survives restart');
  assert.equal(service2.view(h.id).phase, 'disconnected');
  assert.match(service2.view(h.id).reason, /restarted; the channel was not reconnected and nothing in flight was replayed/);
  await assert.rejects(() => service2.deliver(h.id, { kind: 'text' }), /not connected/);
  assert.equal(calls2.length, 0, 'nothing replayed');
});

test('a disabled channel and an off capability gate both refuse to connect', async (t) => {
  const h = harness(t, { authorize: () => ({ effective: false }) });
  credential(h);
  await assert.rejects(() => h.service.connect(h.id), /capability gate is off/);
  const h2 = harness(t);
  credential(h2);
  h2.service.configure({ id: h2.id, platform: h2.platform, chatId: h2.chatId, credentialAlias: 'channel:' + h2.id, enabled: false });
  h2.service.adapters[h2.id] = new LoopbackAdapter({ platform: h2.platform });
  await assert.rejects(() => h2.service.connect(h2.id), /disabled/);
});