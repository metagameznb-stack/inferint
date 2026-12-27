'use strict';
// Item 9 step 3: automatic capture is opt-in by construction — the tool does
// not exist while the gate is off (off is the default and the safe state),
// and every proposal rides the SAME entries authority as an explicit remember
// (source conversation recorded, exclusion honesty enforced downstream by the
// service, reviewable/correctable/forgettable in the Personal entries modal).
const test = require('node:test'),
  assert = require('node:assert/strict');
const { createCaptureSurface, DESC } = require('../src/memory/capture.cjs');

function fixture({
  autoCapture = false,
  effective = true,
  spaceIds = ['space-1'],
  chats = [{ id: 'chat-1' }],
} = {}) {
  const calls = [];
  const store = { state: { memoryAutoCapture: autoCapture, chats }, save() {} };
  const controls = {
    feature: () =>
      effective ? { effective: true, provider: 'memory.local' } : { effective: false },
    client: {
      call: async (method, payload) => {
        calls.push({ method, payload });
        if (method === 'memorySelected') return { spaceIds };
        return { spaceId: 'space-1', entryId: 'entry-1', revision: 1, status: 'active' };
      },
    },
  };
  return { surface: createCaptureSurface({ controls, store }), calls, store };
}

test('the capture tool does not exist while the opt-in is off (default)', async () => {
  const { surface } = fixture();
  assert.deepEqual(surface.tools(), []);
  assert.equal(surface.has('memory_remember'), false, 'availability-aware identity');
  await assert.rejects(
    () => surface.call('memory_remember', { type: 'fact', content: 'x' }, { context: { chatId: 'chat-1' } }),
    /not enabled/,
  );
});

test('the memory feature gate also holds the tool back when memory is off', () => {
  const { surface } = fixture({ autoCapture: true, effective: false });
  assert.deepEqual(surface.tools(), []);
});

test('with the opt-in on and memory effective, the tool is offered with a strict schema', () => {
  const { surface } = fixture({ autoCapture: true });
  const tools = surface.tools();
  assert.equal(tools.length, 1);
  assert.equal(tools[0].function.name, 'memory_remember');
  assert.deepEqual(tools[0].function.parameters.required, ['type', 'content']);
  assert.deepEqual(tools[0].function.parameters.properties.type.enum, [
    'preference',
    'fact',
    'procedure',
  ]);
  assert.equal(DESC.function.parameters.additionalProperties, false);
});

test('a proposal rides the entries authority with its source conversation recorded', async () => {
  const { surface, calls } = fixture({ autoCapture: true });
  const saved = await surface.call(
    'memory_remember',
    { type: 'preference', content: ' I like terse answers ' },
    { context: { chatId: 'chat-1' } },
  );
  assert.equal(saved.entryId, 'entry-1');
  const remember = calls.find((c) => c.method === 'memoryRemember');
  assert.ok(remember, 'the entries authority RPC ran');
  assert.equal(remember.payload.spaceId, 'space-1');
  assert.equal(remember.payload.type, 'preference');
  assert.equal(remember.payload.content, 'I like terse answers', 'content is trimmed');
  assert.equal(remember.payload.sourceChatId, 'chat-1');
  assert.deepEqual(remember.payload.sourceMessageIds, []);
});

test('ghost conversations, missing space selections and invalid entries are refused', async () => {
  const { surface } = fixture({ autoCapture: true });
  await assert.rejects(
    () => surface.call('memory_remember', { type: 'fact', content: 'x' }, { context: { chatId: 'ghost' } }),
    /existing private conversation/,
  );
  const noSpace = fixture({ autoCapture: true, spaceIds: [] });
  await assert.rejects(
    () => noSpace.surface.call('memory_remember', { type: 'fact', content: 'x' }, { context: { chatId: 'chat-1' } }),
    /Select a Memory Space/,
  );
  await assert.rejects(
    () => surface.call('memory_remember', { type: 'secret', content: 'x' }, { context: { chatId: 'chat-1' } }),
    /Invalid memory entry type/,
  );
  await assert.rejects(
    () => surface.call('memory_remember', { type: 'fact', content: '' }, { context: { chatId: 'chat-1' } }),
    /Invalid memory entry content/,
  );
});

test('the opt-in gate is a contract row and a preload allowlist entry', () => {
  const C = require('../src/contracts/actions.cjs');
  assert.ok(C.desktopNames.includes('memory-auto-capture'));
  assert.equal(C.describe('memory-auto-capture').group, 'memory');
  const fs = require('node:fs');
  const src = fs.readFileSync(require.resolve('../src/preload.cjs'), 'utf8');
  assert.ok(src.includes("'memory-auto-capture'"));
});

test('the auto-capture handler reads on an empty payload and writes only booleans', () => {
  // Regression: the renderer's boot read sends {} (memory-panel.js); the
  // handler must treat that as a read, not reject it as an invalid flag.
  const { registerMemory } = require('../src/memory/desktop.cjs');
  const handlers = new Map();
  let saved = 0;
  const store = { state: { memoryAutoCapture: false }, save() { saved++; } };
  registerMemory({ handle: (name, fn) => handlers.set(name, fn), store, controls: { client: { call: async () => ({}) }, refresh: async () => {} }, emit: () => {} });
  const h = handlers.get('memory-auto-capture');
  assert.equal(typeof h, 'function');
  assert.deepEqual(h({}), { enabled: false }, 'empty payload reads the gate');
  assert.deepEqual(h(undefined), { enabled: false }, 'undefined reads the gate');
  assert.deepEqual(h(null), { enabled: false }, 'null reads the gate');
  assert.deepEqual(h({ enabled: true }), { enabled: true });
  assert.equal(store.state.memoryAutoCapture, true);
  assert.equal(saved, 1, 'the write persisted');
  assert.deepEqual(h({ enabled: false }), { enabled: false });
  assert.equal(store.state.memoryAutoCapture, false);
  assert.throws(() => h({ enabled: 'yes' }), /Invalid auto-capture flag/);
  assert.throws(() => h({ enabled: 1 }), /Invalid auto-capture flag/);
  assert.throws(() => h('on'), /Invalid auto-capture flag/);
});