'use strict';
// UA-T06 stage 1: consolidated ownership read-model. Pins that ONE view joins
// the canonical task projection, execution session ownership, admission leases
// and the live execution registry — and that its diagnostics surface ownership
// disagreements (stale-epoch lease, live session on terminal task, active task
// without session) without ever writing or authorizing.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const {RuntimeExecutionService} = require('../src/runtime/execution-service.cjs');
const KEY = '7'.repeat(64);
const uuid = () => crypto.randomUUID();
function root(t) { const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-ownership-')); t.after(() => { try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} }); return directory; }
function taskRecord(id, over = {}) {
  return {
    schema: 'harbor.task/1', id,
    objective: 'Own the consolidated ownership read-model fixture',
    criteria: [{id: 'R001', label: 'ownership is one view', verified: false, evidence: null}],
    plan: [{id: 'P001', label: 'read the join'}],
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
function admit(store, chatId = null) {
  const taskId = uuid();
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:' + (chatId || uuid()) + ':' + taskId, chatId, task: taskRecord(taskId)});
  return taskId;
}
function acquireSession(store, chatId) {
  const chat = {id: chatId, connectionId: 'conn-1', model: 'model-1', messages: []};
  const config = {mode: 'chat', text: 'hello', trackTask: false, action: 'send', connectionId: 'conn-1', model: 'model-1'};
  return store.executions.acquire({chat, config, expectedRevision: 0});
}

test('one consolidated view joins projection, session and held leases', t => {
  const instance = store(t);
  const chatId = uuid();
  const taskId = admit(instance, chatId);
  const meta = acquireSession(instance, chatId);
  instance.leases.acquire({kind: 'model_endpoint', resourceKey: 'runtime-execution:' + chatId, owner: chatId, epoch: meta.epoch});
  const view = instance.ownership.taskOwnership(taskId);
  assert.equal(view.taskId, taskId);
  assert.equal(view.status, 'planned');
  assert.equal(view.session.epoch, meta.epoch);
  assert.equal(view.session.owner, 'runtime');
  assert.equal(view.sessionCount, 1);
  assert.equal(view.leases.length, 1);
  assert.equal(view.leases[0].epoch, meta.epoch);
  assert.equal(view.live, null, 'no live registry attached: unknown, not running');
  assert.equal(view.liveTracked, false);
  assert.deepEqual(view.issues, []);
  // Read-only: the join never mutates projections or leases.
  assert.equal(instance.executions.taskRow(taskId).revision, 1);
  assert.equal(instance.leases.status().length, 1);
});

test('the attached live registry reports running ownership and detaches honestly', t => {
  const instance = store(t);
  const chatId = uuid();
  const taskId = admit(instance, chatId);
  const meta = acquireSession(instance, chatId);
  const active = new Map([[chatId, {meta: {epoch: meta.epoch}}]]);
  instance.ownership.attachLiveRuns(active);
  const live = instance.ownership.taskOwnership(taskId);
  assert.equal(live.liveTracked, true);
  assert.equal(live.live.epoch, meta.epoch);
  assert.equal(live.live.running, true);
  active.delete(chatId);
  assert.equal(instance.ownership.taskOwnership(taskId).live, null, 'tracked but idle is reported as not live');
  instance.ownership.detachLiveRuns();
  const detached = instance.ownership.taskOwnership(taskId);
  assert.equal(detached.liveTracked, false);
  assert.equal(detached.live, null);
});

test('diagnostics surface stale-epoch lease, terminal-task live session and ownerless active task', t => {
  const instance = store(t);
  // 1. Lease under an epoch with no matching session.
  const chatId = uuid();
  const taskId = admit(instance, chatId);
  const meta = acquireSession(instance, chatId);
  instance.leases.acquire({kind: 'model_endpoint', resourceKey: 'runtime-execution:ghost-' + chatId, owner: chatId, epoch: 'stale-epoch'});
  const mismatch = instance.ownership.taskOwnership(taskId).issues.filter(i => i.code === 'lease-epoch-mismatch');
  assert.equal(mismatch.length, 1);
  assert.equal(mismatch[0].leaseEpoch, 'stale-epoch');
  assert.deepEqual(mismatch[0].sessionEpochs, [meta.epoch]);
  // 2. Terminal task with a live runtime session.
  const terminalChat = uuid();
  const terminalTask = admit(instance, terminalChat);
  instance.executions.transitionTask(terminalTask, {expectedRevision: 1, status: 'active'});
  instance.executions.transitionTask(terminalTask, {expectedRevision: 2, status: 'complete'});
  acquireSession(instance, terminalChat);
  const terminal = instance.ownership.taskOwnership(terminalTask).issues.filter(i => i.code === 'terminal-task-live-session');
  assert.equal(terminal.length, 1);
  assert.equal(terminal[0].taskStatus, 'complete');
  // 3. Active projection with no session at all.
  const orphanTask = admit(instance);
  instance.executions.transitionTask(orphanTask, {expectedRevision: 1, status: 'active'});
  const ownerless = instance.ownership.taskOwnership(orphanTask).issues.filter(i => i.code === 'active-task-without-session');
  assert.equal(ownerless.length, 1);
  // Diagnostics never enforce: reclaim stays with the lease authority.
  assert.equal(instance.leases.held('model_endpoint', 'runtime-execution:ghost-' + chatId)?.epoch, 'stale-epoch');
});

test('conversation ownership works without a task projection', t => {
  const instance = store(t);
  const chatId = uuid();
  const meta = acquireSession(instance, chatId);
  instance.leases.acquire({kind: 'model_endpoint', resourceKey: 'runtime-execution:' + chatId, owner: chatId, epoch: meta.epoch});
  const view = instance.ownership.conversation(chatId);
  assert.equal(view.session.epoch, meta.epoch);
  assert.equal(view.leases.length, 1);
  assert.throws(() => instance.ownership.conversation('not-a-uuid'), /Invalid execution conversation/);
});

test('bounded listing and invalid identities fail closed', t => {
  const instance = store(t);
  const first = admit(instance), second = admit(instance);
  const page = instance.ownership.all({});
  assert.equal(page.length, 2);
  assert.deepEqual(page.map(v => v.taskId).sort(), [first, second].sort());
  assert.equal(instance.ownership.taskOwnership(uuid()), null, 'unknown task is absent, not invented');
  assert.throws(() => instance.ownership.taskOwnership('nope'), /Invalid task identity/);
  const after = [first, second].sort()[0];
  const rest = instance.ownership.all({after});
  assert.equal(rest.length, 1);
  assert.equal(rest[0].taskId, [first, second].sort()[1]);
});

test('RuntimeExecutionService attaches its live registry; stop clears ownership', async t => {
  const directory = root(t);
  const instance = new RuntimeStore({root: directory, assetKey: KEY});
  const chatId = uuid();
  const chat = {id: chatId, connectionId: 'conn-1', model: 'model-1', messages: []};
  const config = {mode: 'chat', text: 'hello', trackTask: false, action: 'send', connectionId: 'conn-1', model: 'model-1'};
  const bytes = Buffer.from(JSON.stringify({chat, config}));
  const asset = instance.assets.begin({ownerId: 'execution-input', audienceId: 'local-owner', mime: 'application/json', bytes: bytes.length, sourceRef: 'ownership-test'});
  instance.assets.write({id: asset.id, sequence: 0, data: bytes.toString('base64')});
  instance.assets.publish(asset.id);
  const hanging = (request, signal) => new Promise((resolve, reject) => {
    const abort = () => reject(Error('aborted'));
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, {once: true});
  });
  const service = new RuntimeExecutionService({runtime: instance, notify: () => {}, host: hanging});
  t.after(async () => { try { await service.close(); } catch {} try { instance.close(); } catch {} });
  const meta = service.start({assetId: asset.id, expectedRevision: 0});
  const before = instance.ownership.conversation(chatId);
  assert.equal(before.liveTracked, true, 'the service attaches its live registry');
  assert.equal(before.live.epoch, meta.epoch);
  assert.equal(before.session.owner, 'runtime');
  const done = service.active.get(chatId).done;
  const stopping = service.stop({chatId, epoch: meta.epoch, cause: 'cancelled'});
  assert.equal(stopping.stopping, true);
  await done;
  const after = instance.ownership.conversation(chatId);
  assert.equal(after.live, null, 'cancellation clears live ownership');
  assert.equal(after.leases.length, 0, 'cancellation releases the lease in the same view');
});