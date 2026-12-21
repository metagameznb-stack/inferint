'use strict';
// UA-T05 stage 5b: segmented execution wrapper. Pins: a stalled segment
// escalates to a typed wait (resource) on the canonical projection only from
// legal source states; durable progress (verified criteria) counts as
// progress; budget carries across runs through checkpoint budgetRemaining
// (cumulative); unadmitted tasks and budget-less runs keep the plain path.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const {RuntimeExecutionService} = require('../src/runtime/execution-service.cjs');
const {runSegmentedExecution, snapshotOf, carryFrom} = require('../src/tasks/segment-execution.cjs');
const {SegmentRunner} = require('../src/tasks/segment-runner.cjs');
const KEY = '7'.repeat(64);
const uuid = () => crypto.randomUUID();

function taskRecord(id, status = 'active') {
  return {
    schema: 'harbor.task/1', id,
    objective: 'Ship a budgeted execution',
    criteria: [
      {id: 'R001', label: 'first criterion', verified: false, evidence: null},
      {id: 'R002', label: 'second criterion', verified: false, evidence: null},
    ],
    plan: [{id: 'P001', label: 'run the work'}],
    constraints: [],
    limits: {maxRounds: 120, maxActions: 300, maxRecoveries: 3, repeatLimit: 3, noProgressLimit: 8},
    usage: {rounds: 0, actions: 0, recoveries: 0},
    progress: {generation: 0, noProgress: 0, repeat: 0, failureRepeat: 0, lastFailure: null, seen: [], trail: [], evidence: []},
    events: [],
    status,
    created: '2026-12-21T00:00:00.000Z', updated: '2026-12-21T00:00:00.000Z',
  };
}
function fixture(t, status = 'active') {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-segexec-'));
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  t.after(() => { store.close(); try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} });
  const chatId = uuid(), taskId = uuid();
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:' + chatId + ':' + taskId, chatId, task: taskRecord(taskId, status)});
  const runner = new SegmentRunner({repo: store.executions});
  return {store, runner, chatId, taskId};
}

test('a stalled segment escalates to a typed wait (resource) with a boundary checkpoint', async t => {
  const {store, runner, taskId} = fixture(t);
  const task = store.executions.readTask(taskId).value.task;
  const result = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {steps: 5}, task,
    body: async ({consume}) => { consume({steps: 1}); }, // no criterion verified
  });
  assert.equal(result.verdict, 'stalled');
  assert.equal(result.escalated, true);
  const after = store.executions.readTask(taskId);
  assert.equal(after.row.status, 'blocked');
  assert.equal(after.row.wait_reason, 'resource');
  assert.ok(store.executions.checkpoints(taskId).length >= 1, 'the boundary checkpoint exists for host escalation');
});

test('durable progress (a verified criterion) is a progress verdict, no escalation', async t => {
  const {store, runner, taskId} = fixture(t);
  const task = store.executions.readTask(taskId).value.task;
  const result = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {steps: 5}, task,
    body: async ({consume}) => {
      task.criteria[0].verified = true;
      task.criteria[0].evidence = 'verified by the run';
      consume({steps: 1});
    },
  });
  assert.equal(result.verdict, 'progress');
  assert.equal(result.escalated, false);
  assert.equal(store.executions.readTask(taskId).row.status, 'active', 'the state machine is not second-guessed');
  assert.deepEqual(result.snapshot.completedSteps, ['R001']);
  assert.equal(result.snapshot.nextStep, 'R002');
});

test('budget carries across runs through the checkpoint and exhaustion stalls', async t => {
  const {store, runner, taskId} = fixture(t);
  const task = store.executions.readTask(taskId).value.task;
  const first = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {steps: 5}, task,
    body: async ({consume}) => { task.criteria[0].verified = true; consume({steps: 2}); },
  });
  assert.equal(first.verdict, 'progress');
  assert.deepEqual(first.budgetRemaining, {steps: 3});
  // The next run carries the spend: the same 5-step allowance now has 3 left.
  const second = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {steps: 5}, task: store.executions.readTask(taskId).value.task,
    body: async ({consume}) => { consume({steps: 3}); }, // spends the carried remainder
  });
  assert.equal(second.verdict, 'stalled');
  assert.equal(second.budgetExhausted, true, 'exhausted budget is visible, not silent');
  assert.deepEqual(second.budgetRemaining, {steps: 0});
});

test('escalation is refused when the canonical task is already waiting', async t => {
  const {store, runner, taskId} = fixture(t);
  const row = store.executions.readTask(taskId);
  store.executions.commitTransition(row.row, {status: 'blocked', waitReason: 'timer'});
  const task = store.executions.readTask(taskId).value.task;
  const result = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {steps: 5}, task,
    body: async () => {},
  });
  assert.equal(result.verdict, 'stalled');
  assert.equal(result.escalated, false, 'an existing typed wait is never overwritten');
  assert.equal(store.executions.readTask(taskId).row.wait_reason, 'timer');
});

test('service.runSegmented: unadmitted tasks keep the plain execution path', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-segservice-'));
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  t.after(() => { store.close(); try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} });
  const service = new RuntimeExecutionService({runtime: store, notify: () => {}, host: async () => { throw Error('unused'); }});
  const executor = {run: async () => 'plain-ran'};
  const chat = {id: uuid(), taskRecord: taskRecord(uuid())};
  const result = await service.runSegmented({meta: {revision: 0}}, chat, {segmentBudget: {minutes: 5}}, chat.id, 'epoch', new AbortController().signal, executor);
  assert.equal(result, 'plain-ran', 'an unadmitted task never touches the projection');
});

test('service.runSegmented: admitted task with budget runs the segment and escalates a stall', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-segservice2-'));
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  t.after(() => { store.close(); try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} });
  const events = [];
  const service = new RuntimeExecutionService({runtime: store, notify: e => events.push(e), host: async () => { throw Error('unused'); }});
  const taskId = uuid(), chatId = uuid();
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:' + chatId + ':' + taskId, chatId, task: taskRecord(taskId)});
  const chat = {id: chatId, taskRecord: taskRecord(taskId)};
  const result = await service.runSegmented({meta: {revision: 0}}, chat, {segmentBudget: {minutes: 5}}, chatId, 'epoch', new AbortController().signal, {run: async () => 'ran'});
  assert.equal(result.verdict, 'stalled');
  assert.equal(store.executions.readTask(taskId).row.wait_reason, 'resource');
  assert.ok(events.some(e => e.type === 'execution-stalled' && e.chatId === chatId && e.escalated === true), 'the stall is visible to the host');
});

test('snapshot and carry helpers are pure and total', () => {
  const snap = snapshotOf({criteria: [
    {id: 'R002', verified: false}, {id: 'R001', verified: true}, {id: 'R003', verified: true},
  ]});
  assert.deepEqual(snap.completedSteps, ['R001', 'R003']);
  assert.equal(snap.nextStep, 'R002');
  assert.deepEqual(snapshotOf(null), {completedSteps: [], artifactHashes: [], nextStep: null});
  assert.deepEqual(carryFrom({budgetRemaining: {steps: 3}}, {steps: 5}), {steps: 2});
  assert.deepEqual(carryFrom(null, {steps: 5}), {});
  assert.deepEqual(carryFrom({budgetRemaining: {steps: 0}}, {steps: 5}), {steps: 5});
});

test('runObserved delegates to runSegmented and escalation releases leases (drift guard)', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/runtime/execution-service.cjs'), 'utf8');
  assert.match(source, /await this\.runSegmented\(entry, chat, config, chatId, epoch, runSignal, executor\);/, 'the executor loop is preserved; the wrapper is the seam');
  assert.match(source, /if \(result\.escalated\) this\.wait\(chatId\);/, 'a typed-wait escalation releases admission leases at the transition');
  assert.match(source, /require\('\.\.\/tasks\/segment-execution\.cjs'\)/, 'the wrapper module is wired');
});