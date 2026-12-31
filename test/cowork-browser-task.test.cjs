'use strict';
// Item 12 stage 2: the task-bound co-work journey — a co-work browser serving
// an admitted cowork task. Pins: the co-work task record is a valid canonical
// task; every dispatched action is a journalled task-step binding; a drifted
// page state is refused until a re-observation updates the reference (the
// navigate → observe → act → re-observe → act journey); the recorded session
// revalidates after a restart; stopping drops the binding; unbound sessions
// never touch the bindings layer.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { RuntimeStore } = require('../src/runtime/store.cjs');
const { journal } = require('../src/observability/journal.cjs');
const { TaskBrowserBindings, coWorkTaskRecord } = require('../src/cowork/task-actions.cjs');
const { CoSession } = require('../src/cowork/session.cjs');
const KEY = 'd'.repeat(64);
const uuid = () => crypto.randomUUID();
const sha = (seed) => crypto.createHash('sha256').update(seed).digest('hex');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-cowork-task-'));
  const store = new RuntimeStore({ root: directory, assetKey: KEY });
  t.after(() => { store.close(); try { fs.rmSync(directory, { recursive: true, force: true }); } catch {} });
  const taskId = uuid();
  store.executions.admitTask({
    taskId, originKind: 'cowork', originKey: 'cowork:' + taskId + ':' + uuid(),
    chatId: null, task: coWorkTaskRecord({ taskId, objective: 'Browse a multi-page task' }),
  });
  const bindings = new TaskBrowserBindings({ repo: store.executions, journal: journal(directory) });
  return { store, journal: journal(directory), bindings, taskId };
}

// A two-page fake browser: observe returns the current page; perform advances.
function pageAdapter(pages) {
  const sid = uuid(), tid = uuid();
  let i = 0;
  return {
    sid, tid,
    async observe() {
      const p = pages[i];
      return { url: p.url, title: 'fixture', text: '', elements: [{ id: 'e1', role: 'button', label: 'Go' }], viewport: { width: 800, height: 600 }, png: Buffer.from('fixture pixels'), fingerprint: sha(p.url), sessionId: sid, tabId: tid, target: { kind: 'browser', epoch: p.epoch, url: p.url } };
    },
    async perform() { i = Math.min(i + 1, pages.length - 1); return null; },
    async close() {},
  };
}
const PAGES = [
  { url: 'https://a.example/one', epoch: 0 },
  { url: 'https://b.example/two', epoch: 1 },
];

test('the co-work task record is a valid canonical task and refuses bad input', (t) => {
  const { store, taskId } = fixture(t);
  const { row, value } = store.executions.readTask(taskId);
  assert.equal(row.origin_kind, 'cowork');
  assert.equal(row.status, 'active');
  assert.equal(value.task.schema, 'harbor.task/1');
  assert.throws(() => coWorkTaskRecord({ taskId: uuid(), objective: '  ' }), /objective/);
  assert.throws(() => coWorkTaskRecord({ taskId: 'nope', objective: 'x' }), /identity/);
});

test('a task-bound session journeys observe → act → re-observe → act with journalled bindings', async (t) => {
  const { bindings, taskId, journal } = fixture(t);
  const adapter = pageAdapter(PAGES);
  const co = new CoSession({ analyze: async () => { throw Error('analysis not needed'); } });
  t.after(() => co.stop());
  await co.start(adapter, 'browser');
  co.bindTask(taskId, bindings);
  co.preview({ type: 'click', target: 'e1' });
  const first = await co.apply({ id: co.pending.id });
  assert.equal(first.verified.actionDispatched, true);
  assert.equal(first.verified.observationChanged, true);
  // The dispatched action is a durable task-step binding in the journal.
  let events = journal.events({ kind: 'cowork.browser_action', limit: 10 });
  assert.equal(events.length, 1);
  assert.equal(events[0].detail.taskId, taskId);
  assert.equal(events[0].detail.action, 'click');
  // The post-action re-observation moved the reference: the next page's action binds.
  co.preview({ type: 'scroll', direction: 'down' });
  const second = await co.apply({ id: co.pending.id });
  assert.equal(second.verified.actionDispatched, true);
  events = journal.events({ kind: 'cowork.browser_action', limit: 10 });
  assert.equal(events.length, 2);
  assert.equal(bindings.lastBinding(taskId).action, 'scroll');
});

test('a drifted page state is refused until a re-observation updates the reference', (t) => {
  const { bindings, taskId } = fixture(t);
  const obs = (url, epoch, fp) => ({ sessionId: uuid(), tabId: uuid(), url, epoch, fingerprint: sha(fp) });
  bindings.observe({ taskId, observation: obs('https://a.example', 0, 'a') });
  assert.throws(() => bindings.bind({ taskId, observation: obs('https://b.example', 1, 'b'), action: { type: 'click', target: 'e1' } }), /Stale observation/);
  bindings.observe({ taskId, observation: obs('https://b.example', 1, 'b') });
  const r = bindings.bind({ taskId, observation: obs('https://b.example', 1, 'b'), action: { type: 'click', target: 'e1' } });
  assert.equal(r.binding.action, 'click');
});

test('after a restart the recorded session revalidates before any action', (t) => {
  const { bindings, taskId } = fixture(t);
  const sid = uuid(), tid = uuid();
  const o = { sessionId: sid, tabId: tid, url: 'https://a.example', epoch: 2, fingerprint: sha('c') };
  bindings.observe({ taskId, observation: o });
  assert.deepEqual(bindings.revalidate({ taskId, observation: o }), { revalidated: true });
  assert.equal(bindings.revalidate({ taskId, observation: { ...o, epoch: 3 } }).revalidated, false);
  assert.equal(bindings.revalidate({ taskId, observation: { ...o, tabId: uuid() } }).revalidated, false);
});

test('stopping the session drops the task binding', async (t) => {
  const { bindings, taskId } = fixture(t);
  const adapter = pageAdapter(PAGES);
  const co = new CoSession({ analyze: async () => ({ text: '{}', provider: {} }) });
  await co.start(adapter, 'browser');
  co.bindTask(taskId, bindings);
  assert.equal(co.state().taskBound, true);
  await co.stop();
  assert.equal(co.state().taskBound, false);
});

test('sessions without a task binding never call the bindings layer', async (t) => {
  const adapter = pageAdapter(PAGES);
  let calls = 0;
  const spy = { bind: () => { calls++; }, observe: () => { calls++; }, revalidate: () => { calls++; } };
  const co = new CoSession({ analyze: async () => ({ text: '{}', provider: {} }) });
  t.after(() => co.stop());
  await co.start(adapter, 'browser');
  co.preview({ type: 'click', target: 'e1' });
  const r = await co.apply({ id: co.pending.id });
  assert.equal(r.verified.actionDispatched, true);
  assert.equal(calls, 0);
});

test('a failed browser launch cancels the admitted task instead of orphaning it', async (t) => {
  const { registerCowork } = require('../src/cowork/desktop.cjs');
  const handlers = new Map(), calls = [];
  const ses = {
    setPermissionRequestHandler() {}, setPermissionCheckHandler() {}, setDevicePermissionHandler() {},
    on() {}, webRequest: { onBeforeRequest() {} },
    async clearStorageData() {}, async clearCache() {},
  };
  const wc = {
    setWindowOpenHandler() {}, on() {},
    loadURL: async () => { throw Error('launch failed'); },
  };
  class FakeWindow {
    constructor() { this.webContents = wc; }
    on() {} isDestroyed() { return false; } destroy() {} show() {} focus() {}
    async loadURL() { throw Error('launch failed'); }
  }
  const controls = {
    feature: () => ({ effective: true, revision: 1 }),
    authorize: async () => ({}),
    configure: async () => ({}),
    client: { call: async (method, p) => { calls.push({ method, p }); if (method === 'taskAdmit') return { revision: 1 }; return {}; } },
  };
  const desktop = registerCowork({
    handle: (n, fn) => handlers.set(n, fn), controls, window: () => ({}), push: () => {},
    BrowserWindow: FakeWindow, session: { fromPartition: () => ses },
  });
  t.after(() => desktop.close());
  await assert.rejects(
    handlers.get('cowork-browser-task-open')({ url: 'https://a.example/one', objective: 'Browse' }),
    /launch failed/,
  );
  const admit = calls.find((c) => c.method === 'taskAdmit');
  const cancel = calls.find((c) => c.method === 'taskCancel');
  assert.ok(admit, 'the task is admitted before the browser launches');
  assert.ok(cancel, 'the admitted task is cancelled when the browser failed to launch');
  assert.equal(cancel.p.expectedRevision, 1);
  assert.match(cancel.p.reason, /failed to open/);
});
