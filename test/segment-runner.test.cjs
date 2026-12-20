'use strict';
// UA-T05 stage 5a: segment runner. Pins: budgeted segments end at a T02
// checkpoint (CAS at exact revision), durable progress comparison across the
// boundary, no-progress verdicts when a segment spends budget without
// advancing the snapshot, budget carry across segments, and stale-revision
// rejection.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const {SegmentRunner} = require('../src/tasks/segment-runner.cjs');
const KEY = '7'.repeat(64);
const uuid = () => crypto.randomUUID();
function root(t) { const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-segment-')); t.after(() => { try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} }); return directory; }
function taskRecord(id) {
  return {
    schema: 'harbor.task/1', id,
    objective: 'Ship a budgeted segment',
    criteria: [{id: 'R001', label: 'segments stay bounded', verified: false, evidence: null}],
    plan: [{id: 'P001', label: 'run one segment'}],
    constraints: [],
    limits: {maxRounds: 120, maxActions: 300, maxRecoveries: 3, repeatLimit: 3, noProgressLimit: 8},
    usage: {rounds: 0, actions: 0, recoveries: 0},
    progress: {generation: 0, noProgress: 0, repeat: 0, failureRepeat: 0, lastFailure: null, seen: [], trail: [], evidence: []},
    events: [],
    status: 'planned',
    created: '2026-12-20T00:00:00.000Z', updated: '2026-12-20T00:00:00.000Z',
  };
}
function fixture(t) {
  const directory = root(t);
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  t.after(() => store.close());
  const chatId = uuid(), taskId = uuid();
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:' + chatId + ':' + taskId, chatId, task: taskRecord(taskId)});
  return {store, taskId, runner: new SegmentRunner({repo: store.executions})};
}

test('a segment that advances the durable snapshot is a progress verdict with a committed checkpoint', async t => {
  const {store, taskId, runner} = fixture(t);
  const result = await runner.runSegment({
    taskId, expectedRevision: 1, budget: {steps: 5},
    progress: {completedSteps: ['step-a'], artifactHashes: [], nextStep: 'step-b'},
    body: async ({report, consume}) => { consume({steps: 2}); report({completedSteps: ['step-a', 'step-b'], nextStep: 'step-c'}); },
  });
  assert.equal(result.verdict, 'progress');
  assert.equal(result.budgetExhausted, false);
  assert.deepEqual(result.budgetRemaining, {steps: 3});
  const saved = store.executions.readCheckpoint(result.checkpointId);
  assert.deepEqual(saved.value.completedSteps, ['step-a', 'step-b']);
  assert.equal(saved.value.nextStep, 'step-c');
  assert.equal(saved.task_revision, 1);
});

test('a segment that spends budget without advancing is a stalled verdict', async t => {
  const {store, taskId, runner} = fixture(t);
  const result = await runner.runSegment({
    taskId, expectedRevision: 1, budget: {steps: 3},
    progress: {completedSteps: ['step-a'], nextStep: 'step-b'},
    body: async ({consume}) => { for (let i = 0; i < 5; i++) consume({steps: 1}); },
  });
  assert.equal(result.verdict, 'stalled');
  assert.equal(result.budgetExhausted, true);
  assert.deepEqual(result.budgetRemaining, {steps: 0});
  // The boundary checkpoint still exists so the host can block/escalate from it.
  assert.ok(store.executions.checkpoints(taskId).length >= 1);
});

test('a segment that reports no change is stalled even without exhaustion', async t => {
  const {taskId, runner} = fixture(t);
  const result = await runner.runSegment({
    taskId, expectedRevision: 1,
    progress: {completedSteps: ['step-a'], nextStep: 'step-b'},
    body: async ({report}) => { report({completedSteps: ['step-a'], nextStep: 'step-b'}); },
  });
  assert.equal(result.verdict, 'stalled');
  assert.equal(result.budgetExhausted, false);
});

test('budgets carry across segments and stale revisions are rejected', async t => {
  const {store, taskId, runner} = fixture(t);
  const first = await runner.runSegment({
    taskId, expectedRevision: 1, budget: {steps: 5},
    progress: {completedSteps: []},
    body: async ({report, consume}) => { consume({steps: 2}); report({completedSteps: ['step-a']}); },
  });
  assert.deepEqual(first.budgetRemaining, {steps: 3});
  // The next segment carries the spend; remaining budget reflects it.
  const second = await runner.runSegment({
    taskId, expectedRevision: 1, budget: {steps: 5}, used: {steps: 2},
    progress: {completedSteps: ['step-a']},
    body: async ({report, consume}) => { consume({steps: 1}); report({completedSteps: ['step-a', 'step-b']}); },
  });
  assert.deepEqual(second.budgetRemaining, {steps: 2});
  // A checkpoint at a stale revision is a conflict, never an overwrite.
  await assert.rejects(() => runner.runSegment({
    taskId, expectedRevision: 99,
    progress: {},
    body: async () => {},
  }), /revision conflict/i);
});

test('minute budgets end the segment at the deadline', async t => {
  const directory = root(t);
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  t.after(() => store.close());
  const chatId = uuid(), taskId = uuid();
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:' + chatId + ':' + taskId, chatId, task: taskRecord(taskId)});
  let clock = 0;
  const runner = new SegmentRunner({repo: store.executions, now: () => clock});
  const result = await runner.runSegment({
    taskId, expectedRevision: 1, budget: {minutes: 1},
    progress: {completedSteps: []},
    body: async ({report, consume}) => { clock = 61000; consume({steps: 1}); },
  });
  assert.equal(result.budgetExhausted, true);
  assert.equal(result.verdict, 'stalled');
});

test('invalid budgets and snapshots are refused', async t => {
  const {taskId, runner} = fixture(t);
  await assert.rejects(() => runner.runSegment({taskId, expectedRevision: 1, budget: {steps: 0}, body: async () => {}}), /Invalid steps budget/);
  await assert.rejects(() => runner.runSegment({taskId, expectedRevision: 1, progress: {completedSteps: 'nope'}, body: async () => {}}), /Invalid progress snapshot/);
  await assert.rejects(() => runner.runSegment({taskId, expectedRevision: 1, body: async ({consume}) => consume({steps: -1})}), /Invalid steps consumption/);
});