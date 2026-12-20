'use strict';
// UA-T04 stage 4a: durable admission leases. Pins: one held lease per
// (kind, resource), owner renewal vs conflict, fixed-order all-or-nothing
// acquisition with prefix rollback, heartbeat, death-confirmed reclaim
// (conservative when aliveness is unconfirmed), cancellation releasing every
// lease, and durability across restarts.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const {KIND_ORDER} = require('../src/runtime/leases.cjs');
const KEY = '7'.repeat(64);
function root(t) { const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-leases-')); t.after(() => { try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} }); return directory; }

test('a held lease admits one owner; same owner renews, others conflict', t => {
  const directory = root(t);
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  const acquire = {kind: 'model_endpoint', resourceKey: 'endpoint://local', owner: 'chat-1', epoch: 'epoch-1'};
  const first = store.leases.acquire(acquire);
  assert.equal(first.acquired, true);
  const renewed = store.leases.acquire({...acquire, now: first.acquired + 1000});
  assert.equal(renewed.renewed, true, 'same owner+epoch renews instead of conflicting');
  const conflict = store.leases.acquire({...acquire, owner: 'chat-2', epoch: 'epoch-2'});
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.holder.owner, 'chat-1');
  assert.throws(() => store.leases.acquire({kind: 'quantum_flux', resourceKey: 'x', owner: 'o', epoch: 'e'}), /Unknown resource kind/);
  store.close();
});

test('multi-resource admission acquires in canonical order and rolls back on conflict', t => {
  const directory = root(t);
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  // Occupy the loaded_model slot with another owner.
  store.leases.acquire({kind: 'loaded_model', resourceKey: 'model://qwen', owner: 'other', epoch: 'e-other'});
  // Request endpoints + model: canonical order puts endpoint first, model second.
  const result = store.leases.acquireAll(
    [
      {kind: 'loaded_model', resourceKey: 'model://qwen'},
      {kind: 'model_endpoint', resourceKey: 'endpoint://local'},
    ],
    {owner: 'chat-1', epoch: 'epoch-1'},
  );
  assert.equal(result.conflict, true);
  assert.equal(result.kind, 'loaded_model', 'conflict reported at the blocking resource');
  // The endpoint acquired before the conflict was rolled back.
  assert.equal(store.leases.held('model_endpoint', 'endpoint://local'), null);
  // A clean request acquires everything in canonical order.
  const ok = store.leases.acquireAll(
    [
      {kind: 'device_memory', resourceKey: 'gpu:0'},
      {kind: 'model_endpoint', resourceKey: 'endpoint://remote'},
      {kind: 'desktop_target', resourceKey: 'desktop:primary'},
    ],
    {owner: 'chat-2', epoch: 'epoch-2'},
  );
  assert.equal(ok.acquired, true);
  assert.deepEqual(ok.resources.map(r => r.kind), ['desktop_target', 'model_endpoint', 'device_memory'], 'canonical order');
  assert.ok(KIND_ORDER.indexOf('desktop_target') < KIND_ORDER.indexOf('model_endpoint'));
  store.close();
});

test('stale leases are reclaimed only after the owner epoch is confirmed dead', t => {
  const directory = root(t);
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  const old = Date.now() - 300000;
  store.leases.acquire({kind: 'loaded_model', resourceKey: 'model://a', owner: 'chat-1', epoch: 'dead-epoch', now: old});
  store.leases.acquire({kind: 'loaded_model', resourceKey: 'model://b', owner: 'chat-2', epoch: 'live-epoch', now: old});
  // Unconfirmed aliveness: nothing is reclaimed (conservative default).
  assert.equal(store.leases.reclaimDead({now: Date.now()}).reclaimed.length, 0);
  // Confirmed death set: only the dead epoch's lease goes.
  const reclaimed = store.leases.reclaimDead({now: Date.now(), aliveEpochs: new Set(['live-epoch'])});
  assert.equal(reclaimed.reclaimed.length, 1);
  assert.equal(reclaimed.reclaimed[0].owner, 'chat-1');
  assert.equal(store.leases.held('loaded_model', 'model://a'), null);
  assert.ok(store.leases.held('loaded_model', 'model://b'), 'live owner untouched');
  // Heartbeat keeps a lease alive past the TTL.
  store.leases.heartbeat({kind: 'loaded_model', resourceKey: 'model://b', owner: 'chat-2', epoch: 'live-epoch', now: Date.now()});
  assert.equal(store.leases.reclaimDead({now: Date.now(), aliveEpochs: new Set()}).reclaimed.length, 0);
  store.close();
});

test('cancellation releases every lease the owner holds', t => {
  const directory = root(t);
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  store.leases.acquire({kind: 'model_endpoint', resourceKey: 'endpoint://local', owner: 'chat-1', epoch: 'e1'});
  store.leases.acquire({kind: 'loaded_model', resourceKey: 'model://qwen', owner: 'chat-1', epoch: 'e1'});
  store.leases.acquire({kind: 'loaded_model', resourceKey: 'model://other', owner: 'chat-2', epoch: 'e2'});
  const released = store.leases.releaseOwner({owner: 'chat-1'});
  assert.equal(released.released, 2);
  assert.equal(store.leases.held('model_endpoint', 'endpoint://local'), null);
  assert.ok(store.leases.held('loaded_model', 'model://other'), 'other owners unaffected');
  store.close();
});

test('leases survive restart and stale ones become reclaimable', t => {
  const directory = root(t);
  const old = Date.now() - 300000;
  let store = new RuntimeStore({root: directory, assetKey: KEY});
  store.leases.acquire({kind: 'desktop_target', resourceKey: 'desktop:primary', owner: 'chat-1', epoch: 'gone', now: old});
  store.close();
  store = new RuntimeStore({root: directory, assetKey: KEY});
  assert.ok(store.leases.held('desktop_target', 'desktop:primary'), 'held lease survives restart');
  const reclaimed = store.leases.reclaimDead({now: Date.now(), aliveEpochs: new Set()});
  assert.equal(reclaimed.reclaimed.length, 1);
  store.close();
});