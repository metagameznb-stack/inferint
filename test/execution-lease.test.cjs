'use strict';
// UA-T04 stage 4b: execution admission leases. Pins that starting a runtime
// execution holds a durable model_endpoint lease for its owner (chat id),
// that cancellation and shutdown release it, and that a crashed owner's stale
// lease is reclaimable once its epoch is confirmed dead.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const {RuntimeExecutionService} = require('../src/runtime/execution-service.cjs');
const KEY = '7'.repeat(64);

function fixture(t, host) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-exec-lease-'));
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  const chatId = crypto.randomUUID();
  const chat = {id: chatId, connectionId: 'conn-1', model: 'model-1', messages: []};
  const config = {mode: 'chat', text: 'hello', trackTask: false, action: 'send', connectionId: 'conn-1', model: 'model-1'};
  const bytes = Buffer.from(JSON.stringify({chat, config}));
  const asset = store.assets.begin({ownerId: 'execution-input', audienceId: 'local-owner', mime: 'application/json', bytes: bytes.length, sourceRef: 'exec-lease-test'});
  store.assets.write({id: asset.id, sequence: 0, data: bytes.toString('base64')});
  store.assets.publish(asset.id);
  const events = [];
  const service = new RuntimeExecutionService({runtime: store, notify: e => events.push(e), host: host || (async () => { throw Error('host unavailable'); })});
  t.after(async () => { try { await service.close(); } catch {} store.close(); try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} });
  return {store, service, chatId, assetId: asset.id, events};
}
const leaseKey = chatId => 'runtime-execution:' + chatId;

test('starting an execution holds its admission lease; failure releases it', async t => {
  const {store, service, chatId, assetId} = fixture(t);
  const meta = service.start({assetId, expectedRevision: 0});
  assert.equal(meta.chat_id, chatId);
  const held = store.leases.status().filter(l => l.resource_key === leaseKey(chatId));
  assert.equal(held.length, 1, 'exactly one held lease for the execution');
  assert.equal(held[0].owner, chatId);
  assert.equal(held[0].kind, 'model_endpoint');
  assert.equal(held[0].epoch, meta.epoch);
  await service.active.get(chatId).done;
  assert.equal(store.leases.held('model_endpoint', leaseKey(chatId)), null, 'lease released when execution ends');
});

test('cancellation aborts the run and releases the lease', async t => {
  const hanging = (request, signal) => new Promise((resolve, reject) => {
    const abort = () => reject(Error('aborted'));
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, {once: true});
  });
  const {store, service, chatId, assetId, events} = fixture(t, hanging);
  const meta = service.start({assetId, expectedRevision: 0});
  const done = service.active.get(chatId).done;
  assert.equal(store.leases.held('model_endpoint', leaseKey(chatId))?.owner, chatId);
  const stopping = service.stop({chatId, epoch: meta.epoch, cause: 'cancelled'});
  assert.equal(stopping.stopping, true);
  await done;
  assert.equal(store.leases.held('model_endpoint', leaseKey(chatId)), null, 'cancellation released the lease');
  assert.ok(events.some(e => e.type === 'execution-stopped' && e.chatId === chatId));
});

test('pre-run failure clears the heartbeat, releases leases, frees the slot and drains', async t => {
  const {store, service, chatId, assetId, events} = fixture(t);
  const handles = [], cleared = new Set();
  const realSet = global.setInterval, realClear = global.clearInterval;
  global.setInterval = (...a) => {const h = realSet(...a); handles.push(h); return h;};
  global.clearInterval = (h) => {cleared.add(h); return realClear(h);};
  t.after(() => {global.setInterval = realSet; global.clearInterval = realClear;});
  // A setup failure before runObserved's own try/finally must clean up exactly
  // like the normal finally: heartbeat cleared, leases released, slot freed.
  service.run = () => {throw Error('setup failure before checkpoint');};
  const before = handles.length;
  service.start({assetId, expectedRevision: 0});
  await service.active.get(chatId).done;
  assert.equal(store.leases.held('model_endpoint', leaseKey(chatId)), null, 'pre-run failure released the lease');
  assert.equal(service.active.has(chatId), false, 'pre-run failure freed the slot');
  assert.ok(events.some(e => e.type === 'execution-stopped' && /before its checkpoint/.test(e.failure || '')), 'stop event surfaced');
  assert.ok(handles.length > before, 'heartbeat timer was armed during admission');
  assert.ok(handles.slice(before).every(h => cleared.has(h)), 'heartbeat timer cleared on pre-run failure');
});

test('shutdown releases every active lease and stale dead-epoch leases reclaim', async t => {
  const hanging = (request, signal) => new Promise((resolve, reject) => {
    const abort = () => reject(Error('aborted'));
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort, {once: true});
  });
  const {store, service, chatId, assetId} = fixture(t, hanging);
  service.start({assetId, expectedRevision: 0});
  assert.ok(store.leases.held('model_endpoint', leaseKey(chatId)));
  await service.close();
  assert.equal(store.leases.held('model_endpoint', leaseKey(chatId)), null, 'close released the lease');
  // A crashed owner's stale lease: reclaimable only with confirmed death.
  store.leases.acquire({kind: 'model_endpoint', resourceKey: 'runtime-execution:ghost', owner: 'ghost-chat', epoch: 'dead-epoch', now: Date.now() - 300000});
  assert.equal(store.leases.reclaimDead({now: Date.now()}).reclaimed.length, 0, 'unconfirmed aliveness reclaims nothing');
  const reclaimed = store.leases.reclaimDead({now: Date.now(), aliveEpochs: new Set()});
  assert.equal(reclaimed.reclaimed.length, 1);
  assert.equal(reclaimed.reclaimed[0].owner, 'ghost-chat');
});