'use strict';
// UA-T04 stage 4c-1: release-on-typed-wait. A typed wait must not hold an
// inference slot: the service releases the owner's admission leases and stops
// the heartbeat AT the wait transition; the execution's finally release stays
// as an idempotent safety net.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const {RuntimeExecutionService} = require('../src/runtime/execution-service.cjs');
const KEY = '7'.repeat(64);

function fixture(t, host) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-typed-wait-'));
  const store = new RuntimeStore({root: directory, assetKey: KEY});
  const chatId = crypto.randomUUID();
  const chat = {id: chatId, connectionId: 'conn-1', model: 'model-1', messages: []};
  const config = {mode: 'chat', text: 'hello', trackTask: false, action: 'send', connectionId: 'conn-1', model: 'model-1'};
  const bytes = Buffer.from(JSON.stringify({chat, config}));
  const asset = store.assets.begin({ownerId: 'execution-input', audienceId: 'local-owner', mime: 'application/json', bytes: bytes.length, sourceRef: 'typed-wait-test'});
  store.assets.write({id: asset.id, sequence: 0, data: bytes.toString('base64')});
  store.assets.publish(asset.id);
  const service = new RuntimeExecutionService({runtime: store, notify: () => {}, host: host || (async () => { throw Error('host unavailable'); })});
  t.after(async () => { try { await service.close(); } catch {} store.close(); try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} });
  return {store, service, chatId, assetId: asset.id};
}
const leaseKey = chatId => 'runtime-execution:' + chatId;
const hanging = (request, signal) => new Promise((resolve, reject) => {
  const abort = () => reject(Error('aborted'));
  if (signal.aborted) return abort();
  signal.addEventListener('abort', abort, {once: true});
});

test('a typed wait releases the lease while the execution is still active; double wait is idempotent; stop settles cleanly', async t => {
  const {store, service, chatId, assetId} = fixture(t, hanging);
  const meta = service.start({assetId, expectedRevision: 0});
  assert.equal(store.leases.held('model_endpoint', leaseKey(chatId))?.owner, chatId);
  const first = service.wait(chatId);
  assert.deepEqual(first, {waiting: true, chatId});
  assert.equal(store.leases.held('model_endpoint', leaseKey(chatId)), null, 'the wait transition released the lease');
  assert.ok(service.active.get(chatId), 'the execution is still active during the wait');
  const second = service.wait(chatId);
  assert.deepEqual(second, {waiting: true, chatId}, 'double wait is idempotent');
  assert.equal(store.leases.held('model_endpoint', leaseKey(chatId)), null);
  const stopping = service.stop({chatId, epoch: meta.epoch, cause: 'cancelled'});
  assert.equal(stopping.stopping, true);
  await service.active.get(chatId).done;
  assert.equal(store.leases.held('model_endpoint', leaseKey(chatId)), null, 'the finally release stays safe after a wait release');
  assert.equal(service.active.get(chatId), undefined);
});

test('wait after the execution ended is a no-op, not an error', async t => {
  const {service, chatId, assetId} = fixture(t);
  assert.deepEqual(service.wait(chatId), {waiting: false}, 'unknown chat never throws');
  const meta = service.start({assetId, expectedRevision: 0});
  await service.active.get(chatId).done;
  assert.equal(service.active.get(chatId), undefined);
  assert.deepEqual(service.wait(meta.chat_id), {waiting: false}, 'an ended execution has nothing to release');
});

test('runObserved wires every blocked transition to the typed-wait release (drift guard)', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/runtime/execution-service.cjs'), 'utf8');
  assert.match(source, /const baseBlock = tasks\.block\.bind\(tasks\);/, 'the block chokepoint is wrapped');
  assert.match(source, /tasks\.block = \(task, reason, kind\) => \{ const result = baseBlock\(task, reason, kind\); this\.wait\(chatId\); return result; \};/, 'the wrapper releases at the transition itself');
  assert.match(source, /clearInterval\(entry\.heartbeat\); this\.releaseLeases\(chatId\);/, 'the finally release stays as the safety net');
});