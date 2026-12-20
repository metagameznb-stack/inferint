'use strict';
// UA-T02 stage 2c: startup reconciliation of the canonical projection.
// The RuntimeStore constructor runs recover(); a runtime-owned session from a
// dead owner must leave the projection consistent: active/recovering work
// interrupted, queued work still runnable, typed wait states preserved for
// T03 effect-class reconciliation, terminal work untouched.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const {fingerprint} = require('../src/runtime/execution-state.cjs');
const KEY = '7'.repeat(64);
const uuid = () => crypto.randomUUID();
function root(t) { const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-recovery-')); t.after(() => { try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} }); return directory; }
function taskRecord(id, over = {}) {
  return {
    schema: 'harbor.task/1', id,
    objective: 'Reconciliation fixture',
    criteria: [{id: 'R001', label: 'restart reconciles', verified: false, evidence: null}],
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
// Seed a runtime-owned execution session as a dead previous owner would leave it.
function seedRuntimeSession(store, {chatId, taskId, taskStatus}) {
  const chat = {
    id: chatId,
    connectionId: 'fixture-connection',
    model: 'fixture-model',
    messages: [],
    taskRecord: taskRecord(taskId, {
      status: ['planned', 'active', 'recovering', 'blocked'].includes(taskStatus)
        ? taskStatus
        : 'planned',
    }),
  };
  const config = {
    mode: 'chat',
    trackTask: false,
    action: 'send',
    text: 'Reconciliation fixture message',
    connectionId: chat.connectionId,
    model: chat.model,
  };
  const digest = fingerprint(chat, config);
  const epoch = uuid();
  const aad = ['execution', chatId, epoch, 1, digest].join(':');
  const body = store.queue.seal({chat, config}, aad);
  store.db
    .prepare('INSERT INTO execution_sessions(chat_id,task_id,epoch,revision,digest,body,owner,status,mirror_revision,mirror_digest,updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(chatId, taskId, epoch, 1, digest, body, 'runtime', 'running', 1, digest, Date.now());
}

test('restart reconciles active projection work to interrupted', t => {
  const directory = root(t);
  const chatId = uuid(), taskId = uuid();
  let store = new RuntimeStore({root: directory, assetKey: KEY});
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:rec:' + taskId, chatId, task: taskRecord(taskId)});
  store.executions.transitionTask(taskId, {expectedRevision: 1, status: 'active'});
  seedRuntimeSession(store, {chatId, taskId, taskStatus: 'active'});
  store.close(); // hard kill
  store = new RuntimeStore({root: directory, assetKey: KEY}); // constructor runs recover()
  const row = store.executions.taskRow(taskId);
  assert.equal(row.status, 'interrupted');
  assert.ok(row.revision >= 2);
  store.close();
});

test('recovering projection work is also reconciled to interrupted', t => {
  const directory = root(t);
  const chatId = uuid(), taskId = uuid();
  let store = new RuntimeStore({root: directory, assetKey: KEY});
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:rec2:' + taskId, chatId, task: taskRecord(taskId)});
  let rev = 1;
  for (const status of ['active', 'interrupted', 'recovering'])
    rev = store.executions.transitionTask(taskId, {expectedRevision: rev, status}).revision;
  seedRuntimeSession(store, {chatId, taskId, taskStatus: 'recovering'});
  store.close();
  store = new RuntimeStore({root: directory, assetKey: KEY});
  assert.equal(store.executions.taskRow(taskId).status, 'interrupted');
  store.close();
});

test('queued work stays runnable and typed waits survive reconciliation', t => {
  const directory = root(t);
  const plannedId = uuid(), blockedId = uuid();
  let store = new RuntimeStore({root: directory, assetKey: KEY});
  store.executions.admitTask({taskId: plannedId, originKind: 'chat', originKey: 'chat:rec3:' + plannedId, task: taskRecord(plannedId)});
  store.executions.admitTask({taskId: blockedId, originKind: 'chat', originKey: 'chat:rec4:' + blockedId, task: taskRecord(blockedId)});
  store.executions.transitionTask(blockedId, {expectedRevision: 1, status: 'active'});
  store.executions.transitionTask(blockedId, {expectedRevision: 2, status: 'blocked', waitReason: 'uncertain_effect', stepCursor: 'P001'});
  seedRuntimeSession(store, {chatId: uuid(), taskId: plannedId, taskStatus: 'planned'});
  seedRuntimeSession(store, {chatId: uuid(), taskId: blockedId, taskStatus: 'blocked'});
  store.close();
  store = new RuntimeStore({root: directory, assetKey: KEY});
  const planned = store.executions.taskRow(plannedId);
  assert.equal(planned.status, 'planned', 'queued work stays runnable');
  const blocked = store.executions.taskRow(blockedId);
  assert.equal(blocked.status, 'blocked', 'typed wait state survives for T03');
  assert.equal(blocked.wait_reason, 'uncertain_effect');
  assert.equal(blocked.step_cursor, 'P001');
  store.close();
});

test('terminal and cancelled projection work is never touched by reconciliation', t => {
  const directory = root(t);
  const chatId = uuid(), taskId = uuid();
  let store = new RuntimeStore({root: directory, assetKey: KEY});
  store.executions.admitTask({taskId, originKind: 'chat', originKey: 'chat:rec5:' + taskId, chatId, task: taskRecord(taskId)});
  store.executions.cancelTask(taskId, {expectedRevision: 1, reason: 'User revoked before restart'});
  seedRuntimeSession(store, {chatId, taskId, taskStatus: 'cancelled'});
  store.close();
  store = new RuntimeStore({root: directory, assetKey: KEY});
  const row = store.executions.taskRow(taskId);
  assert.equal(row.status, 'cancelled');
  assert.equal(row.wait_reason, 'User revoked before restart');
  store.close();
});