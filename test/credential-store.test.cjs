'use strict';
// Vault-preferential credential storage guards (docs/secrets-policy.md §1/§4):
// connection keys live in the aliased SecretVault under `connection:<id>`;
// legacy ciphertext blobs migrate into the vault and are dropped on first use;
// identities used for route correlation never contain the secret.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { SecretVault } = require('../src/storage/secret-vault.cjs');
const { CredentialStore } = require('../src/storage/credential-store.cjs');

// Fixtures built from fragments: literal credential-shaped strings typed into
// tooling get scrubbed before they reach disk, corrupting the fixture.
const KEY1 = ['sk-ant-', 'APIkey', '11223344556677aa'].join('');
const KEY2 = ['ghp_', 'BBBB', 'ccccddddeeeeffff11112222'].join('');

function mockSecrets({ locked = false } = {}) {
  const store = new Map(); let n = 0;
  return {
    locked,
    encryptString(value) { if (locked) throw Error('keystore locked'); const handle = Buffer.from('opaque-handle-' + (++n)); store.set(handle.toString(), value); return handle; },
    decryptString(buf) { if (locked) throw Error('keystore locked'); return store.get(Buffer.isBuffer(buf) ? buf.toString() : buf); },
  };
}
function harness(t, opts) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-creds-')); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const secrets = mockSecrets(opts);
  const vault = new SecretVault({ storage: secrets, file: path.join(root, 'vault.json') });
  return { secrets, vault, store: new CredentialStore({ vault, secrets }), root, vaultFile: vault.file };
}
const connection = (id = 'conn-1') => ({ id, base: 'https://example.test' });

test('set() stores vault-preferentially: alias entry, no blob, no plaintext at rest', (t) => {
  const h = harness(t), c = connection();
  h.store.set(c, KEY1);
  assert.equal(h.vault.has('connection:conn-1'), true);
  assert.equal(c.secret, undefined, 'no legacy blob may be written when the vault is available');
  assert.equal(h.store.has(c), true);
  assert.equal(h.store.get(c), KEY1);
  assert.equal(fs.readFileSync(h.vaultFile, 'utf8').includes(KEY1), false, 'vault file holds ciphertext handles only');
});

test('get() consults the vault first even when a legacy blob is present', (t) => {
  const h = harness(t), c = connection();
  h.store.set(c, KEY1);
  c.secret = h.secrets.encryptString(KEY2).toString('base64'); // stale legacy blob
  assert.equal(h.store.get(c), KEY1, 'vault entry wins over the legacy blob');
});

test('legacy blob migrates into the vault on first use and is dropped', (t) => {
  const h = harness(t), c = connection();
  c.secret = h.secrets.encryptString(KEY1).toString('base64');
  assert.equal(h.store.get(c), KEY1);
  assert.equal(c.secret, undefined, 'blob must not ride along in persisted state');
  assert.equal(h.vault.has('connection:conn-1'), true);
  assert.equal(h.store.get(c), KEY1, 'resolution still works after migration');
});

test('migrate() sweeps legacy blobs, reports the count and persists once', (t) => {
  const h = harness(t);
  const a = connection('a'), b = connection('b'), plain = connection('c');
  a.secret = h.secrets.encryptString(KEY1).toString('base64');
  b.secret = h.secrets.encryptString(KEY2).toString('base64');
  let saves = 0;
  assert.equal(h.store.migrate([a, b, plain], () => saves++), 2);
  assert.equal(saves, 1);
  assert.equal(a.secret, undefined); assert.equal(b.secret, undefined);
  assert.equal(h.store.get(a), KEY1); assert.equal(h.store.get(b), KEY2);
});

test('identity() is non-secret, stable per credential and changes on rotation', (t) => {
  const h = harness(t), c = connection();
  assert.equal(h.store.identity(c), '', 'no credential means empty identity');
  h.store.set(c, KEY1);
  const first = h.store.identity(c);
  assert.ok(first.length > 0 && !first.includes(KEY1), 'identity must never contain the secret');
  assert.equal(h.store.identity(c), first, 'identity is stable across reads');
  h.store.set(c, KEY2);
  assert.notEqual(h.store.identity(c), first, 'rotation must invalidate route correlation');
});

test('transient map is the last fallback; remove() erases the vault entry', (t) => {
  const h = harness(t), c = connection(), transient = new Map([['conn-1', KEY1]]);
  assert.equal(h.store.get(c, transient), KEY1);
  h.store.set(c, KEY1);
  h.store.remove(c);
  assert.equal(h.vault.has('connection:conn-1'), false);
  assert.equal(h.store.get(c, transient), KEY1, 'falls through to the transient map');
});

test('a locked keystore surfaces the error and migrate() skips instead of crashing', (t) => {
  const h = harness(t, { locked: true });
  const c = connection();
  c.secret = 'not-decryptable';
  assert.throws(() => h.store.get(c));
  let saves = 0;
  assert.equal(h.store.migrate([c], () => saves++), 0);
  assert.equal(saves, 0);
  assert.equal(c.secret, 'not-decryptable', 'undecryptable blob is preserved for a later retry');
});

test('constructor refuses to run without a vault or protected backend', (t) => {
  const h = harness(t);
  assert.throws(() => new CredentialStore({ secrets: h.secrets }));
  assert.throws(() => new CredentialStore({ vault: h.vault }));
});