'use strict';
// Item 9 wiring: personal memory entries are reachable from the desktop
// surface. Pins: handler registration, routing to the reviewed runtime RPC
// names, the chat-existence guard, explicit contract rows, and agreement
// between the desktop IPC names and the runtime worker method map.
// Service-level entry semantics (supersession chains, durable deletion
// markers, exclusion honesty) are pinned by memory-entries.test.cjs.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), crypto = require('node:crypto');
const { registerMemory } = require('../src/memory/desktop.cjs');
const C = require('../src/contracts/actions.cjs');

const ENTRIES = ['memory-remember', 'memory-correct', 'memory-forget-entry', 'memory-entries', 'memory-chat-exclusion', 'memory-excluded-chats'];

function harness(t) {
  const handlers = new Map(), calls = [];
  const chatId = crypto.randomUUID();
  const store = { state: { chats: [{ id: chatId }] } };
  const client = { call: async (name, payload) => { calls.push({ name, payload }); return { routed: name }; } };
  const controls = { client, refresh: async () => {}, authorize: async () => {} };
  registerMemory({ handle: (name, fn) => handlers.set(name, fn), controls, store, dialog: {}, window: () => {}, emit: () => {}, qwen: null });
  return { handlers, calls, chatId };
}

test('the desktop surface registers the personal-entries handlers', t => {
  const h = harness(t);
  for (const name of ENTRIES) assert.ok(h.handlers.has(name), name + ' registered');
});

test('entries handlers route to the reviewed runtime RPC names', async t => {
  const h = harness(t), spaceId = crypto.randomUUID();
  await h.handlers.get('memory-remember')({ spaceId, type: 'preference', content: 'Prefers concise reports', sourceMessageIds: [] });
  await h.handlers.get('memory-correct')({ spaceId, entryId: crypto.randomUUID(), content: 'Corrected', sourceMessageIds: [], expectedRevision: 2 });
  await h.handlers.get('memory-forget-entry')({ spaceId, entryId: crypto.randomUUID(), expectedRevision: 3 });
  await h.handlers.get('memory-entries')({ spaceId });
  await h.handlers.get('memory-chat-exclusion')({ chatId: h.chatId, excluded: true });
  await h.handlers.get('memory-excluded-chats')({});
  assert.deepEqual(h.calls.map(c => c.name), ['memoryRemember', 'memoryCorrect', 'memoryForgetEntry', 'memoryEntries', 'memoryChatExclusion', 'memoryExcludedChats']);
  assert.deepEqual(h.calls[0].payload, { spaceId, type: 'preference', content: 'Prefers concise reports', sourceMessageIds: [] });
});

test('entries handlers refuse conversations that do not exist', async t => {
  const h = harness(t), spaceId = crypto.randomUUID(), ghost = crypto.randomUUID();
  await assert.rejects(async () => h.handlers.get('memory-remember')({ spaceId, type: 'fact', content: 'x', sourceMessageIds: [], sourceChatId: ghost }), /Conversation not found/);
  await assert.rejects(async () => h.handlers.get('memory-chat-exclusion')({ chatId: ghost, excluded: true }), /Conversation not found/);
  assert.equal(h.calls.length, 0, 'nothing routed for an unknown conversation');
});

test('each entries action carries an explicit reviewed contract', () => {
  const expected = { 'memory-remember': 'effect', 'memory-correct': 'effect', 'memory-forget-entry': 'effect', 'memory-entries': 'read', 'memory-chat-exclusion': 'effect', 'memory-excluded-chats': 'read' };
  for (const [name, classification] of Object.entries(expected)) {
    const d = C.describe(name);
    assert.equal(d.group, 'memory');
    assert.equal(d.classification, classification, name);
    assert.ok(C.desktopNames.includes(name), name + ' on the desktop surface');
  }
});

test('the runtime worker exposes matching RPC methods for every entries action', () => {
  const source = fs.readFileSync(require.resolve('../src/runtime/worker.cjs'), 'utf8');
  const pins = {
    memoryRemember: /memoryRemember:p=>store\.memory\.remember\(p\)/,
    memoryCorrect: /memoryCorrect:p=>store\.memory\.correct\(p\)/,
    memoryForgetEntry: /memoryForgetEntry:p=>store\.memory\.forgetEntry\(p\)/,
    memoryEntries: /memoryEntries:p=>store\.memory\.entries\(p\)/,
    memoryChatExclusion: /memoryChatExclusion:p=>store\.memory\.setChatExclusion\(p\)/,
    memoryExcludedChats: /memoryExcludedChats:\(\)=>\(\{chatIds:store\.memory\.excludedChats\(\)\}\)/,
  };
  for (const [name, pattern] of Object.entries(pins)) assert.ok(pattern.test(source), name + ' present in the worker method map');
});