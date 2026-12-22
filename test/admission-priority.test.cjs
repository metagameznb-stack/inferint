'use strict';
// UA-T04 stage 4c-2: admission priority/aging/starvation. Pure ordering tests
// for AdmissionQueue (priority, FIFO tie, aging overtakes, starvation bound,
// bounded backpressure) plus service-level wiring (enqueue on a full capacity
// gate, drain-by-priority when a slot frees) against a real in-process store.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {AdmissionQueue, AGING_STEP_MS, MAX_AGING_BONUS, MAX_QUEUE, MAX_PRIORITY} = require('../src/runtime/admission-queue.cjs');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const {RuntimeExecutionService} = require('../src/runtime/execution-service.cjs');
const KEY = '7'.repeat(64);

// ---- pure queue ordering ----

test('higher priority is admitted before lower priority', () => {
  const q = new AdmissionQueue({now: () => 1000});
  q.enqueue({priority: 0, id: 'low'});
  q.enqueue({priority: 5, id: 'high'});
  q.enqueue({priority: 2, id: 'mid'});
  assert.equal(q.pick().id, 'high');
  assert.equal(q.pick().id, 'mid');
  assert.equal(q.pick().id, 'low');
  assert.equal(q.pick(), null);
});

test('equal priority is FIFO', () => {
  const q = new AdmissionQueue({now: () => 1000});
  q.enqueue({priority: 3, id: 'a'});
  q.enqueue({priority: 3, id: 'b'});
  q.enqueue({priority: 3, id: 'c'});
  assert.equal(q.pick().id, 'a');
  assert.equal(q.pick().id, 'b');
  assert.equal(q.pick().id, 'c');
});

test('aging lets a long-waiting low-priority waiter overtake a fresh high-priority one', () => {
  let now = 0;
  const q = new AdmissionQueue({now: () => now});
  q.enqueue({priority: 0, id: 'old-low'});
  now += AGING_STEP_MS * (MAX_AGING_BONUS + 1); // age past the cap
  q.enqueue({priority: 5, id: 'fresh-high'});
  // old-low effective = 0 + MAX_AGING_BONUS > fresh-high effective = 5
  assert.equal(q.pick().id, 'old-low');
  assert.equal(q.pick().id, 'fresh-high');
});

test('starvation is bounded: a priority-0 waiter eventually outranks fresher lower arrivals', () => {
  let now = 0;
  const q = new AdmissionQueue({now: () => now});
  q.enqueue({priority: 0, id: 'starved'});
  now += AGING_STEP_MS * MAX_AGING_BONUS; // bonus fully accrued
  q.enqueue({priority: MAX_AGING_BONUS - 1, id: 'fresh'});
  assert.equal(q.effectivePriority(q.items.find(i => i.id === 'starved'), now), MAX_AGING_BONUS);
  assert.equal(q.pick().id, 'starved');
});

test('bounded fairness under sustained maximum-priority arrivals (contract §4): a priority-0 waiter is admitted within the aging window', () => {
  let now = 0;
  const q = new AdmissionQueue({now: () => now});
  q.enqueue({priority: 0, id: 'waiter'});
  let admittedAt = null;
  // A sustained stream: every minute one fresh MAX_PRIORITY arrival, and every
  // minute one capacity slot frees (pick drains one waiter). Under the old
  // +10 aging cap the waiter could never overcome this stream; the bound is
  // now the aging window itself, never infinity.
  for (let step = 1; step <= MAX_PRIORITY * 2 && admittedAt === null; step++) {
    now = step * AGING_STEP_MS;
    q.enqueue({priority: MAX_PRIORITY, id: 'arrival-' + step});
    assert.ok(q.size <= MAX_QUEUE, 'the stream never exceeds the bounded queue');
    const picked = q.pick();
    if (picked.id === 'waiter') admittedAt = now;
  }
  assert.notEqual(admittedAt, null, 'the waiter is admitted despite the sustained stream');
  assert.ok(
    admittedAt <= AGING_STEP_MS * MAX_PRIORITY,
    'admission happens within the bounded aging window, not after it',
  );
});

test('aging bonus is capped (never grows without bound)', () => {
  let now = 0;
  const q = new AdmissionQueue({now: () => now});
  q.enqueue({priority: 0, id: 'x'});
  now += AGING_STEP_MS * 1000;
  assert.equal(q.effectivePriority(q.items[0], now), MAX_AGING_BONUS);
});

test('queue is bounded: enqueue returns null past the cap (honest backpressure)', () => {
  const q = new AdmissionQueue({now: () => 0, max: 2});
  assert.ok(q.enqueue({priority: 0, id: 'a'}));
  assert.ok(q.enqueue({priority: 0, id: 'b'}));
  assert.equal(q.enqueue({priority: 0, id: 'c'}), null);
  assert.equal(q.size, 2);
  assert.equal(MAX_QUEUE >= 1, true, 'default cap is a positive bound');
});

test('invalid priorities are rejected, not silently coerced', () => {
  const q = new AdmissionQueue({now: () => 0});
  assert.throws(() => q.enqueue({priority: -1}), /Invalid admission priority/);
  assert.throws(() => q.enqueue({priority: 101}), /Invalid admission priority/);
  assert.throws(() => q.enqueue({priority: 1.5}), /Invalid admission priority/);
  assert.throws(() => q.enqueue({priority: 'high'}), /Invalid admission priority/);
});

// ---- service-level wiring ----

function hanging(request, signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(Error('aborted'));
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, {once: true});
  });
}

function addChat(store, chatId, sourceRef) {
  const chat = {id: chatId, connectionId: 'conn-1', model: 'model-1', messages: []};
  const config = {mode: 'chat', text: 'hello', trackTask: false, action: 'send', connectionId: 'conn-1', model: 'model-1'};
  const bytes = Buffer.from(JSON.stringify({chat, config}));
  const asset = store.assets.begin({ownerId: 'execution-input', audienceId: 'local-owner', mime: 'application/json', bytes: bytes.length, sourceRef});
  store.assets.write({id: asset.id, sequence: 0, data: bytes.toString('base64')});
  store.assets.publish(asset.id);
  return asset.id;
}

function fixture(t, host) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-adm-prio-'));
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  const chatId = crypto.randomUUID();
  const assetId = addChat(store, chatId, 'adm-prio-test');
  const service = new RuntimeExecutionService({runtime: store, notify: () => {}, host: host || (async () => { throw Error('host unavailable'); })});
  t.after(async () => { try { await service.close(); } catch {} store.close(); try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} });
  return {store, service, chatId, assetId};
}

test('a capacity-full start enqueues instead of throwing; freeing a slot drains by priority', async t => {
  const {store, service, chatId: a, assetId: assetA} = fixture(t, hanging);
  const b = crypto.randomUUID(), c = crypto.randomUUID(), d = crypto.randomUUID();
  const assetB = addChat(store, b, 'b'), assetC = addChat(store, c, 'c'), assetD = addChat(store, d, 'd');
  const metaA = service.start({assetId: assetA, expectedRevision: 0});
  const metaB = service.start({assetId: assetB, expectedRevision: 0});
  assert.equal(service.active.size, 2, 'capacity is full');
  // Queue a low-priority waiter, then a high-priority one.
  const qc = service.start({assetId: assetC, expectedRevision: 0, priority: 0});
  assert.equal(qc.queued, true);
  const qd = service.start({assetId: assetD, expectedRevision: 0, priority: 5});
  assert.equal(qd.queued, true);
  assert.equal(service.queue.size, 2);
  // Free one slot: the HIGH-priority waiter D is admitted first, C keeps waiting.
  const doneA = service.active.get(a).done;
  service.stop({chatId: a, epoch: metaA.epoch, cause: 'cancelled'});
  await doneA;
  assert.ok(service.active.get(d), 'higher-priority D drained into the freed slot');
  assert.equal(service.active.get(c), undefined, 'lower-priority C still waiting');
  assert.equal(service.queue.size, 1);
  // Free the second slot: C is admitted.
  const doneB = service.active.get(b).done;
  service.stop({chatId: b, epoch: metaB.epoch, cause: 'cancelled'});
  await doneB;
  assert.ok(service.active.get(c), 'C admitted after the next slot freed');
  assert.equal(service.queue.size, 0);
});

test('capacity gate still rejects with backpressure once the queue is full', async t => {
  const {store, service, chatId: a, assetId: assetA} = fixture(t, hanging);
  const b = crypto.randomUUID();
  const assetB = addChat(store, b, 'b');
  service.start({assetId: assetA, expectedRevision: 0});
  service.start({assetId: assetB, expectedRevision: 0});
  // Fill the bounded queue to its cap.
  for (let i = 0; i < MAX_QUEUE; i++) {
    const id = crypto.randomUUID();
    service.start({assetId: addChat(store, id, 'q' + i), expectedRevision: 0});
  }
  assert.equal(service.queue.size, MAX_QUEUE);
  // One more past the cap is an honest capacity rejection, not unbounded growth.
  const over = crypto.randomUUID();
  assert.throws(() => service.start({assetId: addChat(store, over, 'over'), expectedRevision: 0}), /capacity reached/);
  assert.equal(service.queue.size, MAX_QUEUE, 'queue stays bounded');
});

test('queued wait positions are transient: in-memory per service, never durable or shared', async t => {
  const {store, service, chatId: a, assetId: assetA} = fixture(t, hanging);
  const b = crypto.randomUUID();
  service.start({assetId: assetA, expectedRevision: 0});
  service.start({assetId: addChat(store, b, 'b'), expectedRevision: 0});
  const queued = service.start({assetId: addChat(store, crypto.randomUUID(), 'q'), expectedRevision: 0});
  assert.equal(queued.queued, true);
  assert.equal(service.queue.size, 1, 'the waiting position exists in memory');
  // A fresh service over the SAME durable store starts with an empty queue:
  // wait positions are transient in-memory state, not a durable/shared queue.
  const restarted = new RuntimeExecutionService({runtime: store, notify: () => {}, host: hanging});
  t.after(async () => { try { await restarted.close(); } catch {} });
  assert.equal(restarted.queue.size, 0, 'a restart does not resurrect queued wait positions');
});

test('cancelQueued removes a waiting admission so it never starts (abort-while-queued)', async t => {
  const {store, service, chatId: a, assetId: assetA} = fixture(t, hanging);
  const b = crypto.randomUUID(), c = crypto.randomUUID();
  const assetB = addChat(store, b, 'b'), assetC = addChat(store, c, 'c');
  const metaA = service.start({assetId: assetA, expectedRevision: 0});
  service.start({assetId: assetB, expectedRevision: 0});
  const qc = service.start({assetId: assetC, expectedRevision: 0});
  assert.equal(qc.queued, true);
  assert.equal(service.queue.size, 1);
  // The host cancels the queued admission when the user aborts a waiting run.
  assert.equal(service.cancelQueued(c).cancelled, true);
  assert.equal(service.queue.size, 0);
  assert.equal(service.cancelQueued(b).cancelled, false, 'an active (not queued) chat is not "cancelled"');
  // Freeing a slot now admits nothing — the cancelled waiter is gone.
  const doneA = service.active.get(a).done;
  service.stop({chatId: a, epoch: metaA.epoch, cause: 'cancelled'});
  await doneA;
  assert.equal(service.active.get(c), undefined, 'a cancelled waiter never starts');
  assert.equal(service.active.size, 1, 'only the other running execution remains');
});

// Alpha contract §4 (slice 1): restart semantics + stale/cancel races. The
// transient interactive queue may be lost on restart — durable task records
// (T01) stay the recovery authority, never a new queue.

test('a queued admission whose checkpoint moved is dropped and surfaced, never silent', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-adm-stale-'));
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  const events = [];
  const service = new RuntimeExecutionService({runtime: store, notify: e => events.push(e), host: hanging});
  t.after(async () => { try { await service.close(); } catch {} store.close(); try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} });
  const a = crypto.randomUUID(), b = crypto.randomUUID(), c = crypto.randomUUID();
  const assetA = addChat(store, a, 'a'), assetB = addChat(store, b, 'b'), assetC = addChat(store, c, 'c');
  const metaA = service.start({assetId: assetA, expectedRevision: 0});
  service.start({assetId: assetB, expectedRevision: 0});
  // Chat c already has a durable execution record at a newer revision (a
  // previous run settled); the queued waiter still expects revision 0.
  const bundle = JSON.parse(Buffer.from(store.assets.read({id: assetC, ownerId: 'execution-input', audienceId: 'local-owner', sequence: 0}).data, 'base64').toString('utf8'));
  const meta = store.executions.acquire({chat: bundle.chat, config: bundle.config, expectedRevision: 0});
  store.executions.write(c, meta.epoch, meta.revision, {chat: bundle.chat, config: bundle.config}, 'stopped');
  const qc = service.start({assetId: assetC, expectedRevision: 0});
  assert.equal(qc.queued, true);
  // A slot frees: the stale waiter cannot be admitted — it is dropped AND
  // surfaced (execution-admission-stale), never silently discarded.
  const doneA = service.active.get(a).done;
  service.stop({chatId: a, epoch: metaA.epoch, cause: 'cancelled'});
  await doneA;
  assert.equal(service.active.get(c), undefined, 'a stale waiter never starts');
  assert.ok(events.some(e => e.type === 'execution-admission-stale' && e.chatId === c), 'the stale drop is surfaced');
  assert.equal(service.queue.size, 0);
});

test('a cancel arriving after the drain picked the waiter settles via the active-run path', async t => {
  const {store, service, chatId: a, assetId: assetA} = fixture(t, hanging);
  const b = crypto.randomUUID(), c = crypto.randomUUID();
  const assetB = addChat(store, b, 'b'), assetC = addChat(store, c, 'c');
  const metaA = service.start({assetId: assetA, expectedRevision: 0});
  service.start({assetId: assetB, expectedRevision: 0});
  service.start({assetId: assetC, expectedRevision: 0});
  // Freeing the slot admits C synchronously (drain is not interruptible).
  const doneA = service.active.get(a).done;
  service.stop({chatId: a, epoch: metaA.epoch, cause: 'cancelled'});
  await doneA;
  assert.ok(service.active.get(c), 'C was admitted by the drain');
  // A cancel landing after the pick is honestly reported as "not queued" —
  // the run is now active and is stopped through the stop() path, never
  // silently lost.
  assert.equal(service.cancelQueued(c).cancelled, false);
  const doneC = service.active.get(c).done;
  service.stop({chatId: c, epoch: service.active.get(c).meta.epoch, cause: 'cancelled'});
  await doneC;
  assert.equal(service.active.get(c), undefined, 'the admitted run stops cleanly through the active path');
});

test('restart loses the transient wait position but durable task records stay recoverable', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-adm-restart-'));
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  t.after(() => { store.close(); try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} });
  const chatId = crypto.randomUUID(), taskId = crypto.randomUUID();
  const task = {
    schema: 'harbor.task/1', id: taskId, objective: 'Durable work survives a restart',
    criteria: [{id: 'R001', label: 'the record stays readable', verified: false, evidence: null}],
    plan: [{id: 'P001', label: 'run the work'}], constraints: [],
    limits: {maxRounds: 10, maxActions: 20, maxRecoveries: 2, repeatLimit: 3, noProgressLimit: 4},
    usage: {rounds: 0, actions: 0, recoveries: 0},
    progress: {generation: 0, noProgress: 0, repeat: 0, failureRepeat: 0, lastFailure: null, seen: [], trail: [], evidence: []},
    events: [], status: 'planned',
    created: new Date().toISOString(), updated: new Date().toISOString(),
  };
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:' + chatId + ':' + taskId, chatId, task});
  // A queued interactive position exists before the "restart".
  const service = new RuntimeExecutionService({runtime: store, notify: () => {}, host: hanging});
  service.start({assetId: addChat(store, crypto.randomUUID(), 'q'), expectedRevision: 0});
  service.start({assetId: addChat(store, crypto.randomUUID(), 'q'), expectedRevision: 0});
  const queued = service.start({assetId: addChat(store, crypto.randomUUID(), 'q'), expectedRevision: 0});
  assert.equal(queued.queued, true);
  await service.close();
  // After the restart: the transient wait position is GONE (honest loss),
  // but the durable task record is intact and readable — the existing task
  // authority, never a new queue, remains the recovery path.
  const restarted = new RuntimeExecutionService({runtime: store, notify: () => {}, host: hanging});
  t.after(async () => { try { await restarted.close(); } catch {} });
  assert.equal(restarted.queue.size, 0, 'the transient wait position does not survive restart');
  const row = store.executions.readTask(taskId);
  assert.equal(row.row.task_id, taskId);
  assert.equal(row.value.task.objective, 'Durable work survives a restart');
  assert.equal(row.row.status, 'planned', 'the durable task record is untouched by the lost queue position');
});