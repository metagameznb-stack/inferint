'use strict';
// Aliased secret vault — the single indirection layer for access secrets.
//
// Policy (docs/secrets-policy.md): a secret is stored OS-protected under a
// stable, NON-SECRET alias and is returned ONLY at point of use via get().
// Enumeration (aliases()) returns names, never values. This keeps raw secrets
// out of source, config, argv, environment, logs and the durable ledger.
//
// Encryption is delegated to the injected OS-protected backend (SecretStorage →
// safeStorage / DPAPI / gnome-libsecret / kwallet); persistence uses atomic()
// (owner-only 0600, temp+rename). Nothing here ever writes a plaintext secret.
const fs = require('node:fs');
const { atomic } = require('../core.cjs');

const SCHEMA = 'inferint.secret-vault/1';

class SecretVault {
  // storage: OS-protected string backend ({ encryptString, decryptString }).
  // file:    owner-only vault file holding encrypted handles, never plaintext.
  constructor({ storage, file }) {
    if (!storage || typeof storage.encryptString !== 'function' || typeof storage.decryptString !== 'function') {
      throw Error('SecretVault requires an OS-protected storage backend');
    }
    if (typeof file !== 'string' || !file) throw Error('SecretVault requires a vault file');
    this.storage = storage;
    this.file = file;
    this.entries = this.load();
  }

  load() {
    let value;
    try {
      value = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (error) {
      if (error && error.code === 'ENOENT') return {};
      throw Error('Secret vault is unreadable');
    }
    if (!value || value.schema !== SCHEMA || !value.entries || typeof value.entries !== 'object') return {};
    return value.entries;
  }

  persist() { atomic(this.file, { schema: SCHEMA, entries: this.entries }); }

  // An alias is a stable, non-secret identifier ("kind:id") — never a secret.
  static alias(kind, id) {
    if (typeof kind !== 'string' || typeof id !== 'string' || !kind || !id) throw Error('Invalid secret alias');
    if (kind.length > 64 || id.length > 200) throw Error('Invalid secret alias');
    return kind + ':' + id;
  }

  put(alias, secret) {
    if (typeof alias !== 'string' || !alias) throw Error('Invalid secret alias');
    if (typeof secret !== 'string' || !secret.length) throw Error('Invalid secret value');
    const encrypted = this.storage.encryptString(secret);
    if (!Buffer.isBuffer(encrypted) || !encrypted.length) throw Error('OS-protected storage returned no ciphertext');
    this.entries[alias] = { encrypted: encrypted.toString('base64'), updated: new Date().toISOString() };
    this.persist();
  }

  // The ONLY path that returns a plaintext value, for point-of-use only.
  get(alias) {
    const entry = this.entries[alias];
    if (!entry) return null;
    return this.storage.decryptString(Buffer.from(entry.encrypted, 'base64'));
  }

  has(alias) { return Object.prototype.hasOwnProperty.call(this.entries, alias); }

  // Non-secret rotation marker derived from the stored ciphertext handle.
  // Never returns a value; changes whenever the credential is re-stored.
  fingerprint(alias) {
    const entry = this.entries[alias];
    if (!entry || typeof entry.encrypted !== 'string') return '';
    return require('node:crypto').createHash('sha256').update(entry.encrypted).digest('hex').slice(0, 32);
  }

  // Names only — never values.
  aliases() { return Object.keys(this.entries).sort(); }

  remove(alias) { delete this.entries[alias]; this.persist(); }
}

module.exports = { SecretVault, SCHEMA };