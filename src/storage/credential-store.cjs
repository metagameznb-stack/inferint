'use strict';
// Vault-first access-secret resolution (docs/secrets-policy.md §1/§4).
//
// Connection credentials live in the aliased SecretVault under `connection:<id>`
// aliases — the vault is the preferential store for every access secret. Legacy
// ciphertext blobs (state.connections[].secret) are migrated into the vault on
// first resolution and the blob is then dropped, so secret material stops riding
// along in state copies, backups and exports. OS-protected SecretStorage remains
// the encryption backend underneath the vault; nothing here writes plaintext.
// Without a keystore the host never constructs this module and callers keep the
// legacy behavior.
const crypto = require('node:crypto');
const { SecretVault } = require('./secret-vault.cjs');

class CredentialStore {
  constructor({ vault, secrets }) {
    if (!(vault instanceof SecretVault)) throw Error('CredentialStore requires a SecretVault');
    if (!secrets || typeof secrets.decryptString !== 'function') throw Error('CredentialStore requires an OS-protected backend');
    this.vault = vault;
    this.secrets = secrets;
  }

  static alias(id) { return SecretVault.alias('connection', id); }
  alias(id) { return CredentialStore.alias(id); }

  has(c) { return this.vault.has(CredentialStore.alias(c.id)) || !!c.secret; }

  // Resolution order: vault entry → legacy blob (decrypt, migrate, drop blob)
  // → transient in-memory map. The vault is always consulted first.
  get(c, transient) {
    const alias = CredentialStore.alias(c.id);
    if (this.vault.has(alias)) return this.vault.get(alias);
    if (c.secret) {
      const value = this.secrets.decryptString(Buffer.from(c.secret, 'base64'));
      if (typeof value === 'string' && value.length) {
        this.vault.put(alias, value);
        delete c.secret; // caller persists on its next save; migration is idempotent
      }
      return value;
    }
    return (transient && transient.get(c.id)) || '';
  }

  // Store: vault only. Without an OS keystore the vault itself is unavailable
  // and this throws — matching the pre-vault refusal to save an unprotected key.
  set(c, key) { this.vault.put(CredentialStore.alias(c.id), key); }

  remove(c) { this.vault.remove(CredentialStore.alias(c.id)); }

  // Non-secret fingerprint for route identity / credential-rotation detection.
  // Derived from the stored ciphertext handle: it changes whenever the
  // credential is re-stored and never contains the secret itself.
  identity(c) {
    if (!c || typeof c.id !== 'string') return '';
    const alias = CredentialStore.alias(c.id);
    if (this.vault.has(alias)) return 'vault:' + alias + ':' + this.vault.fingerprint(alias);
    if (c.secret) return 'blob:' + crypto.createHash('sha256').update(c.secret).digest('hex').slice(0, 32);
    return '';
  }

  // Startup sweep: move every legacy blob into the vault. Best effort per
  // connection — a locked keystore skips; get() migrates lazily on next use.
  migrate(connections, onChange) {
    let migrated = 0;
    for (const c of connections || []) {
      if (!c || !c.secret || this.vault.has(CredentialStore.alias(c.id))) continue;
      try { this.get(c); migrated++; } catch { /* keystore locked: retry later */ }
    }
    if (migrated && onChange) onChange();
    return migrated;
  }
}

module.exports = { CredentialStore };