'use strict';
// Enforces the secrets policy indirection contract (docs/secrets-policy.md):
// a secret is returned ONLY via get(); enumeration, listings and the persisted
// vault file never contain the plaintext. No real OS keystore is needed — a
// mock backend simulates opaque ciphertext handles.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {SecretVault,SCHEMA}=require('../src/storage/secret-vault.cjs');

function mockStorage(){
  const store=new Map();let n=0;
  return {
    encryptString(value){const handle=Buffer.from('opaque-handle-'+(++n));store.set(handle.toString(),value);return handle;},
    decryptString(buf){return store.get(Buffer.isBuffer(buf)?buf.toString():buf);},
  };
}
function vault(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-vault-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  return new SecretVault({storage:mockStorage(),file:path.join(root,'vault.json')});
}

test('a secret is returned only through get() and never through enumeration',t=>{
  const v=vault(t);const SECRET='***';
  v.put('connection:alpha',SECRET);
  assert.equal(v.get('connection:alpha'),SECRET);
  assert.equal(v.has('connection:alpha'),true);
  // enumeration returns names only
  assert.deepEqual(v.aliases(),['connection:alpha']);
  assert.equal(JSON.stringify(v.aliases()).includes(SECRET),false,'aliases() must never expose the value');
  // the persisted vault file holds ciphertext handles, never plaintext
  const raw=fs.readFileSync(v.file,'utf8');
  assert.equal(raw.includes(SECRET),false,'persisted vault must not contain the plaintext secret');
  assert.ok(JSON.parse(raw).schema===SCHEMA);
});

test('a missing alias resolves to null and remove() erases the entry',t=>{
  const v=vault(t);
  assert.equal(v.get('connection:missing'),null);
  v.put('connection:beta','another-secret');
  assert.equal(v.has('connection:beta'),true);
  v.remove('connection:beta');
  assert.equal(v.has('connection:beta'),false);
  assert.equal(v.get('connection:beta'),null);
  assert.deepEqual(v.aliases(),[]);
});

test('aliases are non-secret kind:id identifiers and invalid ones are rejected',t=>{
  assert.equal(SecretVault.alias('connection','abc-123'),'connection:abc-123');
  assert.throws(()=>SecretVault.alias('','x'),/alias/i);
  assert.throws(()=>SecretVault.alias('connection',''),/alias/i);
  const v=vault(t);
  assert.throws(()=>v.put('','secret'),/alias/i);
  assert.throws(()=>v.put('connection:alpha',''),/value/i);
});

test('the vault refuses a non-OS-protected backend and survives reload',t=>{
  assert.throws(()=>new SecretVault({storage:{},file:'/tmp/x.json'}),/OS-protected/);
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-vault2-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const file=path.join(root,'vault.json');
  const a=new SecretVault({storage:mockStorage(),file});a.put('speech:profile-1','s3cret-value');
  const b=new SecretVault({storage:mockStorage(),file});
  // a fresh instance re-reads the same ciphertext file; aliases persist
  assert.deepEqual(b.aliases(),['speech:profile-1']);
});