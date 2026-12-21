'use strict';
// UA-B01 stage 1: browser actions bound to canonical task steps. Pins:
// durable journal bindings, stale-observation refusal (re-observe, never
// act), auth handoff pausing with a typed gui_session wait, credentials
// never traveling through action payloads, recoverable session metadata and
// post-restart revalidation.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const {journal} = require('../src/observability/journal.cjs');
const {TaskBrowserBindings, validateObservation, validateAction} = require('../src/cowork/task-actions.cjs');
const KEY = 'd'.repeat(64);
const uuid = () => crypto.randomUUID();
const sha = (seed = 'x') => crypto.createHash('sha256').update(seed).digest('hex');

function fixture(t, status = 'active') {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-cowork-actions-'));
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  t.after(() => { store.close(); try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} });
  const taskId = uuid();
  store.executions.admitTask({taskId, originKind: 'cowork', originKey: 'cowork:' + uuid() + ':' + taskId, chatId: uuid(), task: {
    schema: 'harbor.task/1', id: taskId, objective: 'Browse a multi-page task',
    criteria: [{id: 'R001', label: 'pages handled', verified: false, evidence: null}],
    plan: [{id: 'P001', label: 'observe and act'}], constraints: [],
    limits: {maxRounds: 120, maxActions: 300, maxRecoveries: 3, repeatLimit: 3, noProgressLimit: 8},
    usage: {rounds: 0, actions: 0, recoveries: 0},
    progress: {generation: 0, noProgress: 0, repeat: 0, failureRepeat: 0, lastFailure: null, seen: [], trail: [], evidence: []},
    events: [], status, created: '2026-12-21T00:00:00.000Z', updated: '2026-12-21T00:00:00.000Z',
  }});
  const bindings = new TaskBrowserBindings({repo: store.executions, journal: journal(directory)});
  return {store, journal: journal(directory), bindings, taskId};
}
const observation = (overrides = {}) => ({sessionId: uuid(), tabId: uuid(), url: 'https://example.org/page', epoch: 0, fingerprint: sha('page-a'), ...overrides});

test('a bound action is a durable journal record on the task step', t => {
  const {journal, bindings, taskId} = fixture(t);
  const obs = observation();
  const {binding, wait} = bindings.bind({taskId, observation: obs, action: {type: 'click', target: 'element-1'}});
  assert.equal(wait, null);
  assert.equal(binding.taskId, taskId);
  assert.equal(binding.epoch, 0);
  assert.equal(binding.fingerprint, obs.fingerprint);
  const events = journal.events({kind: 'cowork.browser_action', limit: 10});
  assert.equal(events.length, 1);
  assert.equal(events[0].detail.taskId, taskId);
  assert.equal(bindings.lastBinding(taskId).action, 'click');
  assert.equal(journal.events({kind: 'cowork.session_metadata', limit: 10}).length, 1, 'recoverable session metadata persists');
});

test('a stale observation is refused — re-observe, never act on a stale element', t => {
  const {bindings, taskId} = fixture(t);
  bindings.bind({taskId, observation: observation({epoch: 0, fingerprint: sha('a')}), action: {type: 'click', target: 'e1'}});
  assert.throws(() => bindings.bind({taskId, observation: observation({epoch: 1, fingerprint: sha('b')}), action: {type: 'click', target: 'e2'}}), /Stale observation; re-observe/);
  // The SAME observation stays valid (no drift).
  const same = observation({epoch: 0, fingerprint: sha('a')});
  const r = bindings.bind({taskId, observation: same, action: {type: 'scroll', direction: 'down'}});
  assert.equal(r.binding.action, 'scroll');
});

test('an auth handoff pauses the task with a typed gui_session wait; non-running tasks are refused', t => {
  const {store, bindings, taskId} = fixture(t);
  const {wait} = bindings.bind({taskId, observation: observation(), action: {type: 'auth_handoff', note: 'Human sign-in required'}});
  assert.deepEqual(wait, {waitReason: 'gui_session'});
  const after = store.executions.readTask(taskId);
  assert.equal(after.row.status, 'blocked');
  assert.equal(after.row.wait_reason, 'gui_session');
  // The paused task accepts no further actions until an authorized wake.
  assert.throws(() => bindings.bind({taskId, observation: observation(), action: {type: 'click', target: 'e'}}), /running task step/);
  const planned = fixture(t, 'planned');
  assert.throws(() => planned.bindings.bind({taskId: planned.taskId, observation: observation(), action: {type: 'click', target: 'e'}}), /running task step/);
});

test('credentials never travel through browser action payloads', t => {
  const {bindings, taskId} = fixture(t);
  const obs = observation();
  assert.throws(() => bindings.bind({taskId, observation: obs, action: {type: 'type', target: 'pw', password: 'not-a-real-value'}}), /Credentials never/);
  assert.throws(() => bindings.bind({taskId, observation: observation({fingerprint: sha('b')}), action: {type: 'click', target: 'e', cookie: 'x'}}), /Credentials never/);
  assert.throws(() => validateAction({type: 'click', apiKey: 'not-a-real-value'}), /Credentials never/);
  assert.throws(() => validateAction({type: 'teleport'}), /Unsupported browser action/);
  assert.throws(() => validateObservation({...observation(), fingerprint: 'nope'}), /fingerprint/);
  assert.throws(() => validateObservation({...observation(), epoch: -1}), /navigation revision/);
});

test('revalidate checks the recorded session before any action after a restart', t => {
  const {bindings, taskId} = fixture(t);
  const obs = observation({sessionId: uuid(), tabId: uuid(), epoch: 3, fingerprint: sha('c')});
  bindings.bind({taskId, observation: obs, action: {type: 'click', target: 'e'}});
  assert.deepEqual(bindings.revalidate({taskId, observation: obs}), {revalidated: true});
  const drifted = bindings.revalidate({taskId, observation: {...obs, epoch: 4}});
  assert.equal(drifted.revalidated, false);
  assert.match(drifted.reason, /changed/);
  const newTab = bindings.revalidate({taskId, observation: {...obs, tabId: uuid()}});
  assert.equal(newTab.revalidated, false);
  assert.match(newTab.reason, /Session or tab changed/);
  const fresh = fixture(t);
  const noMeta = fresh.bindings.revalidate({taskId: fresh.taskId, observation: obs});
  assert.equal(noMeta.revalidated, false);
  assert.match(noMeta.reason, /No recorded session/);
});

test('invalid observations, actions and unknown tasks are refused', t => {
  const {bindings, taskId} = fixture(t);
  const obs = observation();
  assert.throws(() => bindings.bind({taskId: uuid(), observation: obs, action: {type: 'click', target: 'e'}}), /not found/i);
  assert.throws(() => bindings.bind({taskId, observation: {...obs, elements: Array.from({length: 201}, (_, i) => ({id: 'e' + i, role: 'button'}))}, action: {type: 'click', target: 'e'}}), /elements/);
  assert.throws(() => bindings.bind({taskId, observation: {...obs, sessionId: 'nope'}, action: {type: 'click', target: 'e'}}), /session identity/);
  assert.throws(() => validateAction({type: 'scroll', direction: 'sideways'}), /direction/);
});
