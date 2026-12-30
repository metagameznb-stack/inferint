'use strict';
// Regression test for the execution-bridge stop-delivery fix (2026-12-29
// review, medium finding 7): an executionStop the runtime never answers must
// not be swallowed by a bare .catch(() => {}). The bridge retries once, then
// records the failure on the run entry (so the run outcome carries the reason)
// and alerts the UI that the run may outlive cancellation.
const test = require('node:test'), assert = require('node:assert/strict'), {EventEmitter} = require('node:events');
const {ExecutionBridge} = require('../src/runtime/execution-bridge.cjs');

const waitUntil = async (fn) => {
  for (let i = 0; i < 400 && !fn(); i++) await new Promise((r) => setTimeout(r, 5));
};

test('an undelivered executionStop is retried once, recorded and surfaced', async (t) => {
  const chatId = 'chat-1';
  const chat = {id: chatId, connectionId: 'c1', model: 'm1', messages: []};
  const store = {state: {chats: [chat], yolo: false, taskWorkspaces: {}}, save() {}};
  const child = new EventEmitter();
  let stopCalls = 0;
  const attention = [];
  const client = {
    child,
    executionListeners: new Set(),
    async importAsset() { return {id: 'asset-1'}; },
    async call(name) {
      if (name === 'executionList') return [];
      if (name === 'executionStart') return {epoch: 7, queued: false};
      if (name === 'executionStop') { stopCalls++; throw Error('ipc down'); }
      throw Error('unexpected client call: ' + name);
    },
    async executionView() { throw Error('view unavailable'); },
  };
  const bridge = new ExecutionBridge({
    controls: {client, snapshot: {processId: 42}},
    store,
    host: async () => { throw Error('host unused'); },
    onAttention: (id) => attention.push(id),
  });
  t.after(() => { bridge.entries.clear(); });
  const controller = new AbortController();
  const run = bridge
    .run(chatId, {signal: controller.signal, chatRequest: {mode: 'chat', text: 'hi', trackTask: false, action: 'send'}})
    .catch((e) => e);
  await waitUntil(() => bridge.entries.get(chatId)?.epoch === 7);
  assert.equal(bridge.entries.get(chatId)?.epoch, 7, 'run admitted');
  controller.abort();
  await waitUntil(() => stopCalls >= 2);
  assert.equal(stopCalls, 2, 'stop delivered once, retried once — never swallowed');
  const entry = bridge.entries.get(chatId);
  assert.match(entry.failure, /Stop request could not be delivered/, 'failure recorded on the run entry');
  assert.ok(attention.includes(chatId), 'UI alerted that the run may outlive cancellation');
  // Settle the run so the test ends cleanly; the recorded failure rides the outcome.
  entry.stopped({failure: 'test settled'});
  const outcome = await run;
  assert.ok(outcome instanceof Error, 'run rejects once settled');
});