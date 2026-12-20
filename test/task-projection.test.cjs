'use strict';
// UA-T01 stage 1b: the projection bridge between the desktop task service and
// the canonical runtime store. Pins: stable origin keys, idempotent migration
// replays for the exact same identity, hard conflicts for everything else,
// deferral (not failure) when the runtime is unavailable, and per-chat error
// isolation during startup migration.
const test = require('node:test'), assert = require('node:assert/strict');
const {admitChatTask, migrateChatTasks, originKey} = require('../src/tasks/projection.cjs');

const task = id => ({schema: 'harbor.task/1', id, status: 'planned'});
const chat = id => ({id, projectId: null});

function fakeClient({conflict = null, unavailable = false} = {}) {
  const calls = [];
  return {
    calls,
    async call(method, params) {
      calls.push({method, params});
      if (unavailable) throw Error('Capability runtime is unavailable; capability actions are disabled');
      if (conflict === 'same')
        throw Error('Task origin already admitted; reuse existing task ' + params.taskId);
      if (conflict === 'other')
        throw Error('Task origin already admitted; reuse existing task some-other-id');
      return {task_id: params.taskId, revision: 1};
    },
  };
}

test('origin keys are stable per kind, conversation and task', () => {
  assert.equal(originKey('chat', 'c1', 't1'), 'chat:c1:t1');
  assert.equal(originKey('automation', 'c1', 't1'), 'automation:c1:t1');
  assert.throws(() => originKey('unknown', 'c1', 't1'), /origin/);
  assert.throws(() => originKey('chat', '', 't1'), /conversation/);
  assert.throws(() => originKey('chat', 'c1', ''), /task identity/);
});

test('admission mirrors identity through the runtime RPC contract', async () => {
  const client = fakeClient();
  const outcome = await admitChatTask({client, chat: chat('c1'), task: task('t1')});
  assert.ok(outcome.admitted);
  assert.equal(client.calls.length, 1);
  const {method, params} = client.calls[0];
  assert.equal(method, 'taskAdmit');
  assert.equal(params.taskId, 't1');
  assert.equal(params.originKind, 'chat');
  assert.equal(params.originKey, 'chat:c1:t1');
  assert.equal(params.chatId, 'c1');
});

test('migration replay of the exact same identity is a success, not a conflict', async () => {
  const client = fakeClient({conflict: 'same'});
  const outcome = await admitChatTask({client, chat: chat('c1'), task: task('t1')});
  assert.equal(outcome.duplicate, true);
});

test('a different identity conflicting on the same origin is a hard error', async () => {
  const client = fakeClient({conflict: 'other'});
  await assert.rejects(
    () => admitChatTask({client, chat: chat('c1'), task: task('t1')}),
    /already admitted/,
  );
});

test('an unavailable runtime defers admission instead of failing work', async () => {
  const client = fakeClient({unavailable: true});
  const outcome = await admitChatTask({client, chat: chat('c1'), task: task('t1')});
  assert.equal(outcome.deferred, true);
  assert.equal(outcome.reason, 'runtime-unavailable');
  // No client at all is the same deferral.
  const none = await admitChatTask({client: null, chat: chat('c1'), task: task('t1')});
  assert.equal(none.deferred, true);
});

test('startup migration maps existing tasks, isolates failures and counts replays', async () => {
  const seen = [];
  const client = {
    async call(method, params) {
      if (params.chatId === 'c-bad') throw Error('disk full');
      if (params.chatId === 'c-dup')
        throw Error('Task origin already admitted; reuse existing task ' + params.taskId);
      return {task_id: params.taskId};
    },
  };
  const chats = [
    {id: 'c1', taskRecord: task('t1')},
    {id: 'c2'}, // no task record: skipped
    {id: 'c3', taskRecord: {schema: 'other/1', id: 't3'}}, // wrong schema: skipped
    {id: 'c-dup', taskRecord: task('t-dup')}, // replay: counted as duplicate
    {id: 'c-bad', taskRecord: task('t-bad')}, // failure: isolated + reported
  ];
  const result = await migrateChatTasks({
    client,
    chats,
    onDeferred: (reason, chatId) => seen.push({reason, chatId}),
  });
  assert.equal(result.migrated, 1);
  assert.equal(result.duplicate, 1);
  assert.equal(result.failed, 1);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].chatId, 'c-bad');
  assert.match(seen[0].reason, /disk full/);
});

test('migration without a runtime defers every task and stays non-fatal', async () => {
  const chats = [{id: 'c1', taskRecord: task('t1')}, {id: 'c2', taskRecord: task('t2')}];
  const result = await migrateChatTasks({client: null, chats});
  assert.equal(result.deferred, 2);
  assert.equal(result.migrated, 0);
  assert.equal(result.failed, 0);
});