'use strict';
// Master doc item 2 (full source lifecycle): durable, verifiable receipts of
// provider lifecycle operations on owned services. Every receipt is bound to
// the exact reviewed executable bytes and descriptor it acted on, and every
// stored entry carries a digest so the history itself is tamper-evident:
// entries that fail verification on read are counted and never trusted.
// Receipts never carry arguments, environment or secrets — identities,
// hashes, outcomes and bounded reasons only. The store is bounded (most
// recent entries) and written atomically beside the service registry.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { atomic } = require('../core.cjs');

const SCHEMA = 'inferint.provider-receipt/1';
const MAX_RECEIPTS = 500;
const MAX_FILE = 1024 * 1024;

const digestOf = (entry) => {
  const { digest, ...rest } = entry;
  return crypto.createHash('sha256').update(JSON.stringify(rest)).digest('hex');
};

class ReceiptStore {
  constructor({ root, now = Date.now } = {}) {
    this.file = path.join(root, 'receipts.json');
    this.now = now;
    this.entries = [];
    this.corrupt = 0;
    this.load();
  }
  load() {
    if (!fs.existsSync(this.file)) return;
    const stat = fs.lstatSync(this.file);
    if (stat.isSymbolicLink() || stat.size > MAX_FILE)
      throw Error('Provider receipts need inspection');
    const value = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    if (!value || value.version !== 1 || !Array.isArray(value.entries))
      throw Error('Invalid provider receipt store');
    for (const entry of value.entries) {
      try {
        if (!entry || entry.schema !== SCHEMA || digestOf(entry) !== entry.digest)
          throw Error('bad entry');
      } catch {
        this.corrupt++;
        continue;
      }
      this.entries.push(entry);
    }
  }
  save() {
    atomic(this.file, { version: 1, entries: this.entries });
  }
  record({ operation, serviceId, provider = '', executableHash = null, descriptorHash = null, outcome = 'unknown', reason = '' }) {
    if (typeof operation !== 'string' || !operation.trim() || operation.length > 64)
      throw Error('Invalid receipt operation');
    if (typeof serviceId !== 'string' || !serviceId.trim() || serviceId.length > 128)
      throw Error('Invalid receipt service id');
    const entry = {
      schema: SCHEMA,
      id: crypto.randomUUID(),
      at: this.now(),
      operation: operation.trim(),
      serviceId: serviceId.trim(),
      provider: typeof provider === 'string' ? provider.slice(0, 128) : '',
      executableHash:
        typeof executableHash === 'string' && /^[a-f0-9]{64}$/.test(executableHash)
          ? executableHash
          : null,
      descriptorHash:
        typeof descriptorHash === 'string' && /^[a-f0-9]{64}$/.test(descriptorHash)
          ? descriptorHash
          : null,
      outcome: typeof outcome === 'string' ? outcome.slice(0, 64) : 'unknown',
      reason: String(reason || '').slice(0, 200),
    };
    entry.digest = digestOf(entry);
    this.entries.push(entry);
    if (this.entries.length > MAX_RECEIPTS)
      this.entries = this.entries.slice(-MAX_RECEIPTS);
    this.save();
    return entry;
  }
  list(serviceId) {
    return serviceId
      ? this.entries.filter((entry) => entry.serviceId === serviceId)
      : [...this.entries];
  }
}

module.exports = { ReceiptStore, SCHEMA, MAX_RECEIPTS };