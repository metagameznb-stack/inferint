'use strict';
// UA-T01: canonical durable task identity on the existing protected runtime
// store. No second task store: ExecutionRepository gains a task projection
// with stable ids, unique origin keys, optimistic revisions and sealed bodies.
// These tests pin admission uniqueness, stale-revision conflicts, terminal
// cancellation, restart survival and orphaned-origin survival.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const KEY = '7'.repeat(64);
const uuid = () => crypto.randomUUID();
function root(t) { const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-task-')); t.after(() => { try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} }); return directory; }
function taskRecord(id, over = {}) {
  return {
    schema: 'harbor.task/1', id,
    objective: 'Ship the canonical projection fixture',
    criteria: [{id: 'R001', label: 'projection survives', verified: false, evidence: null}],
    plan: [{id: 'P001', label: 'admit once'}],
    constraints: [],
    limits: {maxRounds: 120, maxActions: 300, maxRecoveries: 3, repeatLimit: 3, noProgressLimit: 8},
    usage: {rounds: 0, actions: 0, recoveries: 0},
    progress: {generation: 0, noProgress: 0, repeat: 0, failureRepeat: 0, lastFailure: null, seen: [], trail: [], evidence: []},
    events: [],
    status: 'planned',
    created: '2026-12-20T00:00:00.000Z', updated: '2026-12-20T00:00:00.000Z',
    ...over,
  };
}

test('admission is atomic and a unique origin key admits exactly one task', t => {
  const directory = root(t);
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  const chatId = uuid(), taskId = uuid();
  const admitted = store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:' + chatId + ':' + taskId, chatId, task: taskRecord(taskId)});
  assert.equal(admitted.task_id, taskId);
  assert.equal(admitted.revision, 1);
  assert.equal(admitted.status, 'planned');
  assert.equal(admitted.orphaned, 0);
  // Duplicate admission for the same origin is a conflict, not an overwrite.
  const other = uuid();
  assert.throws(() => store.executions.admitTask({taskId: other, originKind: 'chat', originKey: 'chat:' + chatId + ':' + taskId, chatId, task: taskRecord(other)}), /already admitted/);
  // The rejected admission left no trace.
  assert.throws(() => store.executions.readTask(other), /not found/);
  assert.equal(store.executions.listTasks({}).length, 1);
  store.close();
});

test('stale revisions are rejected and never overwrite committed state', t => {
  const directory = root(t);
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  const taskId = uuid();
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:stale:' + taskId, task: taskRecord(taskId)});
  const moved = store.executions.transitionTask(taskId, {expectedRevision: 1, status: 'active', waitReason: null});
  assert.equal(moved.revision, 2);
  assert.equal(moved.status, 'active');
  // A stale writer carrying revision 1 conflicts instead of clobbering.
  assert.throws(() => store.executions.transitionTask(taskId, {expectedRevision: 1, status: 'blocked'}), /revision conflict/);
  const current = store.executions.readTask(taskId);
  assert.equal(current.row.revision, 2);
  assert.equal(current.row.status, 'active');
  store.close();
});

test('concurrent cancellation settles once and terminal tasks cannot resume', t => {
  const directory = root(t);
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  const taskId = uuid();
  store.executions.admitTask({taskId, originKind: 'automation', originKey: 'automation:job-1:slot-9', task: taskRecord(taskId)});
  store.executions.transitionTask(taskId, {expectedRevision: 1, status: 'active'});
  // Two cancellations race on the same expected revision: exactly one wins.
  const outcomes = [0, 0];
  try { store.executions.cancelTask(taskId, {expectedRevision: 2, reason: 'User revoked the run'}); outcomes[0]++; }
  catch (e) { assert.match(e.message, /revision conflict|terminal/); }
  try { store.executions.cancelTask(taskId, {expectedRevision: 2, reason: 'Duplicate cancellation'}); outcomes[1]++; }
  catch (e) { assert.match(e.message, /revision conflict|terminal/); }
  assert.equal(outcomes[0] + outcomes[1], 1, 'exactly one cancellation settles');
  const row = store.executions.taskRow(taskId);
  assert.equal(row.status, 'cancelled');
  assert.equal(row.wait_reason, 'User revoked the run');
  // Terminal tasks cannot resume accidentally.
  assert.throws(() => store.executions.transitionTask(taskId, {expectedRevision: row.revision, status: 'active'}), /terminal/i);
  store.close();
});

test('tasks survive restart with identity, provenance and sealed bodies', t => {
  const directory = root(t);
  const chatId = uuid(), projectId = uuid(), taskId = uuid();
  let store = new RuntimeStore({root: directory, assetKey: KEY});
  store.executions.admitTask({taskId, originKind: 'project', originKey: 'project:' + projectId + ':' + taskId, chatId, projectId, task: taskRecord(taskId, {objective: 'Survive the restart'})});
  store.close();
  store = new RuntimeStore({root: directory, assetKey: KEY});
  const {row, value} = store.executions.readTask(taskId);
  assert.equal(row.task_id, taskId);
  assert.equal(row.origin_kind, 'project');
  assert.equal(row.origin_key, 'project:' + projectId + ':' + taskId);
  assert.equal(row.chat_id, chatId);
  assert.equal(row.project_id, projectId);
  assert.equal(value.task.id, taskId);
  assert.equal(value.task.objective, 'Survive the restart');
  const listed = store.executions.listTasks({});
  assert.equal(listed.length, 1);
  assert.equal(listed[0].task_id, taskId);
  assert.equal(listed[0].status, 'planned');
  store.close();
});

test('conversation detachment preserves active work as orphaned, never deleted', t => {
  const directory = root(t);
  const chatId = uuid(), taskId = uuid();
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:' + chatId + ':' + taskId, chatId, task: taskRecord(taskId)});
  const detached = store.executions.detachConversation(chatId);
  assert.equal(detached.detached, 1);
  const row = store.executions.taskRow(taskId);
  assert.ok(row, 'orphaned task row survives');
  assert.equal(row.orphaned, 1);
  assert.equal(row.chat_id, chatId, 'origin provenance is kept');
  const {value} = store.executions.readTask(taskId);
  assert.equal(value.task.id, taskId);
  // Detaching twice is idempotent, not a double-count.
  assert.equal(store.executions.detachConversation(chatId).detached, 0);
  store.close();
});

test('the projection is additive: older profiles open with task data intact', t => {
  const directory = root(t);
  const taskId = uuid();
  let store = new RuntimeStore({root: directory, assetKey: KEY});
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:additive:' + taskId, task: taskRecord(taskId)});
  store.db.prepare("INSERT OR REPLACE INTO meta VALUES ('installation','t01-additive')").run();
  store.close();
  // Reopen the same profile: additive table creation must not disturb data.
  store = new RuntimeStore({root: directory, assetKey: KEY});
  assert.equal(store.db.prepare('PRAGMA quick_check').get().quick_check, 'ok');
  assert.equal(store.db.prepare("SELECT value FROM meta WHERE key='installation'").get().value, 't01-additive');
  assert.equal(store.executions.readTask(taskId).value.task.id, taskId);
  store.close();
});

test('invalid admission inputs are refused before any write', t => {
  const directory = root(t);
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  const taskId = uuid();
  assert.throws(() => store.executions.admitTask({taskId, originKind: 'unknown', originKey: 'x', task: taskRecord(taskId)}), /Invalid task origin/);
  assert.throws(() => store.executions.admitTask({taskId: uuid(), originKind: 'chat', originKey: '', task: taskRecord(taskId)}), /origin key/);
  assert.throws(() => store.executions.admitTask({taskId, originKind: 'chat', originKey: 'k', task: taskRecord(uuid())}), /identity mismatch/);
  assert.throws(() => store.executions.admitTask({taskId, originKind: 'chat', originKey: 'k', chatId: 'not-a-uuid', task: taskRecord(taskId)}), /conversation link/);
  assert.equal(store.executions.listTasks({}).length, 0);
  store.close();
});