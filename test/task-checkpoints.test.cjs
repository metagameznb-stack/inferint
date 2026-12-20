'use strict';
// UA-T02 stage 2b: lifecycle checkpoints + kill/restart durability matrix.
// Every lifecycle state must survive a hard close/reopen with its identity,
// revision, typed wait reason and step cursor intact; checkpoints commit at
// an exact revision and stale-revision checkpoints conflict instead of
// overwriting; cancellation and pause stay durable across restarts.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const KEY = '7'.repeat(64);
const uuid = () => crypto.randomUUID();
function root(t) { const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-checkpoint-')); t.after(() => { try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} }); return directory; }
function taskRecord(id, over = {}) {
  return {
    schema: 'harbor.task/1', id,
    objective: 'Durability fixture',
    criteria: [{id: 'R001', label: 'state survives restart', verified: false, evidence: null}],
    plan: [{id: 'P001', label: 'admit'}],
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
// Walk a fresh task along a legal path to the requested state, returning the
// revision at that state.
function reach(store, taskId, target) {
  const paths = {
    planned: [],
    active: ['active'],
    blocked: ['active', {status: 'blocked', waitReason: 'timer'}],
    paused: ['active', 'paused'],
    interrupted: ['active', 'interrupted'],
    recovering: ['active', 'interrupted', 'recovering'],
    needs_review: ['active', 'needs_review'],
    verifying: ['active', 'verifying'],
    complete: ['active', 'verifying', 'complete'],
    cancelled: ['active', 'cancelled'],
  };
  let rev = 1;
  for (const step of paths[target]) {
    const input = typeof step === 'string' ? {status: step} : step;
    if (target === 'cancelled' && typeof step === 'string' && step === 'cancelled')
      input.waitReason = 'durable cancellation';
    const meta = store.executions.transitionTask(taskId, {expectedRevision: rev, ...input});
    rev = meta.revision;
  }
  return rev;
}

test('every lifecycle state survives a hard close/reopen', t => {
  const directory = root(t);
  const states = ['planned', 'active', 'blocked', 'paused', 'interrupted', 'recovering', 'needs_review', 'verifying', 'complete', 'cancelled'];
  for (const state of states) {
    const taskId = uuid();
    let store = new RuntimeStore({root: directory, assetKey: KEY});
    store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:dur:' + taskId, task: taskRecord(taskId)});
    const rev = reach(store, taskId, state);
    store.close(); // hard kill: no graceful shutdown hook ran
    store = new RuntimeStore({root: directory, assetKey: KEY});
    const row = store.executions.taskRow(taskId);
    assert.equal(row.status, state, state + ' survived restart');
    assert.equal(row.revision, rev, state + ' revision survived');
    if (state === 'blocked') assert.equal(row.wait_reason, 'timer');
    if (state === 'cancelled') assert.equal(row.wait_reason, 'durable cancellation');
    store.close();
  }
});

test('terminal and paused states stay enforceable after restart', t => {
  const directory = root(t);
  const taskId = uuid();
  let store = new RuntimeStore({root: directory, assetKey: KEY});
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:dur2:' + taskId, task: taskRecord(taskId)});
  reach(store, taskId, 'cancelled');
  store.close();
  store = new RuntimeStore({root: directory, assetKey: KEY});
  const row = store.executions.taskRow(taskId);
  assert.throws(() => store.executions.transitionTask(taskId, {expectedRevision: row.revision, status: 'active'}), /terminal/i);
  store.close();

  const pausedId = uuid();
  store = new RuntimeStore({root: directory, assetKey: KEY});
  store.executions.admitTask({taskId: pausedId, originKind: 'chat', originKey: 'chat:dur3:' + pausedId, task: taskRecord(pausedId)});
  const rev = reach(store, pausedId, 'paused');
  store.close();
  store = new RuntimeStore({root: directory, assetKey: KEY});
  assert.throws(() => store.executions.transitionTask(pausedId, {expectedRevision: rev, status: 'planned'}), /authorized wake/);
  const woken = store.executions.transitionTask(pausedId, {expectedRevision: rev, status: 'planned', wake: {authorized: true, reason: 'user resumed'}});
  assert.equal(woken.status, 'planned');
  store.close();
});

test('checkpoints commit at the exact revision and survive restart', t => {
  const directory = root(t);
  const taskId = uuid();
  const hash = crypto.createHash('sha256').update('artifact').digest('hex');
  let store = new RuntimeStore({root: directory, assetKey: KEY});
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:cp:' + taskId, task: taskRecord(taskId)});
  const rev = reach(store, taskId, 'active');
  const checkpoint = store.executions.commitCheckpoint(taskId, {
    expectedRevision: rev,
    planRevision: 2,
    completedSteps: ['P001'],
    artifactHashes: [hash],
    pendingOperations: ['op-1'],
    contextReferences: ['ctx-1'],
    budgetRemaining: {rounds: 100, actions: 250},
    nextStep: 'P002',
  });
  assert.equal(checkpoint.task_revision, rev);
  assert.equal(checkpoint.plan_revision, 2);
  store.close();
  store = new RuntimeStore({root: directory, assetKey: KEY});
  const list = store.executions.checkpoints(taskId);
  assert.equal(list.length, 1);
  assert.equal(list[0].checkpoint_id, checkpoint.checkpoint_id);
  const read = store.executions.readCheckpoint(checkpoint.checkpoint_id);
  assert.equal(read.value.taskId, taskId);
  assert.deepEqual(read.value.completedSteps, ['P001']);
  assert.deepEqual(read.value.artifactHashes, [hash]);
  assert.deepEqual(read.value.budgetRemaining, {rounds: 100, actions: 250});
  assert.equal(read.value.nextStep, 'P002');
  store.close();
});

test('stale-revision and malformed checkpoints are refused before any write', t => {
  const directory = root(t);
  const taskId = uuid();
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:cp2:' + taskId, task: taskRecord(taskId)});
  const rev = reach(store, taskId, 'active');
  // Stale revision: conflicts instead of overwriting.
  assert.throws(() => store.executions.commitCheckpoint(taskId, {expectedRevision: rev - 1}), /revision conflict/);
  // Malformed artifact hash refused.
  assert.throws(() => store.executions.commitCheckpoint(taskId, {expectedRevision: rev, artifactHashes: ['nope']}), /artifact hash/);
  // Oversized list refused.
  assert.throws(() => store.executions.commitCheckpoint(taskId, {expectedRevision: rev, completedSteps: Array(1001).fill('s')}), /completed steps/);
  assert.equal(store.executions.checkpoints(taskId).length, 0);
  store.close();
});