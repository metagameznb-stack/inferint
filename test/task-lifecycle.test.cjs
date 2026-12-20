'use strict';
// UA-T02 stage 2a: explicit lifecycle state machine + typed wait reasons on
// the canonical task projection. Pins the legal transition table, authorized
// wakes (duplicate/unauthorized wakes refused), typed wait reason enforcement,
// the two additive states (paused, verifying) and terminal immutability.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const lifecycle = require('../src/tasks/lifecycle.cjs');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const KEY = '7'.repeat(64);
const uuid = () => crypto.randomUUID();
function root(t) { const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-lifecycle-')); t.after(() => { try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} }); return directory; }
function taskRecord(id, over = {}) {
  return {
    schema: 'harbor.task/1', id,
    objective: 'Lifecycle fixture',
    criteria: [{id: 'R001', label: 'states are explicit', verified: false, evidence: null}],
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

test('the transition table admits exactly the legal moves', () => {
  for (const [from, targets] of Object.entries(lifecycle.TRANSITIONS))
    for (const to of targets)
      assert.doesNotThrow(() => lifecycle.assertTransition(from, to, {wake: {authorized: true, reason: 'approved'}}));
  // Spot-check refusals across the table.
  assert.throws(() => lifecycle.assertTransition('planned', 'complete'), /Illegal lifecycle transition/);
  assert.throws(() => lifecycle.assertTransition('planned', 'blocked'), /Illegal/);
  assert.throws(() => lifecycle.assertTransition('active', 'planned'), /Illegal/);
  assert.throws(() => lifecycle.assertTransition('blocked', 'active'), /Illegal/);
  assert.throws(() => lifecycle.assertTransition('complete', 'active'), /Illegal/);
  assert.throws(() => lifecycle.assertTransition('cancelled', 'planned'), /Illegal/);
  assert.throws(() => lifecycle.assertTransition('planned', 'exploded'), /Unknown lifecycle state/);
});

test('wakes out of waiting/paused require authorization and a reason', () => {
  assert.throws(() => lifecycle.assertTransition('blocked', 'planned'), /authorized wake/);
  assert.throws(() => lifecycle.assertTransition('blocked', 'planned', {wake: {authorized: false, reason: 'x'}}), /authorized wake/);
  assert.throws(() => lifecycle.assertTransition('blocked', 'planned', {wake: {authorized: true, reason: '  '}}), /authorized wake/);
  assert.doesNotThrow(() => lifecycle.assertTransition('blocked', 'planned', {wake: {authorized: true, reason: 'approval granted'}}));
  assert.throws(() => lifecycle.assertTransition('paused', 'planned'), /authorized wake/);
  assert.doesNotThrow(() => lifecycle.assertTransition('paused', 'planned', {wake: {authorized: true, reason: 'user resumed'}}));
  // Normal (non-wake) transitions never need the marker.
  assert.doesNotThrow(() => lifecycle.assertTransition('active', 'interrupted'));
});

test('wait reasons are a closed typed vocabulary', () => {
  for (const reason of lifecycle.WAIT_REASONS)
    assert.doesNotThrow(() => lifecycle.assertWaitReason(reason));
  assert.equal(lifecycle.WAIT_REASONS.length, 6);
  assert.throws(() => lifecycle.assertWaitReason('soon'), /Typed wait reason/);
  assert.throws(() => lifecycle.assertWaitReason(null), /Typed wait reason/);
  assert.throws(() => lifecycle.assertWaitReason(undefined), /Typed wait reason/);
  assert.ok(lifecycle.isTerminal('complete') && lifecycle.isTerminal('cancelled'));
  assert.ok(!lifecycle.isTerminal('blocked'));
});

test('the projection enforces the lifecycle end to end with typed waits', t => {
  const directory = root(t);
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  const taskId = uuid();
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:lc:' + taskId, task: taskRecord(taskId)});
  let rev = 1;
  const move = (input) => {
    const meta = store.executions.transitionTask(taskId, {expectedRevision: rev, ...input});
    rev = meta.revision;
    return meta;
  };
  // planned -> active
  assert.equal(move({status: 'active'}).status, 'active');
  // active -> blocked requires a typed wait reason
  assert.throws(() => move({status: 'blocked', waitReason: 'because'}), /Typed wait reason/);
  const blocked = move({status: 'blocked', waitReason: 'user_approval', stepCursor: 'P001'});
  assert.equal(blocked.wait_reason, 'user_approval');
  assert.equal(blocked.step_cursor, 'P001');
  // A wake without authorization is refused and changes nothing.
  assert.throws(() => move({status: 'planned'}), /authorized wake/);
  assert.equal(store.executions.taskRow(taskId).revision, rev);
  // Authorized wake returns the task to the queue.
  assert.equal(move({status: 'planned', wake: {authorized: true, reason: 'approval granted'}}).status, 'planned');
  // planned -> active -> verifying -> complete (new additive state in use)
  move({status: 'active'});
  assert.equal(move({status: 'verifying'}).status, 'verifying');
  assert.equal(move({status: 'complete'}).status, 'complete');
  // Terminal is final.
  assert.throws(() => move({status: 'active'}), /terminal/i);
  store.close();
});

test('paused is a legal additive state with authorized-wake-only exit', t => {
  const directory = root(t);
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  const taskId = uuid();
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:pause:' + taskId, task: taskRecord(taskId)});
  let rev = 1;
  const move = input => { const m = store.executions.transitionTask(taskId, {expectedRevision: rev, ...input}); rev = m.revision; return m; };
  move({status: 'active'});
  assert.equal(move({status: 'paused'}).status, 'paused');
  assert.throws(() => move({status: 'planned'}), /authorized wake/);
  assert.equal(move({status: 'planned', wake: {authorized: true, reason: 'user resumed'}}).status, 'planned');
  store.close();
});

test('interrupted routes only to recovery or review, never straight to active', t => {
  const directory = root(t);
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  const taskId = uuid();
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:intr:' + taskId, task: taskRecord(taskId)});
  let rev = 1;
  const move = input => { const m = store.executions.transitionTask(taskId, {expectedRevision: rev, ...input}); rev = m.revision; return m; };
  move({status: 'active'});
  move({status: 'interrupted'});
  assert.throws(() => move({status: 'active'}), /Illegal lifecycle transition/);
  assert.equal(move({status: 'recovering'}).status, 'recovering');
  // recovering -> blocked again demands a fresh typed reason
  assert.throws(() => move({status: 'blocked'}), /Typed wait reason/);
  assert.equal(move({status: 'blocked', waitReason: 'uncertain_effect'}).status, 'blocked');
  store.close();
});