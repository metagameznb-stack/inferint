'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');
const {RuntimeStore} = require('../src/runtime/store.cjs'), {CapabilityControls} = require('../src/runtime/controls.cjs');
const {digest} = require('../src/runtime/queue.cjs');
const KEY = '7'.repeat(64), destination = {actorId: 'local-owner', audienceId: 'private', routeId: 'preview'};
const request = {name: 'fixture_read', args: {query: 'PRIVATE_REQUEST_6281'}};
function root(t) { const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-queue-')); t.resources = []; t.after(async () => { for (const cleanup of t.resources) await cleanup(); fs.rmSync(directory, {recursive: true, force: true}); }); return directory; }
function fixture(t, options = {}) { const directory = root(t); let clock = 1000; const store = new RuntimeStore({root: directory, assetKey: KEY, now: () => clock, ...options}); t.resources.push(() => store.close()); enable(store); return {store, directory, advance: ms => { clock += ms; }}; }
function enable(store) { const row = store.status().features.find(f => f.id === 'web'); store.configure({feature: 'web', provider: 'legacy.strata', enabled: true, expectedRevision: row.revision}); }
function put(store, extra = {}) { return store.queue.put({sourceKey: 'event-1', feature: 'web', provider: 'legacy.strata', revision: store.revision('web'), effect: 'send', request, route: destination, ...extra}); }
function claim(store, job) { return store.queue.claim({id: job.id, route: destination, revision: store.revision('web')}); }
function result(store, job, attempt, value = {answer: 'PRIVATE_RESULT_9142'}) { return store.queue.result({id: job.id, route: destination, token: attempt.token, result: {kind: 'inline', value}, format: 'json'}); }

test('uncertain tool effects block new and already queued conversation actions until verified reconciliation',t=>{
 const {store}=fixture(t),a=crypto.randomUUID(),b=crypto.randomUUID(),ra={...destination,routeId:'conversation',chatId:a},rb={...destination,routeId:'conversation',chatId:b};const first=put(store,{sourceKey:'one',route:ra}),queued=put(store,{sourceKey:'two',route:ra});const c=store.queue.claim({id:first.id,route:ra,revision:store.revision('web')});store.queue.fail({id:first.id,route:ra,token:c.token,state:'outcome_unknown'});
 assert.throws(()=>put(store,{sourceKey:'three',route:ra}),/Review unresolved/);assert.throws(()=>store.queue.claim({id:queued.id,route:ra,revision:store.revision('web')}),/Review unresolved/);assert.doesNotThrow(()=>put(store,{sourceKey:'other',route:rb}));assert.equal(store.queue.recovery(a).blocked,true);assert.equal(store.queue.recovery(b).blocked,false);assert.equal(JSON.stringify(store.status().recovery).includes('PRIVATE_REQUEST'),false);
 const job=store.job(first.id);store.reconcile({id:first.id,expectedUpdated:job.updated,outcome:'completed',note:'Verified the external effect completed exactly once.'});assert.doesNotThrow(()=>store.queue.claim({id:queued.id,route:ra,revision:store.revision('web')}));
});
test('uncertain reply delivery is reviewed without replay or changing the completed remote operation',t=>{
 const {store,advance}=fixture(t),job=put(store),out=result(store,job,claim(store,job));store.queue.take({jobId:job.id,route:destination,claim:true});advance(60001);let item=store.queue.recovery().items.find(x=>x.kind==='delivery');assert.ok(item);assert.throws(()=>store.queue.discardOutput({id:out.id,expectedUpdated:item.updated-1,note:'Verified the result and its external effects.'}),/changed/);assert.throws(()=>store.queue.discardOutput({id:out.id,expectedUpdated:item.updated,note:'unknown'}),/verification note/);assert.equal(store.queue.discardOutput({id:out.id,expectedUpdated:item.updated,note:'Inspected saved conversation and external state; discard delivery.'}).remoteOperationUnchanged,true);assert.equal(store.job(job.id).state,'completed');assert.equal(store.queue.recovery().blocked,false);assert.throws(()=>store.queue.discardOutput({id:out.id,expectedUpdated:item.updated,note:'Inspected saved conversation and external state.'}),/changed/);
});

test('queue acceptance stores encrypted request bodies and rejects conflicting duplicate events', t => {
  const {store, directory} = fixture(t), job = put(store);
  assert.equal(put(store).id, job.id); assert.equal(put(store).duplicate, true);
  assert.throws(() => put(store, {request: {name: request.name, args: {query: 'changed'}}}), /different queued content/);
  assert.deepEqual(store.queue.read({id: job.id, route: destination}).request, request);
  assert.throws(() => store.queue.read({id: job.id, route: {...destination, audienceId: 'public'}}), /route denied/);
  const attempt = claim(store, job), out = result(store, job, attempt);
  for (const file of fs.readdirSync(directory).filter(name => name.startsWith('runtime.sqlite'))) {
    const bytes = fs.readFileSync(path.join(directory, file));
    for (const secret of ['PRIVATE_REQUEST_6281', 'PRIVATE_RESULT_9142', attempt.token]) assert.equal(bytes.includes(Buffer.from(secret)), false);
  }
  assert.equal(out.state, 'ready');
  assert.equal(JSON.stringify(store.events()).includes('PRIVATE_'), false);
});

test('input acknowledgement and output preparation roll back as a unit on failed persistence', t => {
  const {store} = fixture(t);
  store.db.exec("CREATE TRIGGER reject_input BEFORE INSERT ON events WHEN NEW.kind='queue.input_accepted' BEGIN SELECT RAISE(ABORT,'fixture write failure'); END;");
  assert.throws(() => put(store), /fixture write failure/);
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM jobs').get().n, 0);
  assert.equal(store.db.prepare('SELECT count(*) AS n FROM queue_inbox').get().n, 0);
  store.db.exec('DROP TRIGGER reject_input'); const job = put(store), attempt = claim(store, job);
  store.db.exec("CREATE TRIGGER reject_result BEFORE INSERT ON events WHEN NEW.kind='queue.result_prepared' BEGIN SELECT RAISE(ABORT,'fixture output failure'); END;");
  assert.throws(() => result(store, job, attempt), /fixture output failure/);
  assert.equal(store.job(job.id).state, 'running'); assert.equal(store.db.prepare('SELECT count(*) AS n FROM queue_outbox').get().n, 0);
  store.db.exec('DROP TRIGGER reject_result'); result(store, job, attempt);
  assert.equal(store.job(job.id).state, 'completed');
});

test('expired worker claims fence late writes and never retry a possible remote effect', t => {
  const {store, advance} = fixture(t), job = put(store), old = claim(store, job);
  assert.throws(() => store.start(job.id), /fenced worker claim/);
  advance(60001);
  assert.throws(() => store.queue.renew({id: job.id, route: destination, token: old.token}), /stale/);
  assert.equal(store.job(job.id).state, 'outcome_unknown');
  assert.throws(() => result(store, job, old), /stale/);
  assert.throws(() => store.resume({id: job.id, revision: store.revision('web')}), /uncertain/);
  const read = put(store, {sourceKey: 'read-1', effect: 'read'}), first = claim(store, read); advance(60001); store.status();
  assert.equal(store.job(read.id).state, 'waiting_user');
  store.resume({id: read.id, revision: store.revision('web')}); const second = claim(store, read);
  assert.notEqual(first.token, second.token); assert.throws(() => result(store, read, first), /stale/); result(store, read, second);
});

test('delivery claims require exact audience, nonce and digest; acknowledgements are idempotent', t => {
  const {store, advance} = fixture(t), job = put(store); result(store, job, claim(store, job));
  const delivery = store.queue.take({jobId: job.id, route: destination, claim: true});
  assert.throws(() => store.queue.take({jobId: job.id, route: destination, claim: true}), /not ready/);
  assert.throws(() => store.queue.ack({id: delivery.id, route: {...destination, actorId: 'other'}, token: delivery.token, digest: delivery.digest}), /route denied/);
  assert.throws(() => store.queue.ack({id: delivery.id, route: destination, token: '0'.repeat(64), digest: delivery.digest}), /does not match/);
  advance(60001); store.status(); assert.equal(store.queue.summary().attention[0].state, 'uncertain');
  assert.equal(store.queue.ack({id: delivery.id, route: destination, token: delivery.token, digest: delivery.digest}).state, 'delivered');
  assert.equal(store.queue.ack({id: delivery.id, route: destination, token: delivery.token, digest: delivery.digest}).duplicate, true);
});

test('disable/replacement holds buffered replies and reauthorization cannot resend uncertain output', t => {
  const {store} = fixture(t), job = put(store); const out = result(store, job, claim(store, job));
  store.configure({feature: 'web', provider: 'legacy.strata', enabled: false, expectedRevision: store.revision('web')});
  assert.equal(store.queue.summary().attention[0].state, 'held');
  assert.throws(() => store.queue.take({jobId: job.id, route: destination, claim: true}), /not ready/);
  enable(store);
  store.queue.release({id: out.id, route: destination, revision: store.revision('web'), digest: digest({answer: 'PRIVATE_RESULT_9142'})});
  const delivery = store.queue.take({jobId: job.id, route: destination, claim: true});
  store.configure({feature: 'web', provider: 'legacy.strata', enabled: false, expectedRevision: store.revision('web')}); enable(store);
  assert.throws(() => store.queue.release({id: out.id, route: destination, revision: store.revision('web'), digest: delivery.digest}), /Only an undelivered/);
  assert.equal(store.queue.summary().attention[0].state, 'uncertain');
});

test('cancellation distinguishes unsent work from an in-flight external effect', t => {
  const {store} = fixture(t), queued = put(store);
  assert.equal(store.queue.cancel({id: queued.id, route: destination}).state, 'cancelled');
  assert.throws(() => claim(store, queued), /review/);
  const running = put(store, {sourceKey: 'second'}), attempt = claim(store, running);
  assert.equal(store.queue.cancel({id: running.id, route: destination}).state, 'outcome_unknown');
  assert.throws(() => result(store, running, attempt), /stale/);
});

test('missing/wrong protected keys and modified ciphertext fail closed without replacing data', t => {
  const directory = root(t); let store = new RuntimeStore({root: directory, assetKey: KEY}); enable(store); const job = put(store); store.close();
  store = new RuntimeStore({root: directory, assetKey: '8'.repeat(64)});
  assert.equal(store.queue.summary().available, false); assert.throws(() => put(store), /Protected queue key/); store.close();
  store = new RuntimeStore({root: directory, assetKey: KEY}); t.resources.push(() => store.close());
  assert.deepEqual(store.queue.read({id: job.id, route: destination}).request, request);
  store.db.prepare("UPDATE queue_inbox SET body='tampered' WHERE job_id=?").run(job.id);
  assert.throws(() => claim(store, job), /authentication/); assert.equal(store.job(job.id).state, 'queued');
});

test('schema v1 upgrades keep a checked backup and preserve existing queued operations', t => {
  const directory = root(t), old = new DatabaseSync(path.join(directory, 'runtime.sqlite'));
  old.exec(fs.readFileSync(path.join(__dirname, 'fixtures/runtime-v1.sql'), 'utf8'));
  const job = {id: crypto.randomUUID()};
  old.prepare('INSERT INTO jobs(id,source_key,feature,provider,revision,digest,effect,state,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?)').run(job.id, 'legacy', 'web', 'legacy.strata', 'old-revision', digest('legacy request'), 'read', 'queued', 1000, 1000); old.close();
  const store = new RuntimeStore({root: directory, assetKey: KEY}); t.resources.push(() => store.close());
  assert.equal(store.db.prepare('PRAGMA user_version').get().user_version, 7); assert.equal(store.job(job.id).state, 'queued');
  const backups = fs.readdirSync(directory).filter(name => name.startsWith('runtime.pre-queue-v1-')); assert.equal(backups.length, 1);
  const backup = new DatabaseSync(path.join(directory, backups[0]), {readOnly: true});
  try { assert.equal(backup.prepare('PRAGMA user_version').get().user_version, 1); assert.equal(backup.prepare('SELECT id FROM jobs').get().id, job.id); } finally { backup.close(); }
});

test('large provider replies cross real pipes through encrypted assets and require explicit delivery ack', async t => {
  const directory = root(t), controls = new CapabilityControls({root: directory, assetKey: KEY}); t.resources.push(() => controls.close());
  await controls.start(); await controls.configure({feature: 'web', enabled: true, provider: 'legacy.strata', expectedRevision: controls.feature('web').revision});
  const value = {answer: 'large café '.repeat(20000)}; let receipt, calls = 0;
  const reply = await controls.operation('web', 'legacy.strata', request, async saved => {calls++; assert.deepEqual(saved, request); return value;}, {sourceKey: 'one', effect: 'send', onDelivery: r => {receipt = r;}});
  assert.deepEqual(reply, value); assert.equal(calls, 1); assert.equal(controls.snapshot.queues.outputStates[0].state, 'claimed');
  assert.equal(controls.deliveryMarker(receipt, JSON.stringify(reply)).id, receipt.id);
  await controls.ackDelivery(receipt); assert.equal(controls.snapshot.queues.outputStates[0].state, 'delivered');
  await assert.rejects(controls.operation('web', 'legacy.strata', request, async () => {calls++; return value;}, {sourceKey: 'one', effect: 'send'}), /not ready/);
  assert.equal(calls, 1);
});

test('restart restores request bodies and saved results but never repeats a claimed delivery', async t => {
  const directory = root(t); let controls = new CapabilityControls({root: directory, assetKey: KEY}); t.resources.push(() => controls.close());
  await controls.start(); await controls.configure({feature: 'web', enabled: true, provider: 'legacy.strata', expectedRevision: controls.feature('web').revision});
  let receipt, calls = 0; const value = {answer: 42};
  await controls.operation('web', 'legacy.strata', request, async () => {calls++; return value;}, {effect: 'send', sourceKey: 'restart', onDelivery: r => {receipt = r;}});
  await controls.close(); controls = new CapabilityControls({root: directory, assetKey: KEY}); await controls.start();
  assert.deepEqual((await controls.client.call('queueRead', {id: receipt.jobId, route: destination})).request, request);
  assert.equal(controls.snapshot.queues.attention[0].state, 'uncertain');
  await assert.rejects(controls.operation('web', 'legacy.strata', request, async () => {calls++; return value;}, {effect: 'send', sourceKey: 'restart'}), /not ready/); assert.equal(calls, 1);
});

test('only matching durable conversation messages adopt delivery after the desktop dies before acknowledgement', async t => {
  const directory = root(t); let controls = new CapabilityControls({root: directory, assetKey: KEY}); t.resources.push(() => controls.close());
  await controls.start(); await controls.configure({feature: 'web', enabled: true, provider: 'legacy.strata', expectedRevision: controls.feature('web').revision});
  const chatId = crypto.randomUUID(), callId = 'call-1', route = {...destination, routeId: 'conversation', chatId, callId}; let receipt;
  const value = await controls.operation('web', 'legacy.strata', request, async () => ({answer: 42}), {effect: 'send', destination: route, onDelivery: r => {receipt = r;}});
  const message = {id: crypto.randomUUID(), role: 'tool', tool_call_id: callId, status: 'complete', content: JSON.stringify(value), runtimeDelivery: controls.deliveryMarker(receipt, JSON.stringify(value))};
  assert.equal(JSON.stringify(message).includes(receipt.token), false);
  await controls.close(); controls = new CapabilityControls({root: directory, assetKey: KEY}); await controls.start();
  assert.equal((await controls.adoptMessages([{id: crypto.randomUUID(), messages: [message]}])).adopted, 0);
  assert.equal((await controls.adoptMessages([{id: chatId, messages: [{...message, content: '{"answer":0}'}]}])).adopted, 0);
  assert.equal((await controls.adoptMessages([{id: chatId, messages: [message]}])).adopted, 1);
  assert.equal(controls.snapshot.queues.outputStates[0].state, 'delivered');
});

test('restoring an unchanged reviewed provider does not invent a delivery hold during startup', t => {
  const directory = root(t), provider = {id: 'connector.12345678-1234-1234-1234-123456789abc', label: 'Fixture', feature: 'web', network: 'public', implemented: true, kind: 'reviewed-connector', contractHash: digest('contract')};
  let store = new RuntimeStore({root: directory, assetKey: KEY}); store.registerProviders([provider]); store.configure({feature: 'web', enabled: true, provider: provider.id, expectedRevision: store.revision('web')});
  const job = put(store, {provider: provider.id}); result(store, job, claim(store, job)); store.close();
  store = new RuntimeStore({root: directory, assetKey: KEY}); t.resources.push(() => store.close());
  assert.throws(() => store.queue.take({jobId: job.id, route: destination, claim: true}), /provider_not_configured/);
  store.registerProviders([provider]); assert.equal(store.queue.summary().attention.length, 0);
  const output = store.queue.take({jobId: job.id, route: destination, claim: true}); const cursor = store.events().at(-1).seq;
  store.queue.ack({id: output.id, route: destination, digest: output.digest, token: output.token});
  assert.equal(store.events(cursor)[0].kind, 'queue.output_acknowledged');
});

test('authenticated queue metadata rejects provider/effect reassignment and output-format tampering', t => {
  const {store} = fixture(t), job = put(store);
  store.db.prepare("UPDATE jobs SET effect='read' WHERE id=?").run(job.id);
  assert.throws(() => claim(store, job), /identity changed/);
  store.db.prepare("UPDATE jobs SET effect='send' WHERE id=?").run(job.id); const out = result(store, job, claim(store, job));
  store.db.prepare("UPDATE queue_outbox SET format='text' WHERE id=?").run(out.id);
  assert.throws(() => store.queue.take({jobId: job.id, route: destination, claim: true}), /authentication/);
  assert.equal(store.db.prepare('SELECT state FROM queue_outbox WHERE id=?').get(out.id).state, 'ready');
});

test('a real runtime crash during an external call fences its late callback after restart', async t => {
  const directory = root(t); let controls = new CapabilityControls({root: directory, assetKey: KEY}); const old = controls; t.resources.push(() => old.close(), () => controls.close());
  await controls.start(); await controls.configure({feature: 'web', enabled: true, provider: 'legacy.strata', expectedRevision: controls.feature('web').revision});
  let release, started; const began = new Promise(resolve => {started = resolve;});
  const pending = controls.operation('web', 'legacy.strata', request, async () => {started(); return new Promise(resolve => {release = resolve;});}, {effect: 'send', sourceKey: 'crash'});
  const rejected = assert.rejects(pending, error => error.code === 'UNRESOLVED_TOOL'); await began;
  const jobId = (await controls.client.call('events', 0)).find(event => event.kind === 'queue.input_accepted').job_id;
  await new Promise(resolve => {controls.client.child.once('exit', resolve); controls.client.child.kill('SIGKILL');});
  controls = new CapabilityControls({root: directory, assetKey: KEY}); await controls.start();
  release({answer: 'late'}); await rejected;
  assert.equal((await controls.client.call('job', jobId)).state, 'outcome_unknown');
  assert.equal(controls.snapshot.queues.outputStates.length, 0);
});
