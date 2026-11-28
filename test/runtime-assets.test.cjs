'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const {CapabilityRuntime} = require('../src/runtime/client.cjs');
const {assetKey} = require('../src/runtime/vault.cjs');
const {inputEnvelope} = require('../src/runtime/contracts.cjs');
function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-assets-'));
  const store = new RuntimeStore({root, ...options}); t.after(() => {store.close(); fs.rmSync(root, {recursive: true, force: true});}); return {root, store};
}
const manifest = bytes => ({ownerId: 'local-owner', audienceId: 'private', sourceRef: 'source:fixture', mime: 'text/plain', bytes});
test('encrypted chunked assets authenticate bytes, sequence and audience without storing plaintext', t => {
  const {store, root} = fixture(t, {assetKey: crypto.randomBytes(32).toString('hex')}), text = Buffer.from('PRIVATE_ASSET_CONTENT_92 café');
  const upload = store.assets.begin(manifest(text.length));
  assert.throws(() => store.assets.write({id: upload.id, sequence: 1, data: text.toString('base64')}), /sequence/);
  store.assets.write({id: upload.id, sequence: 0, data: text.toString('base64')});
  const saved = store.assets.publish(upload.id), file = path.join(root, 'assets', 'objects', upload.id + '.sealed');
  assert.equal(saved.sha256, crypto.createHash('sha256').update(text).digest('hex'));
  assert.equal(fs.readFileSync(file).includes(text), false);
  assert.throws(() => store.assets.read({id: saved.id, ownerId: 'local-owner', audienceId: 'group', sequence: 0}), /audience denied/);
  const output = store.assets.read({id: saved.id, ownerId: 'local-owner', audienceId: 'private', sequence: 0});
  assert.deepEqual(Buffer.from(output.data, 'base64'), text);
  const bytes = fs.readFileSync(file); bytes[bytes.length - 1] ^= 1; fs.writeFileSync(file, bytes);
  assert.throws(() => store.assets.read({id: saved.id, ownerId: 'local-owner', audienceId: 'private', sequence: 0}), /authenticate/);
});
test('asset limits, cancellation and missing protected key fail closed', t => {
  const {store} = fixture(t);
  assert.equal(store.status().assets.available, false);
  assert.throws(() => store.assets.begin(manifest(10)), /plaintext asset fallback is disabled/);
  const protectedFixture = fixture(t, {assetKey: '1'.repeat(64)}), assets = protectedFixture.store.assets;
  assert.throws(() => assets.begin({...manifest(5), bytes: 26 * 1024 ** 2}), /budget exceeded/);
  const upload = assets.begin(manifest(5));
  assert.throws(() => assets.publish(upload.id), /incomplete/);
  assets.abort(upload.id);
  assert.equal(fs.readdirSync(path.join(protectedFixture.root, 'assets', 'staging')).length, 0);
  assert.throws(() => assets.write({id: upload.id, sequence: 0, data: 'aGVsbG8='}), /not found/);
});
test('real runtime streams bounded encrypted assets and preserves decryption across restart', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-assets-pipe-')), key = crypto.randomBytes(32).toString('hex');
  let client = new CapabilityRuntime({root, assetKey: key}); t.after(async () => { await client.close(); fs.rmSync(root, {recursive: true, force: true}); });
  await client.start();
  const data = crypto.randomBytes(90000), saved = await client.importAsset(manifest(data.length), [data]);
  await client.close(); client = new CapabilityRuntime({root, assetKey: key}); await client.start();
  const chunks = []; let sequence = 0;
  while (true) { const result = await client.call('assetRead', {id: saved.id, ownerId: 'local-owner', audienceId: 'private', sequence: sequence++}); chunks.push(Buffer.from(result.data, 'base64')); if (result.last) break; }
  assert.deepEqual(Buffer.concat(chunks), data);
});
test('vault refuses plaintext backends and does not overwrite an unreadable existing key', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-key-')); t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  assert.equal(assetKey(root, {isEncryptionAvailable: () => true, getSelectedStorageBackend: () => 'basic_text'}), null);
  const file = path.join(root, 'asset-key.json'); fs.writeFileSync(file, 'corrupt');
  assert.throws(() => assetKey(root, {isEncryptionAvailable: () => true}), /Unexpected token/);
  assert.equal(fs.readFileSync(file, 'utf8'), 'corrupt');
});
test('typed envelopes reject arbitrary paths, undeclared fields and malformed provenance', () => {
  const input = {id: crypto.randomUUID(), actorId: 'owner', authEvidenceRef: 'auth:local', conversationId: crypto.randomUUID(), sourceAdapter: 'desktop', sourceEventId: 'event:1', replyRouteId: 'local:1', receivedAt: Date.now(), parts: [{type: 'text', text: 'hello'}], provenanceRef: 'source:1', audienceId: 'private', policyRevision: 'a'.repeat(64), trustClass: 'local_user', correlationId: 'request:1'};
  assert.equal(inputEnvelope(input).parts[0].text, 'hello');
  assert.throws(() => inputEnvelope({...input, secret: 'do not accept'}), /fields/);
  assert.throws(() => inputEnvelope({...input, parts: [{type: 'assetRef', id: '../outside'}]}), /asset reference/);
  assert.throws(() => inputEnvelope({...input, authEvidenceRef: 'https://token.example/secret'}), /authority/);
});
