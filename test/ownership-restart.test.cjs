'use strict';
// UA-T06 stage 3: restart reconciliation + explicit handoff visibility. Pins
// that a run claimed but never started (predecessor died between claim and
// executionStart) settles to interrupted on restart while planned work stays
// runnable; that startup reclaims only stale leases; that keyless stores skip
// claim settlement without breaking; and that the explicit handoff (owner
// runtime -> host via the proof-backed release) is visible in the consolidated
// ownership view.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const KEY = '7'.repeat(64);
const uuid = () => crypto.randomUUID();
function root(t) { const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-t06-restart-')); t.after(() => { try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} }); return directory; }
function taskRecord(id, over = {}) {
  return {
    schema: 'harbor.task/1', id,
    objective: 'Reconcile ownership across the restart',
    criteria: [{id: 'R001', label: 'claims settle safely', verified: false, evidence: null}],
    plan: [{id: 'P001', label: 'reconcile at startup'}],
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
const reconciledEvents = (instance) => instance.db.prepare("SELECT detail FROM events WHERE kind='runtime.ownership_reconciled' ORDER BY seq").all().map(r => JSON.parse(r.detail));

test('a claimed-but-unstarted run settles on restart; planned work stays runnable', t => {
  const directory = root(t);
  const chatId = uuid();
  let instance = new RuntimeStore({root: directory, assetKey: KEY});
  const claimed = admit(instance, chatId);
  instance.executions.acquireRun(claimed, {expectedRevision: 1, actor: 'automation:job-1:slot-1'});
  const planned = admit(instance);
  // The claim was recorded but the run never started: no session exists.
  assert.equal(instance.db.prepare('SELECT COUNT(*) n FROM execution_sessions').get().n, 0);
  instance.close();
  instance = new RuntimeStore({root: directory, assetKey: KEY});
  t.after(() => { try { instance.close(); } catch {} });
  const claimedRow = instance.executions.taskRow(claimed);
  assert.equal(claimedRow.status, 'interrupted', 'the unstarted claim settled on restart');
  assert.equal(instance.executions.taskRow(planned).status, 'planned', 'planned work stays runnable');
  const summary = reconciledEvents(instance).at(-1);
  assert.equal(summary.claimsSettled, 1);
  assert.equal(summary.schema, 'inferint.ownership-reconciled/1');
  // The claim record survives for audit.
  const claims = instance.db.prepare("SELECT detail FROM events WHERE kind='task.run_acquired'").all();
  assert.equal(claims.length, 1);
  // A second restart does not double-settle.
  instance.close();
  instance = new RuntimeStore({root: directory, assetKey: KEY});
  t.after(() => { try { instance.close(); } catch {} });
  assert.equal(instance.executions.taskRow(claimed).status, 'interrupted');
  assert.equal(reconciledEvents(instance).at(-1).claimsSettled, 0);
});

test('a task with a session is left to the recover() pass, not double-settled', t => {
  const directory = root(t);
  const chatId = uuid();
  let instance = new RuntimeStore({root: directory, assetKey: KEY});
  const taskId = admit(instance, chatId);
  instance.executions.acquireRun(taskId, {expectedRevision: 1, actor: 'automation:job-1:slot-1'});
  acquireSession(instance, chatId);
  instance.close();
  instance = new RuntimeStore({root: directory, assetKey: KEY});
  t.after(() => { try { instance.close(); } catch {} });
  // The session pass owns settlement here; reconciliation must skip it.
  assert.equal(reconciledEvents(instance).at(-1).claimsSettled, 0);
  const row = instance.executions.row(chatId);
  assert.equal(row.status, 'interrupted', 'the recover() pass settled the live session');
});

test('startup observes stale leases without reclaiming; explicit reclaim stays the authority', t => {
  const directory = root(t);
  let instance = new RuntimeStore({root: directory, assetKey: KEY});
  instance.leases.acquire({kind: 'model_endpoint', resourceKey: 'runtime-execution:ghost', owner: 'ghost-chat', epoch: 'dead-epoch', now: Date.now() - 300000});
  instance.leases.acquire({kind: 'model_endpoint', resourceKey: 'runtime-execution:live', owner: 'live-chat', epoch: 'live-epoch', now: Date.now()});
  instance.close();
  instance = new RuntimeStore({root: directory, assetKey: KEY});
  t.after(() => { try { instance.close(); } catch {} });
  // The pinned conservative contract: startup OBSERVES but never reclaims —
  // a desktop-owned lease can outlive a runtime restart.
  assert.ok(instance.leases.held('model_endpoint', 'runtime-execution:ghost'), 'stale lease survives restart');
  assert.equal(reconciledEvents(instance).at(-1).staleLeases, 1, 'startup reports the stale count');
  const reclaimed = instance.leases.reclaimDead({now: Date.now(), aliveEpochs: new Set()});
  assert.equal(reclaimed.reclaimed.length, 1, 'explicit death-confirmed reclaim still owns the action');
});

test('keyless stores skip claim settlement without breaking construction', t => {
  const directory = root(t);
  const instance = new RuntimeStore({root: directory});
  t.after(() => { try { instance.close(); } catch {} });
  const summary = reconciledEvents(instance).at(-1);
  assert.equal(summary.claimsSkipped, true);
  assert.equal(summary.claimsSettled, 0);
});

test('the explicit handoff is visible in the consolidated ownership view', t => {
  const instance = new RuntimeStore({root: root(t), assetKey: KEY});
  t.after(() => { try { instance.close(); } catch {} });
  const chatId = uuid();
  const meta = acquireSession(instance, chatId);
  // Settle the run to a final durable projection, then hand it off explicitly.
  const { value } = instance.executions.read(chatId);
  instance.executions.write(chatId, meta.epoch, 1, value, 'stopped');
  const view = instance.executions.openView(chatId);
  const receipt = {chatId, epoch: view.meta.epoch, revision: view.meta.revision, digest: view.meta.digest, proof: view.proof};
  instance.executions.mirrorAck(receipt);
  const handed = instance.ownership.conversation(chatId);
  assert.equal(handed.session.owner, 'runtime', 'still runtime-owned before release');
  instance.executions.release(receipt);
  const after = instance.ownership.conversation(chatId);
  assert.equal(after.session.owner, 'host', 'handoff flips ownership in the consolidated view');
  assert.equal(after.live, null);
  // Handoff receipts are proof-backed: a tampered digest cannot re-hand-off.
  assert.throws(() => instance.executions.release({...receipt, digest: 'a'.repeat(64)}), /does not match/);
});