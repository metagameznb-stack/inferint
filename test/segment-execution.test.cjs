'use strict';
// UA-T05 stage 5b + alpha contract §4 (slice 1): segmented execution wrapper.
// Pins: a stalled segment escalates to a user-decision typed wait on the
// canonical projection only from legal source states (never a default
// resource label); durable progress (verified criteria) counts as progress;
// verified command evidence reaches the checkpoint as artifact hashes while
// user notes and file churn claim nothing; the segment is charged with actual
// consumption from existing counters; budgets (steps/tokens/rounds/minutes)
// carry cumulatively across runs and an exhausted allowance never runs work;
// unadmitted tasks and budget-less runs keep the plain path.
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

test('a stalled segment escalates to a user-decision typed wait with a boundary checkpoint', async t => {
  const {store, runner, taskId} = fixture(t);
  const task = store.executions.readTask(taskId).value.task;
  const result = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {steps: 5}, task,
    body: async ({consume}) => { consume({steps: 1}); }, // no criterion verified
  });
  assert.equal(result.verdict, 'stalled');
  assert.equal(result.reason, 'no_progress', 'a stall without budget cause is no-progress, never a default resource label');
  assert.equal(result.escalated, true);
  const after = store.executions.readTask(taskId);
  assert.equal(after.row.status, 'blocked');
  assert.equal(after.row.wait_reason, 'user_approval', 'alpha contract §4: stalls need a user decision, not a resource failure label');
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
  assert.equal(result.reason, 'no_progress');
  assert.equal(store.executions.readTask(taskId).row.wait_reason, 'user_approval', 'alpha contract §4: a stall is a user decision, never a default resource label');
  assert.ok(events.some(e => e.type === 'execution-stalled' && e.chatId === chatId && e.escalated === true && e.reason === 'no_progress'), 'the stall is visible to the host with its reason');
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

test('verified command evidence reaches the checkpoint as artifact hashes (contract §4)', async t => {
  const {store, runner, taskId} = fixture(t);
  const task = store.executions.readTask(taskId).value.task;
  const hash = 'a'.repeat(64);
  const result = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {steps: 5}, task,
    body: async () => {
      task.criteria[0].verified = true;
      task.criteria[0].evidence = {source: 'command', note: 'check exited 0', command: 'check', workspaceHash: hash, at: new Date().toISOString(), generation: 0};
    },
  });
  assert.equal(result.verdict, 'progress');
  assert.deepEqual(result.snapshot.artifactHashes, [hash]);
  const saved = store.executions.readCheckpoint(result.checkpointId);
  assert.deepEqual(saved.value.artifactHashes, [hash], 'the durable checkpoint carries verified artifact evidence');
});

test('user-verified evidence without a file fingerprint claims no artifact hashes', async t => {
  const {store, runner, taskId} = fixture(t);
  const task = store.executions.readTask(taskId).value.task;
  const result = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {steps: 5}, task,
    body: async () => {
      task.criteria[0].verified = true;
      task.criteria[0].evidence = {source: 'user', note: 'verified by hand', at: new Date().toISOString(), generation: 0};
    },
  });
  assert.equal(result.verdict, 'progress');
  assert.deepEqual(result.snapshot.artifactHashes, [], 'a user note is a claim, not a file fingerprint');
});

test('arbitrary file churn and bookkeeping movement are never progress', async t => {
  const {store, runner, taskId} = fixture(t);
  const task = store.executions.readTask(taskId).value.task;
  const result = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {steps: 5}, task,
    body: async () => {
      task.progress.noProgress += 1;
      task.progress.generation += 1;
      task.progress.trail.push({action: 'write_file', at: new Date().toISOString()});
    },
  });
  assert.equal(result.verdict, 'stalled');
  assert.equal(result.reason, 'no_progress');
  assert.deepEqual(result.snapshot.completedSteps, []);
  assert.deepEqual(result.snapshot.artifactHashes, []);
});

test('the segment is charged with actual consumption from existing counters (contract §4)', async t => {
  const {store, runner, taskId} = fixture(t);
  const task = store.executions.readTask(taskId).value.task;
  const messages = [{usage: {prompt_tokens: 100, completion_tokens: 50}}];
  const usage = () => ({
    rounds: task.usage.rounds,
    actions: task.usage.actions,
    tokens: messages.reduce((n, m) => n + (m.usage.prompt_tokens || 0) + (m.usage.completion_tokens || 0), 0),
  });
  const result = await runSegmentedExecution({
    runner, repo: store.executions, taskId,
    budget: {steps: 10, tokens: 500, rounds: 4}, task, usage,
    body: async () => {
      task.usage.rounds += 2;
      task.usage.actions += 3;
      messages.push({usage: {prompt_tokens: 200, completion_tokens: 100}});
      task.criteria[0].verified = true;
    },
  });
  assert.equal(result.verdict, 'progress');
  assert.deepEqual(result.budgetRemaining, {steps: 7, tokens: 200, rounds: 2}, 'actual rounds/actions/tokens are charged, not invented');
});

test('the minutes window is cumulative and an exhausted allowance skips the body', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-segminutes-'));
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  t.after(() => { store.close(); try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} });
  const taskId = uuid();
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:' + taskId + ':' + taskId, chatId: uuid(), task: taskRecord(taskId)});
  let clock = 0;
  const runner = new SegmentRunner({repo: store.executions, now: () => clock});
  // First segment: 30 of the 60-minute cumulative allowance elapse.
  const first = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {minutes: 60},
    task: store.executions.readTask(taskId).value.task,
    body: async () => { clock += 30 * 60000; },
  });
  assert.equal(first.budgetRemaining.minutes, 30, 'elapsed minutes are charged against the cumulative allowance');
  // Second segment: the window is the REMAINING 30 minutes — a 31-minute
  // overrun exhausts the budget instead of silently running a fresh hour.
  let ran = false;
  const second = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {minutes: 60},
    task: store.executions.readTask(taskId).value.task,
    body: async () => { ran = true; clock += 31 * 60000; },
  });
  assert.equal(ran, true, 'a partially remaining window still runs, bounded by its deadline');
  assert.equal(second.budgetExhausted, true, 'the overran window is surfaced as exhaustion');
  assert.equal(second.reason, 'budget_exhausted');
  assert.equal(second.budgetRemaining.minutes, 0);
  // Third segment: nothing remains — the body must not run at all.
  ran = false;
  const third = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {minutes: 60},
    task: store.executions.readTask(taskId).value.task,
    body: async () => { ran = true; },
  });
  assert.equal(ran, false, 'an exhausted cumulative budget never runs more work');
  assert.equal(third.budgetExhausted, true);
  assert.equal(third.reason, 'budget_exhausted');
});

test('an exhausted budget stall is reason budget_exhausted, not no_progress', async t => {
  const {store, runner, taskId} = fixture(t);
  const task = store.executions.readTask(taskId).value.task;
  const result = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {steps: 2}, task,
    body: async ({consume}) => { consume({steps: 2}); },
  });
  assert.equal(result.verdict, 'stalled');
  assert.equal(result.reason, 'budget_exhausted');
  assert.equal(result.budgetExhausted, true);
  assert.equal(store.executions.readTask(taskId).row.wait_reason, 'user_approval');
});

test('runObserved delegates to runSegmented and escalation releases leases (drift guard)', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/runtime/execution-service.cjs'), 'utf8');
  assert.match(source, /await this\.runSegmented\(entry, chat, config, chatId, epoch, runSignal, executor\);/, 'the executor loop is preserved; the wrapper is the seam');
  assert.match(source, /if \(result\.escalated\) this\.wait\(chatId\);/, 'a typed-wait escalation releases admission leases at the transition');
  assert.match(source, /require\('\.\.\/tasks\/segment-execution\.cjs'\)/, 'the wrapper module is wired');
});
// Item 18 step 5: best-effort semantics under YOLO — try, record failure,
// move on; never silently escalate to succeed. Escalation-marked failures and
// budget exhaustion are never swallowed: the hard floor and the typed waits
// are structurally outside the best-effort policy.
test('under YOLO a failed step is recorded and the run moves on (best-effort)', async t => {
  const {store, runner, taskId} = fixture(t);
  const task = store.executions.readTask(taskId).value.task;
  const result = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {steps: 5}, task,
    yolo: {enabled: true},
    body: async ({consume}) => {
      task.criteria[0].verified = true; // durable progress first
      task.criteria[0].evidence = 'verified by the run';
      consume({steps: 1});
      throw Error('step two failed');
    },
  });
  assert.equal(result.verdict, 'progress', 'durable progress before the failure still counts');
  assert.deepEqual(result.bestEffort, ['step two failed'], 'the failure is recorded, never hidden');
  assert.equal(result.escalated, false);
  assert.equal(store.executions.readTask(taskId).row.status, 'active', 'a recorded best-effort failure does not kill the run');
});

test('under YOLO an escalation-marked failure is never swallowed (hard floor)', async t => {
  const {store, runner, taskId} = fixture(t);
  const task = store.executions.readTask(taskId).value.task;
  const {escalationError} = require('../src/execution/yolo.cjs');
  await assert.rejects(runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {steps: 5}, task,
    yolo: {enabled: true},
    body: async () => { throw escalationError('deploy needs new authority'); },
  }), /deploy needs new authority/);
  assert.equal(store.executions.readTask(taskId).row.status, 'active');
});

test('without YOLO a failed step still propagates (unchanged behavior)', async t => {
  const {store, runner, taskId} = fixture(t);
  const task = store.executions.readTask(taskId).value.task;
  await assert.rejects(runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {steps: 5}, task,
    body: async () => { throw Error('plain failure'); },
  }), /plain failure/);
});

test('under YOLO budget exhaustion keeps its typed-wait semantics (not best-effort)', async t => {
  const {store, runner, taskId} = fixture(t);
  const task = store.executions.readTask(taskId).value.task;
  const result = await runSegmentedExecution({
    runner, repo: store.executions, taskId, budget: {steps: 1}, task,
    yolo: {enabled: true},
    body: async ({consume}) => { consume({steps: 1}); },
  });
  assert.equal(result.verdict, 'stalled');
  assert.equal(result.reason, 'budget_exhausted');
  assert.equal(result.bestEffort, null, 'budget exhaustion is a user decision, never a best-effort swallow');
  assert.equal(store.executions.readTask(taskId).row.wait_reason, 'user_approval');
});
