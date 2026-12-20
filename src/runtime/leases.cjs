'use strict';
// UA-T04 stage 4a: admission leases. Durable resource-admission records with
// owner epoch + heartbeat. Acquisition across resource classes happens in a
// fixed canonical order (all-or-nothing) so concurrent schedulers cannot
// deadlock; leases are reclaimed only after the owner's epoch is confirmed
// dead, and cancellation releases every lease the owner holds. This layer
// never replaces model-idle eviction (ModelIdle) or measured capacity
// (memory budget) — it admits work to resources and keeps waiting work from
// occupying inference.
const crypto = require('node:crypto');
// Canonical acquisition order: exclusive targets first, then endpoints, then
// the model itself, then its allocations. Every multi-resource admission must
// use this order; conflicts release the already-acquired prefix.
const KIND_ORDER = Object.freeze([
  'desktop_target',
  'specialist_provider',
  'model_endpoint',
  'loaded_model',
  'kv_allocation',
  'device_memory',
]);
const KINDS = new Set(KIND_ORDER);
const valid = (value, label) => {
  if (typeof value !== 'string' || !value.trim() || value.length > 400)
    throw Error('Invalid ' + label);
  return value;
};

class AdmissionLeases {
  constructor({db, now = Date.now, leaseTtlMs = 120000} = {}) {
    Object.assign(this, {db, now, leaseTtlMs});
    db.exec(
      `CREATE TABLE IF NOT EXISTS admission_leases (
        lease_id TEXT PRIMARY KEY, kind TEXT NOT NULL, resource_key TEXT NOT NULL,
        owner TEXT NOT NULL, epoch TEXT NOT NULL, heartbeat INTEGER NOT NULL,
        acquired INTEGER NOT NULL, state TEXT NOT NULL, released INTEGER);
      CREATE UNIQUE INDEX IF NOT EXISTS admission_leases_held
        ON admission_leases(kind, resource_key) WHERE state='held';
      CREATE INDEX IF NOT EXISTS admission_leases_owner ON admission_leases(owner, state);`,
    );
  }
  held(kind, resourceKey) {
    return (
      this.db
        .prepare(
          "SELECT * FROM admission_leases WHERE kind=? AND resource_key=? AND state='held'",
        )
        .get(kind, resourceKey) || null
    );
  }
  acquire({kind, resourceKey, owner, epoch, now = this.now()}) {
    if (!KINDS.has(kind)) throw Error('Unknown resource kind: ' + kind);
    valid(resourceKey, 'resource key');
    valid(owner, 'lease owner');
    valid(epoch, 'owner epoch');
    if (!Number.isSafeInteger(now) || now < 0) throw Error('Invalid lease clock');
    const existing = this.held(kind, resourceKey);
    if (existing) {
      if (existing.owner === owner && existing.epoch === epoch) {
        this.db
          .prepare("UPDATE admission_leases SET heartbeat=? WHERE lease_id=? AND state='held'")
          .run(now, existing.lease_id);
        return {renewed: true, lease_id: existing.lease_id, owner, epoch};
      }
      return {
        conflict: true,
        kind,
        resourceKey,
        holder: {owner: existing.owner, epoch: existing.epoch, heartbeat: existing.heartbeat},
      };
    }
    const leaseId = crypto.randomUUID();
    this.db
      .prepare(
        "INSERT INTO admission_leases(lease_id,kind,resource_key,owner,epoch,heartbeat,acquired,state,released) VALUES (?,?,?,?,?,?,?,'held',NULL)",
      )
      .run(leaseId, kind, resourceKey, owner, epoch, now, now);
    return {acquired: true, lease_id: leaseId, owner, epoch};
  }
  // All-or-nothing multi-resource admission in canonical kind order.
  acquireAll(resources, {owner, epoch, now = this.now()} = {}) {
    const ordered = [...resources].sort(
      (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind),
    );
    const acquired = [];
    for (const {kind, resourceKey} of ordered) {
      const result = this.acquire({kind, resourceKey, owner, epoch, now});
      if (result.conflict) {
        for (const lease of acquired) this.release({kind: lease.kind, resourceKey: lease.resourceKey, owner, epoch, now});
        return {conflict: true, kind, resourceKey, holder: result.holder};
      }
      acquired.push({kind, resourceKey});
    }
    return {acquired: true, resources: ordered};
  }
  release({kind, resourceKey, owner, now = this.now()}) {
    if (!KINDS.has(kind)) throw Error('Unknown resource kind: ' + kind);
    valid(resourceKey, 'resource key');
    valid(owner, 'lease owner');
    const result = this.db
      .prepare(
        "UPDATE admission_leases SET state='released', released=? WHERE kind=? AND resource_key=? AND owner=? AND state='held'",
      )
      .run(now, kind, resourceKey, owner);
    return {released: result.changes > 0};
  }
  // Cancellation path: every lease this owner holds is released.
  releaseOwner({owner, now = this.now()}) {
    valid(owner, 'lease owner');
    const result = this.db
      .prepare("UPDATE admission_leases SET state='released', released=? WHERE owner=? AND state='held'")
      .run(now, owner);
    return {released: result.changes};
  }
  heartbeat({kind, resourceKey, owner, epoch, now = this.now()}) {
    if (!KINDS.has(kind)) throw Error('Unknown resource kind: ' + kind);
    valid(resourceKey, 'resource key');
    valid(owner, 'lease owner');
    valid(epoch, 'owner epoch');
    const result = this.db
      .prepare("UPDATE admission_leases SET heartbeat=? WHERE kind=? AND resource_key=? AND owner=? AND epoch=? AND state='held'")
      .run(now, kind, resourceKey, owner, epoch);
    return {heartbeat: result.changes > 0};
  }
  // Reclaim only after confirming owner death: a lease is stale by heartbeat
  // AND its owner epoch is absent from the confirmed-alive set. aliveEpochs
  // null means "unconfirmed" — nothing is reclaimed (conservative default).
  reclaimDead({now = this.now(), aliveEpochs = null} = {}) {
    if (!Number.isSafeInteger(now) || now < 0) throw Error('Invalid lease clock');
    if (aliveEpochs !== null && !(aliveEpochs instanceof Set))
      throw Error('Invalid alive-epoch set');
    const stale = this.db
      .prepare("SELECT * FROM admission_leases WHERE state='held' AND heartbeat<?")
      .all(now - this.leaseTtlMs);
    const reclaimed = [];
    for (const row of stale) {
      // Unconfirmed aliveness reclaims nothing; only confirmed-dead epochs go.
      if (aliveEpochs === null || aliveEpochs.has(row.epoch)) continue;
      this.db
        .prepare("UPDATE admission_leases SET state='reclaimed', released=? WHERE lease_id=?")
        .run(now, row.lease_id);
      reclaimed.push({lease_id: row.lease_id, kind: row.kind, resource_key: row.resource_key, owner: row.owner});
    }
    return {reclaimed};
  }
  status() {
    return this.db
      .prepare(
        "SELECT lease_id,kind,resource_key,owner,epoch,heartbeat,acquired FROM admission_leases WHERE state='held' ORDER BY kind,resource_key",
      )
      .all();
  }
}

module.exports = {AdmissionLeases, KIND_ORDER, KINDS};