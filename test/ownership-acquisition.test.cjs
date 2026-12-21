'use strict';
// UA-T06 stage 2: ownership-aware lifecycle transitions + unattended ownership
// acquisition. Pins that one fire claims its canonical task exactly once
// (duplicate ticks conflict while the first run is live), wakes out of waiting
// states only with lifecycle authorization, that transitions can be bound to
// the live run's epoch, and that the read model exempts legitimately claimed
// runs from the ownerless-active diagnostic.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const KEY = '7'.repeat(64);
const uuid = () => crypto.randomUUID();
function root(t) { const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-t06-acq-')); t.after(() => { try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} }); return directory; }
function taskRecord(id, over = {}) {
  return {
    schema: 'harbor.task/1', id,
    objective: 'Acquire unattended ownership exactly once',
    criteria: [{id: 'R001', label: 'one fire one claim', verified: false, evidence: null}],
    plan: [{id: 'P001', label: 'claim the run'}],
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
function store(t) {
  const directory = root(t);
  const instance = new RuntimeStore({root: directory, assetKey: KEY});
  t.after(() => { try { instance.close(); } catch {} });
  return instance;
}
function admit(instance, chatId = null) {
  const taskId = uuid();
  instance.executions.admitTask({taskId, originKind: 'automation', originKey: 'automation:job-1:' + taskId, chatId, task: taskRecord(taskId)});
  return taskId;
}
function acquireSession(instance, chatId) {
  const chat = {id: chatId, connectionId: 'conn-1', model: 'model-1', messages: []};
  const config = {mode: 'chat', text: 'hello', trackTask: false, action: 'send', connectionId: 'conn-1', model: 'model-1'};
  return instance.executions.acquire({chat, config, expectedRevision: 0});
}
const eventsOf = (instance, kind) => instance.db.prepare('SELECT detail FROM events WHERE kind=? ORDER BY seq').all(kind).map(r => JSON.parse(r.detail));

test('one fire claims its canonical task once; a duplicate tick is refused', t => {
  const instance = store(t);
  const taskId = admit(instance);
  const claimed = instance.executions.acquireRun(taskId, {expectedRevision: 1, actor: 'automation:job-1:slot-1'});
  assert.equal(claimed.status, 'active');
  assert.equal(claimed.revision, 2);
  const claims = eventsOf(instance, 'task.run_acquired');
  assert.equal(claims.length, 1);
  assert.equal(claims[0].taskId, taskId);
  assert.equal(claims[0].actor, 'automation:job-1:slot-1');
  assert.ok(eventsOf(instance, 'task.transitioned').some(e => e.taskId === taskId && e.from === 'planned' && e.to === 'active'));
  // A duplicate tick resolves to the same task and cannot start a second run.
  assert.throws(() => instance.executions.acquireRun(taskId, {expectedRevision: 2, actor: 'automation:job-1:slot-2'}), /not startable from active/);
  assert.equal(eventsOf(instance, 'task.run_acquired').length, 1, 'the refused tick left no claim');
  // Stale revision fails closed before anything else.
  assert.throws(() => instance.executions.acquireRun(taskId, {expectedRevision: 1, actor: 'automation:job-1:slot-3'}), /revision conflict/);
  // Malformed actors are refused.
  assert.throws(() => instance.executions.acquireRun(taskId, {expectedRevision: 2, actor: ''}), /Invalid run owner actor/);
});

test('a waiting fire wakes only with lifecycle authorization', t => {
  const instance = store(t);
  const taskId = admit(instance);
  instance.executions.transitionTask(taskId, {expectedRevision: 1, status: 'active'});
  instance.executions.transitionTask(taskId, {expectedRevision: 2, status: 'blocked', waitReason: 'timer'});
  // Unauthenticated and reason-less wakes are refused, never silently queued.
  assert.throws(() => instance.executions.acquireRun(taskId, {expectedRevision: 3, actor: 'automation:job-1:slot-2'}), /authorized wake/);
  assert.throws(() => instance.executions.acquireRun(taskId, {expectedRevision: 3, actor: 'automation:job-1:slot-2', wake: {authorized: true}}), /authorized wake/);
  assert.equal(instance.executions.taskRow(taskId).status, 'blocked', 'refused wakes left the state untouched');
  const woken = instance.executions.acquireRun(taskId, {expectedRevision: 3, actor: 'automation:job-1:slot-2', wake: {authorized: true, reason: 'scheduled slot due'}});
  assert.equal(woken.status, 'active');
  assert.equal(woken.revision, 5, 'wake to planned then start to active');
  assert.equal(eventsOf(instance, 'task.run_acquired').length, 1);
});

test('a live session owns the task: acquisition conflicts and names the epoch', t => {
  const instance = store(t);
  const chatId = uuid();
  const taskId = admit(instance, chatId);
  const meta = acquireSession(instance, chatId);
  assert.throws(() => instance.executions.acquireRun(taskId, {expectedRevision: 1, actor: 'automation:job-1:slot-1'}), new RegExp('live runtime owner'));
  try { instance.executions.acquireRun(taskId, {expectedRevision: 1, actor: 'automation:job-1:slot-1'}); }
  catch (e) { assert.ok(e.message.includes(meta.epoch), 'the owning epoch is named: ' + e.message); }
});

test('ownerEpoch binding pins transitions to the live run', t => {
  const instance = store(t);
  const chatId = uuid();
  const taskId = admit(instance, chatId);
  const meta = acquireSession(instance, chatId);
  // A stale-epoch writer conflicts instead of clobbering.
  assert.throws(() => instance.executions.transitionTask(taskId, {expectedRevision: 1, status: 'active', ownerEpoch: 'stale-epoch'}), /ownership changed/);
  // The owning epoch may transition.
  const active = instance.executions.transitionTask(taskId, {expectedRevision: 1, status: 'active', ownerEpoch: meta.epoch});
  assert.equal(active.status, 'active');
  const blocked = instance.executions.transitionTask(taskId, {expectedRevision: 2, status: 'blocked', waitReason: 'timer', ownerEpoch: meta.epoch});
  assert.equal(blocked.status, 'blocked');
  // Omitted binding keeps legacy semantics (restart reconciliation must stay able to settle).
  const woken = instance.executions.transitionTask(taskId, {expectedRevision: 3, status: 'planned', wake: {authorized: true, reason: 'owner reconciled'}});
  assert.equal(woken.status, 'planned');
});

test('terminal tasks cannot be acquired', t => {
  const instance = store(t);
  const taskId = admit(instance);
  instance.executions.transitionTask(taskId, {expectedRevision: 1, status: 'active'});
  instance.executions.transitionTask(taskId, {expectedRevision: 2, status: 'complete'});
  const row = instance.executions.taskRow(taskId);
  assert.throws(() => instance.executions.acquireRun(taskId, {expectedRevision: row.revision, actor: 'automation:job-1:late'}), /terminal/i);
});

test('the read model exempts claimed runs but still flags ownerless actives', t => {
  const instance = store(t);
  // Claimed but not yet started: legitimate, not an ownership gap.
  const claimed = admit(instance);
  instance.executions.acquireRun(claimed, {expectedRevision: 1, actor: 'automation:job-1:slot-1'});
  const claimedView = instance.ownership.taskOwnership(claimed);
  assert.equal(claimedView.runClaimed, true);
  assert.deepEqual(claimedView.issues, []);
  // Started by plain transition with no claim and no session: still flagged.
  const ownerless = admit(instance);
  instance.executions.transitionTask(ownerless, {expectedRevision: 1, status: 'active'});
  const ownerlessView = instance.ownership.taskOwnership(ownerless);
  assert.equal(ownerlessView.runClaimed, false);
  assert.ok(ownerlessView.issues.some(i => i.code === 'active-task-without-session'));
});