'use strict';
// Item 6 user journey (master doc: "Message from a phone on cellular via a
// connected channel -> a real model's answer returns in the same thread").
// A channel message enters the bound conversation through the reviewed
// chat-send seam; the completed turn's answer returns through the same
// channel. Covers origin bookkeeping, honest per-channel delivery, and
// stale-origin cleanup. The chat-send seam is exercised here as the contract
// main.cjs wires it (submitPrompt fire-and-forget); real-model delivery is
// covered by the GUI-path proofs.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { ChannelService } = require('../src/channels/service.cjs');
const { LoopbackAdapter } = require('../src/channels/loopback.cjs');
const { SecretVault } = require('../src/storage/secret-vault.cjs');
const { createChannelJourney, lastAssistantAfter } = require('../src/channels/journey.cjs');

function mockStorage() {
  const store = new Map(); let n = 0;
  return {
    encryptString(value) { const handle = Buffer.from('opaque-handle-' + (++n)); store.set(handle.toString(), value); return handle; },
    decryptString(buf) { return store.get(Buffer.isBuffer(buf) ? buf.toString() : buf); },
  };
}

function harness(t, platform = 'telegram') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-journey-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const vault = new SecretVault({ storage: mockStorage(), file: path.join(root, 'vault.json') });
  const store = { root, state: { chats: [{ id: crypto.randomUUID(), messages: [] }] } };
  const chatId = store.state.chats[0].id;
  const sent = [];
  const journey = createChannelJourney({ send: async (id, text) => { sent.push({ chatId: id, text }); return { kind: 'chat', started: true }; } });
  const service = new ChannelService({ store, invoke: async (name, payload) => {
    if (name !== 'chat-input-add') throw Error('Unsupported channel invoke: ' + String(name));
    return journey.inbound(payload);
  }, vault, adapters: {} });
  const id = crypto.randomUUID();
  vault.put(SecretVault.alias('channel', id), 'tok-secret-value');
  service.configure({ id, platform, chatId, credentialAlias: SecretVault.alias('channel', id) });
  service.adapters[id] = new LoopbackAdapter({ platform });
  return { root, vault, store, service, journey, sent, id, chatId, platform };
}

test('journey: inbound enters the bound conversation through the chat-send seam', async (t) => {
  const h = harness(t);
  await h.service.connect(h.id);
  const result = await h.service.inbound(h.id, { text: 'hello from my phone' });
  assert.equal(result.accepted, true);
  assert.equal(h.sent.length, 1);
  assert.equal(h.sent[0].chatId, h.chatId);
  assert.equal(h.sent[0].text, 'hello from my phone');
  assert.equal(h.journey.origins.get(h.chatId).channelId, h.id, 'origin remembered for the outbound leg');
});

test("journey: the completed turn's answer returns through the same channel (same thread)", async (t) => {
  const h = harness(t);
  await h.service.connect(h.id);
  await h.service.inbound(h.id, { text: 'hello' });
  const chat = h.store.state.chats[0];
  chat.messages.push(
    { id: crypto.randomUUID(), role: 'user', content: 'hello', status: 'complete' },
    { id: crypto.randomUUID(), role: 'assistant', content: 'still writing', status: 'writing' },
    { id: crypto.randomUUID(), role: 'assistant', content: 'the real answer', status: 'complete' },
  );
  const receipt = await h.journey.respond(chat, null, h.service);
  assert.equal(receipt.delivered, true);
  const delivered = h.service.adapters[h.id].sent;
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].kind, 'text');
  assert.equal(delivered[0].payload.text, 'the real answer');
  assert.equal(delivered[0].chatId, h.chatId);
  assert.equal(h.journey.origins.size, 0, 'origin consumed exactly once');
});

test('journey: the answer reaches real-shaped adapters that read payload.text (object-form contract)', async (t) => {
  const h = harness(t);
  // Real platform adapters read payload.text and reject an empty message; a
  // bare-string payload would arrive as payload.text === undefined (P3 slice 3).
  const deliveredTexts = [];
  h.service.adapters[h.id] = {
    platform: h.platform,
    async start() {},
    async stop() {},
    async send({ payload }) {
      const text = String((payload && payload.text) || '');
      if (!text.trim()) throw Error('Empty message');
      deliveredTexts.push(text);
      return { delivered: true };
    },
  };
  await h.service.connect(h.id);
  await h.service.inbound(h.id, { text: 'hello' });
  const chat = h.store.state.chats[0];
  chat.messages.push({ id: crypto.randomUUID(), role: 'assistant', content: 'the real answer', status: 'complete' });
  const receipt = await h.journey.respond(chat, null, h.service);
  assert.equal(receipt.delivered, true);
  assert.equal(receipt.receipts[0].delivered, true);
  assert.deepEqual(deliveredTexts, ['the real answer'], 'the adapter actually received the answer text');
});

test('journey: a conversation bound to two channels returns the answer only to the channel the question came from (no cross-channel leak)', async (t) => {
  const h = harness(t);
  const id2 = crypto.randomUUID();
  h.vault.put(SecretVault.alias('channel', id2), 'tok-two');
  h.service.configure({ id: id2, platform: h.platform, chatId: h.chatId, credentialAlias: SecretVault.alias('channel', id2) });
  h.service.adapters[id2] = new LoopbackAdapter({ platform: h.platform });
  await h.service.connect(h.id);
  await h.service.connect(id2); // both doors live on the same conversation
  await h.service.inbound(h.id, { text: 'hello from channel one' });
  const chat = h.store.state.chats[0];
  chat.messages.push({ id: crypto.randomUUID(), role: 'assistant', content: 'the real answer', status: 'complete' });
  const receipt = await h.journey.respond(chat, null, h.service);
  assert.equal(receipt.delivered, true);
  assert.equal(receipt.receipts.length, 1, 'scoped to the origin channel only');
  assert.equal(receipt.receipts[0].id, h.id);
  assert.equal(receipt.receipts[0].delivered, true);
  assert.equal(h.service.adapters[h.id].sent.length, 1, 'origin channel got the answer');
  assert.equal(h.service.adapters[h.id].sent[0].payload.text, 'the real answer');
  assert.equal(h.service.adapters[id2].sent.length, 0, 'the other bound channel received nothing');
});

test('journey: a disconnected channel is reported honestly, never fatal', async (t) => {
  const h = harness(t);
  await h.service.connect(h.id);
  await h.service.inbound(h.id, { text: 'hello' });
  await h.service.disconnect(h.id);
  const chat = h.store.state.chats[0];
  chat.messages.push({ id: crypto.randomUUID(), role: 'assistant', content: 'answer', status: 'complete' });
  const receipt = await h.journey.respond(chat, null, h.service);
  assert.equal(receipt.delivered, true, 'the respond leg completes; the channel outcome is data');
  assert.equal(receipt.receipts[0].delivered, false);
  assert.match(receipt.receipts[0].reason, /not connected/);
});

test('journey: invalid inbound is refused and leaves no stale origin', async (t) => {
  const h = harness(t);
  await assert.rejects(() => h.journey.inbound({ chatId: 'nope', text: 'hi', channel: { id: crypto.randomUUID(), platform: 'telegram' } }), /Invalid channel conversation/);
  await assert.rejects(() => h.journey.inbound({ chatId: h.chatId, text: '   ', channel: { id: crypto.randomUUID(), platform: 'telegram' } }), /Invalid channel message/);
  await assert.rejects(() => h.journey.inbound({ chatId: h.chatId, text: 'hi', channel: { id: 'nope', platform: 'telegram' } }), /Invalid channel origin/);
  assert.equal(h.journey.origins.size, 0);
  assert.equal(h.sent.length, 0);
});

test('journey: a turn that never starts or fails leaves no stale origin', async () => {
  let mode = 'not-started';
  const journey = createChannelJourney({ send: async () => mode === 'fail' ? Promise.reject(Error('Conversation is busy')) : { kind: 'startup-setup', started: false } });
  await journey.inbound({ chatId: crypto.randomUUID(), text: 'hi', channel: { id: crypto.randomUUID(), platform: 'telegram' } });
  assert.equal(journey.origins.size, 0, 'a never-started turn leaves no origin');
  mode = 'fail';
  await assert.rejects(() => journey.inbound({ chatId: crypto.randomUUID(), text: 'hi', channel: { id: crypto.randomUUID(), platform: 'telegram' } }), /busy/);
  assert.equal(journey.origins.size, 0, 'a failed send clears the origin');
});

test('journey: the answer picker takes the last completed assistant after the boundary', () => {
  const a = { id: 'a', role: 'assistant', content: 'old answer', status: 'complete' };
  const b = { id: 'b', role: 'assistant', content: 'new answer', status: 'complete' };
  const msgs = [a, { id: 'c', role: 'assistant', content: 'partial', status: 'writing' }, b];
  assert.equal(lastAssistantAfter(msgs, a.id), 'new answer');
  assert.equal(lastAssistantAfter([b], null), 'new answer');
  assert.equal(lastAssistantAfter([{ id: 'x', role: 'user', content: 'q', status: 'complete' }], null), null);
  assert.equal(lastAssistantAfter(msgs, b.id), null, 'the boundary stops the scan');
});

test('journey: respondToChat reports every bound channel honestly', async (t) => {
  const h = harness(t);
  const id2 = crypto.randomUUID();
  h.vault.put(SecretVault.alias('channel', id2), 'tok-two');
  h.service.configure({ id: id2, platform: h.platform, chatId: h.chatId, credentialAlias: SecretVault.alias('channel', id2) });
  h.service.adapters[id2] = new LoopbackAdapter({ platform: h.platform });
  await h.service.connect(h.id);
  const results = await h.service.respondToChat(h.chatId, 'the answer');
  assert.equal(results.length, 2);
  const one = results.find((r) => r.id === h.id), two = results.find((r) => r.id === id2);
  assert.equal(one.delivered, true);
  assert.equal(two.delivered, false);
  assert.match(two.reason, /not connected/);
});