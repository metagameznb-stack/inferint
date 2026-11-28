'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), net = require('node:net');
const {RuntimeStore, hash} = require('../src/runtime/store.cjs');
const {CapabilityRuntime} = require('../src/runtime/client.cjs');
function directory(t) { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-runtime-')); t.runtimeResources = []; t.after(async () => { for (const close of t.runtimeResources) await close(); fs.rmSync(root, {recursive: true, force: true}); }); return root; }
function allow(store) { const row = store.status().features.find(f => f.id === 'web'); store.configure({feature: 'web', enabled: true, provider: 'legacy.strata', expectedRevision: row.revision}); return store.status().features.find(f => f.id === 'web'); }
function operation(row, source = 'event-1', effect = 'read') { return {feature: 'web', provider: row.provider, revision: row.revision, digest: hash(['fixture', source]), sourceKey: source, effect}; }

test('managed restrictions override user enable and provider selection without changing preferences', t => {
  const root = directory(t), store = new RuntimeStore({root, policy: {schema: 'inferint.environment-policy/1', localOnly: true}}); t.runtimeResources.push(() => store.close());
  assert.equal(store.status().features.length, 18);
  const row = store.status().features.find(f => f.id === 'web');
  assert.throws(() => store.configure({feature: 'web', enabled: true, provider: 'legacy.strata', expectedRevision: row.revision}), /network_denied/);
  assert.equal(store.preference('web').enabled, 0);
  assert.throws(() => store.configure({feature: 'web', enabled: true, provider: 'unregistered', expectedRevision: row.revision}), /not registered/);
  assert.throws(() => store.configure({feature: 'web', enabled: true, provider: 'web.public', expectedRevision: row.revision}), /network_denied/);
  assert.throws(() => store.configure({feature: 'web', enabled: true, provider: 'legacy.strata', expectedRevision: 'stale'}), /Settings changed/);
});

test('source dedupe, revocation and revision checks prevent stale dispatch or completion', t => {
  const store = new RuntimeStore({root: directory(t)}); t.runtimeResources.push(() => store.close());
  const row = allow(store), request = operation(row), job = store.enqueue(request);
  store.configure({feature: 'web', enabled: true, provider: row.provider, expectedRevision: row.revision});
  assert.equal(store.job(job.id).state, 'queued', 'Saving unchanged settings preserves queued authorization');
  assert.equal(store.revision('web'), row.revision);
  assert.equal(store.enqueue(request).id, job.id);
  assert.equal(store.enqueue(request).duplicate, true);
  assert.throws(() => store.enqueue({...request, digest: hash('changed')}), /different operation/);
  store.start(job.id);
  store.configure({feature: 'web', enabled: false, provider: row.provider, expectedRevision: row.revision});
  assert.equal(store.job(job.id).state, 'waiting_user');
  assert.throws(() => store.settle({id: job.id, state: 'completed', receipt: {code: 'ok'}}), /no longer running/);
  assert.throws(() => store.authorize({feature: 'web', provider: row.provider, revision: row.revision}), /disabled_by_user/);
  const next = allow(store);
  assert.notEqual(next.revision, row.revision);
  store.resume({id: job.id, revision: next.revision});
  store.start(job.id);
  store.settle({id: job.id, state: 'completed', receipt: {code: 'ok', evidenceId: 'snapshot:1'}});
  assert.equal(store.job(job.id).state, 'completed');
  assert.throws(() => store.start(job.id), /not queued/);
});

test('crash recovery pauses reads and holds possible side effects; unknown effects cannot resume', t => {
  const root = directory(t); let store = new RuntimeStore({root}); const row = allow(store);
  const read = store.enqueue(operation(row, 'read')), send = store.enqueue(operation(row, 'send', 'send'));
  store.start(read.id); store.start(send.id); store.close();
  store = new RuntimeStore({root}); t.runtimeResources.push(() => store.close());
  assert.equal(store.job(read.id).state, 'waiting_user');
  assert.equal(store.job(send.id).state, 'outcome_unknown');
  assert.throws(() => store.resume({id: send.id, revision: row.revision}), /uncertain effects/);
  assert.equal(store.status().attention.length, 2);
});

test('changed managed policy pauses previously queued jobs across process restart', t => {
  const root = directory(t); let store = new RuntimeStore({root}); const row = allow(store), job = store.enqueue(operation(row)); store.close();
  store = new RuntimeStore({root, policy: {schema: 'inferint.environment-policy/1', disabled: ['web']}}); t.runtimeResources.push(() => store.close());
  assert.equal(store.job(job.id).state, 'waiting_user');
  assert.equal(store.job(job.id).reason, 'environment_changed');
  assert.throws(() => store.resume({id: job.id, revision: store.revision('web')}), /disabled_by_environment/);
});

test('real process and local pipe reject forged authentication and preserve committed state across restart', async t => {
  const root = directory(t), client = new CapabilityRuntime({root}); t.runtimeResources.push(() => client.close());
  const initial = await client.start();
  assert.notEqual(initial.processId, process.pid);
  const row = initial.features.find(f => f.id === 'web');
  await client.call('configure', {feature: 'web', enabled: true, provider: 'legacy.strata', expectedRevision: row.revision});
  const rejected = await new Promise((resolve, reject) => { const socket = net.createConnection(client.endpoint); socket.on('connect', () => socket.end(JSON.stringify({token: 'é'.repeat(64), method: 'status'}) + '\n')); socket.on('data', () => reject(Error('Unauthenticated response'))); socket.on('close', resolve); socket.on('error', reject); });
  assert.equal(rejected, false);
  assert.equal((await client.call('status')).features.find(f => f.id === 'web').effective, true);
  await assert.rejects(client.call('__proto__'), /Unsupported runtime/);
  await client.close();
  const second = new CapabilityRuntime({root}); t.runtimeResources.push(() => second.close());
  assert.equal((await second.start()).features.find(f => f.id === 'web').enabled, true);
});

test('invalid managed policy fails closed instead of silently using unrestricted defaults', async t => {
  const root = directory(t), policyFile = path.join(root, 'policy.json'); fs.writeFileSync(policyFile, '{"schema":"typo"}');
  const client = new CapabilityRuntime({root: path.join(root, 'runtime'), policyFile}); t.runtimeResources.push(() => client.close());
  await assert.rejects(client.start(), /could not initialize/);
  await assert.rejects(client.call('status'), /unavailable/);
});

test('unknown remote outcomes require verified reconciliation without dispatch or plaintext notes', t => {
  const store = new RuntimeStore({root: directory(t)}); t.runtimeResources.push(() => store.close());
  const row = allow(store), job = store.enqueue(operation(row, 'remote-send', 'send')); store.start(job.id);
  store.configure({feature: 'web', enabled: false, provider: row.provider, expectedRevision: row.revision});
  const held = store.job(job.id); assert.equal(held.state, 'outcome_unknown');
  assert.throws(() => store.reconcile({id: job.id, expectedUpdated: held.updated, outcome: 'completed', note: 'guess'}), /specific review note/);
  const note = 'Inspected the remote record and verified the requested change completed.';
  store.reconcile({id: job.id, expectedUpdated: held.updated, outcome: 'completed', note});
  assert.equal(store.job(job.id).state, 'completed');
  assert.equal(JSON.stringify(store.events()).includes(note), false);
  assert.equal(store.status().attention.length, 0);
  assert.throws(() => store.start(job.id), /not queued/);
});

test('a second runtime cannot open and recover the active runtime database', async t => {
  const root = directory(t), first = new CapabilityRuntime({root}), second = new CapabilityRuntime({root});
  t.runtimeResources.push(() => first.close(), () => second.close());
  await first.start();
  const row = (await first.call('status')).features.find(f => f.id === 'web');
  await first.call('configure', {feature: 'web', provider: 'legacy.strata', enabled: true, expectedRevision: row.revision});
  const enabled = (await first.call('status')).features.find(f => f.id === 'web'), job = await first.call('enqueue', operation(enabled));
  await first.call('start', job.id);
  await assert.rejects(second.start(), /could not initialize/);
  assert.equal((await first.call('job', job.id)).state, 'running');
});
