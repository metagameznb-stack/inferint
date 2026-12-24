'use strict';

const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');
const {FEATURES, PROVIDERS, featureId, managedPolicy} = require('./catalog.cjs');
const {AssetStore, LIMIT} = require('./assets.cjs');
const {QueueJournal} = require('./queue.cjs');
const {ExecutionRepository} = require('./execution-state.cjs');
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const copy = value => JSON.parse(JSON.stringify(value));
const bounded = (value, max = 65536) => {
  const text = JSON.stringify(value);
  if (typeof text !== 'string' || Buffer.byteLength(text) > max) throw Error('Runtime record exceeds limits');
  return text;
};
function exact(value, fields) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(k => !fields.includes(k))) throw Error('Invalid runtime request');
}

class RuntimeStore {
  constructor({root, policy = {schema: 'inferint.environment-policy/1'}, now = () => Date.now(), assetKey = null}) {
    this.root = root; this.now = now; this.managed = managedPolicy(policy); this.providers = new Map(PROVIDERS.map(p => [p.id, p]));
    fs.mkdirSync(root, {recursive: true, mode: 0o700});
    this.db = new DatabaseSync(path.join(root, 'runtime.sqlite'), {allowExtension: false});
    const version = this.db.prepare('PRAGMA user_version').get().user_version;
    if (version > 9) { this.db.close(); throw Error('Runtime schema is newer than this application; no migration attempted'); }
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=2000;');
    if (version >= 1 && version <= 8) {
      const backup = path.join(root, (version === 1 ? 'runtime.pre-queue-v1-' : version === 2 ? 'runtime.pre-execution-v2-' : version === 3 ? 'runtime.pre-chat-v3-' : version === 4 ? 'runtime.pre-web-v4-' : version === 5 ? 'runtime.pre-memory-v5-' : version===6?'runtime.pre-embeddings-v6-':version===7?'runtime.pre-inputs-v7-':'runtime.pre-automations-v8-') + crypto.randomUUID() + '.sqlite');
      try {
        this.db.prepare('VACUUM INTO ?').run(backup);
        const check = new DatabaseSync(backup, {readOnly: true, allowExtension: false});
        try { if (check.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw Error('Migration backup integrity failed'); } finally { check.close(); }
      } catch (e) { this.db.close(); throw Error('Runtime migration backup failed; existing data preserved'); }
    }
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS preferences (feature TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0, provider TEXT, revision INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS provider_bindings (provider TEXT PRIMARY KEY, feature TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, source_key TEXT UNIQUE NOT NULL, feature TEXT NOT NULL, provider TEXT NOT NULL, revision TEXT NOT NULL, digest TEXT NOT NULL, effect TEXT NOT NULL, state TEXT NOT NULL, reason TEXT, receipt TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT, job_id TEXT, kind TEXT NOT NULL, detail TEXT NOT NULL, time INTEGER NOT NULL);
    `);
    this.assets = new AssetStore({root, db: this.db, key: assetKey, now});
    this.db.prepare('INSERT OR IGNORE INTO meta VALUES (?,?)').run('installation', crypto.randomUUID());
    this.db.prepare('INSERT OR IGNORE INTO meta VALUES (?,?)').run('managed_hash', hash(this.managed));
    for (const f of FEATURES) this.db.prepare('INSERT OR IGNORE INTO preferences(feature) VALUES (?)').run(f.id);
    this.transaction(() => { this.queue = new QueueJournal(this); this.inputs = new (require('./inputs.cjs').Inputs)(this); this.executions = new ExecutionRepository(this); this.automations = new (require('../automations/runtime.cjs').AutomationRecords)(this); this.memory = new (require('../memory/service.cjs').MemoryService)(this); this.db.exec('PRAGMA user_version=9'); });
    // UA-T04: durable admission leases (owner epoch + heartbeat, fixed-order
    // acquisition, death-confirmed reclaim). Additive table; no version bump.
    this.leases = new (require('./leases.cjs').AdmissionLeases)({db: this.db, now});
    // UA-T06 stage 1: consolidated ownership read-model. Read-only join of the
    // task projection, execution sessions and admission leases (plus the live
    // execution registry when attached); never a second authority.
    this.ownership = new (require('./ownership.cjs').OwnershipReadModel)({executions: this.executions, leases: this.leases});
    this.transaction(() => {
      const old = this.db.prepare('SELECT value FROM meta WHERE key=?').get('managed_hash').value;
      if (old !== hash(this.managed)) {
        this.db.prepare('UPDATE meta SET value=? WHERE key=?').run(hash(this.managed), 'managed_hash');
        this.db.prepare("UPDATE jobs SET state='waiting_user', reason='environment_changed', updated=? WHERE state IN ('queued','waiting_user')").run(this.now());
        this.event(null, 'policy.environment_changed', {});
      }
      // A missing receipt never authorizes replay of a possible remote effect.
      this.db.prepare("UPDATE jobs SET state=CASE WHEN effect='read' THEN 'waiting_user' ELSE 'outcome_unknown' END, reason='runtime_interrupted', updated=? WHERE state='running'").run(this.now());
      this.queue.recover(old === hash(this.managed));
    });
    this.executions.recover();
    this.automations.recover();
    // UA-T06 stage 3: restart ownership reconciliation runs at startup,
    // beside the existing recover() passes, before any work becomes runnable.
    this.reconcileOwnership();
  }
  // UA-T06 stage 3: startup ownership reconciliation. Composes the existing
  // mechanisms — claimed-run settlement (when checkpoint bodies are readable)
  // and read-only stale-lease OBSERVATION. Reclaim is deliberately NOT part
  // of startup: the conservative death-confirmed reclaim contract in leases.cjs
  // (pinned by the admission-leases restart test) stays the only reclaim
  // authority, because a desktop-owned lease can outlive a runtime restart.
  // Errors are recorded in the summary, never swallowed silently, never brick
  // startup.
  reconcileOwnership({ now = Date.now() } = {}) {
    const summary = {
      schema: 'inferint.ownership-reconciled/1',
      claimsSettled: 0,
      claimsSkipped: false,
      staleLeases: 0,
    };
    if (this.queue.key) {
      try {
        summary.claimsSettled = this.executions
          .reconcileClaims({ now })
          .settled.filter((s) => !s.error).length;
      } catch (e) {
        summary.claimsError = String(e.message).slice(0, 200);
      }
    } else summary.claimsSkipped = true;
    try {
      summary.staleLeases = this.db
        .prepare(
          'SELECT COUNT(*) n FROM admission_leases WHERE state=? AND heartbeat<?',
        )
        .get('held', now - this.leases.leaseTtlMs).n;
    } catch (e) {
      summary.leaseError = String(e.message).slice(0, 200);
    }
    this.event(null, 'runtime.ownership_reconciled', summary);
    return summary;
  }
  close() { this.memoryBudget?.stop();this.modelIdle?.close();this.vision?.close(); this.speech?.close(); this.web?.close(); this.memory?.dispose(); this.queue.close(); this.assets.close(); this.db.close(); }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    this.txDepth = (this.txDepth || 0) + 1;
    try { const result = fn(); this.db.exec('COMMIT'); this.txDepth--;
      // UA-A02 stage 4: deferred host event observations run only after the
      // outermost transaction has durably committed — never nested in BEGIN.
      if (this.txDepth <= 0) { this.txDepth = 0; this.flushPostCommit(); }
      return result; }
    catch (e) { this.db.exec('ROLLBACK'); this.txDepth = 0; this.postCommit = []; throw e; }
  }
  // UA-A02 stage 4: queue a host-owned event observation to run after commit.
  // The event registry's record() opens its own transaction, so a detection
  // site that runs inside one must defer instead of nesting a BEGIN. Outside a
  // transaction the observation runs immediately. Best-effort: a failing
  // observer never fails the operation that already committed.
  afterCommit(fn) {
    if (!this.txDepth) { try { fn(); } catch {} return; }
    (this.postCommit ||= []).push(fn);
  }
  flushPostCommit() {
    const pending = this.postCommit || [];
    this.postCommit = [];
    for (const fn of pending) { try { fn(); } catch {} }
  }
  event(job, kind, detail) { this.db.prepare('INSERT INTO events(job_id,kind,detail,time) VALUES (?,?,?,?)').run(job, kind, bounded(detail), this.now()); }
  preference(id) { featureId(id); return this.db.prepare('SELECT * FROM preferences WHERE feature=?').get(id); }
  reason(id, enabled, provider) {
    const f = FEATURES.find(f => f.id === featureId(id));
    if (this.managed.disabled.includes(id)) return 'disabled_by_environment';
    if (this.managed.denyCapture && f.capture) return 'capture_denied_by_environment';
    if (!enabled) return 'disabled_by_user';
    if (!provider) return 'provider_not_configured';
    if (!provider.implemented) return 'provider_not_implemented';
    if (provider.feature !== id) return 'provider_feature_mismatch';
    if (this.managed.allowedProviders[id] && !this.managed.allowedProviders[id].includes(provider.id)) return 'provider_denied_by_environment';
    if (this.managed.localOnly && provider.network !== 'none' && provider.network !== 'loopback') return 'network_denied_by_environment';
    return null;
  }
  revision(id) {
    const pref = this.preference(id), provider = this.providers.get(pref.provider);
    return hash([this.db.prepare('SELECT value FROM meta WHERE key=?').get('installation').value, this.managed, pref, provider ?? null]);
  }
  status() {
    return {recovery:this.queue.recovery(),memory:this.memory?.summary()||null,web:this.web?.status()||null,schema: 'inferint.runtime-status/1', processId: process.pid, queues: this.queue.summary(), assets: {available: this.assets.available(), maxImportBytes: LIMIT}, managed: copy(this.managed), features: FEATURES.map(f => {
      const p = this.preference(f.id), provider = this.providers.get(p.provider);
      return {...f, enabled: !!p.enabled, provider: p.provider, revision: this.revision(f.id), effective: !this.reason(f.id, p.enabled, provider), reason: this.reason(f.id, p.enabled, provider), providers: [...this.providers.values()].filter(p => p.feature === f.id)};
    }), bindings: this.db.prepare('SELECT provider,feature FROM provider_bindings').all(), attention: this.db.prepare("SELECT id,feature,provider,state,reason,updated FROM jobs WHERE state IN ('waiting_user','outcome_unknown') ORDER BY updated DESC LIMIT 100").all()};
  }
  registerProviders(input) {
    if (!Array.isArray(input) || input.length > 100) throw Error('Invalid provider catalog');
    const next = new Map(PROVIDERS.map(p => [p.id, p]));
    for (const item of input) {
      exact(item, ['id', 'label', 'feature', 'network', 'implemented', 'contractHash', 'kind']);
      if (!/^connector\.[a-f0-9-]{36}$/.test(item.id) || item.feature !== 'web' || item.network !== 'public' || item.implemented !== true || item.kind !== 'reviewed-connector' || !/^[a-f0-9]{64}$/.test(item.contractHash) || typeof item.label !== 'string' || !item.label.trim() || item.label.length > 200 || next.has(item.id)) throw Error('Invalid reviewed provider binding');
      next.set(item.id, copy(item));
    }
    const old = this.providers;
    try {
      return this.transaction(() => {
        this.providers = next;
        for (const job of this.db.prepare("SELECT * FROM jobs WHERE state IN ('queued','running')").all()) if (job.revision !== this.revision(job.feature)) {
          this.db.prepare("UPDATE jobs SET state=?,reason='provider_contract_changed',updated=? WHERE id=?").run(job.state === 'running' && job.effect !== 'read' ? 'outcome_unknown' : 'waiting_user', this.now(), job.id);
        }
        this.queue.invalidate();
        return this.status();
      });
    } catch (e) { this.providers = old; throw e; }
  }
  configure(input) {
    exact(input, ['feature', 'enabled', 'provider', 'expectedRevision']);
    const old = this.preference(input.feature);
    if (typeof input.enabled !== 'boolean' || typeof input.expectedRevision !== 'string' || input.expectedRevision !== this.revision(input.feature)) throw Error('Settings changed; reload before saving');
    const provider = input.provider === null ? null : this.providers.get(input.provider);
    if (input.provider !== null && (!provider || provider.feature !== input.feature)) throw Error('Provider is not registered for this capability');
    const reason = this.reason(input.feature, input.enabled, provider);
    if (input.enabled && reason) throw Error(reason);
    if (old.enabled === +input.enabled && old.provider === input.provider) return this.status();
    return this.transaction(() => {
      this.db.prepare('UPDATE preferences SET enabled=?,provider=?,revision=revision+1 WHERE feature=?').run(+input.enabled, input.provider, old.feature);
      if (provider?.kind === 'reviewed-connector') this.db.prepare('INSERT OR IGNORE INTO provider_bindings VALUES (?,?)').run(provider.id, old.feature);
      this.db.prepare("UPDATE jobs SET state=CASE WHEN state='running' AND effect!='read' THEN 'outcome_unknown' ELSE 'waiting_user' END,reason='capability_changed',updated=? WHERE feature=? AND state IN ('queued','running','waiting_user')").run(this.now(), old.feature);
      this.queue.invalidate();
      if(old.feature==='web')this.web?.cancelAll('Web capability settings changed');
      if(old.feature==='memory')this.memory?.close();
      if(old.feature.startsWith('speech.'))this.speech?.stop();
      if(old.feature==='vision.image')this.vision?.clear();if(['vision.screen','vision.control','vision.video','vision.browser','vision.camera'].includes(old.feature))this.vision?.cancelObservations();
      this.event(null, 'policy.capability_changed', {feature: old.feature, enabled: input.enabled, provider: input.provider});
      return this.status();
    });
  }
  authorize(input) {
    exact(input, ['feature', 'provider', 'revision']);
    const pref = this.preference(input.feature), provider = this.providers.get(pref.provider), reason = this.reason(input.feature, pref.enabled, provider);
    if (reason || input.provider !== pref.provider || input.revision !== this.revision(input.feature)) {
      const e = Error(reason ?? 'Capability authorization changed'); e.code = 'CAPABILITY_UNAVAILABLE'; throw e;
    }
    return {authorized: true, feature: input.feature, provider: pref.provider, revision: input.revision};
  }
  enqueue(input) {
    exact(input, ['sourceKey', 'feature', 'provider', 'revision', 'digest', 'effect']);
    if (typeof input.sourceKey !== 'string' || !input.sourceKey || input.sourceKey.length > 256 || !/^[a-f0-9]{64}$/.test(input.digest) || !['read', 'write', 'send'].includes(input.effect)) throw Error('Invalid operation contract');
    this.authorize({feature: input.feature, provider: input.provider, revision: input.revision});
    return this.transaction(() => {
      const existing = this.db.prepare('SELECT * FROM jobs WHERE source_key=?').get(input.sourceKey);
      if (existing) {
        if (existing.digest !== input.digest || existing.feature !== input.feature || existing.provider !== input.provider || existing.effect !== input.effect) throw Error('Source event already has different operation content');
        return {...existing, duplicate: true};
      }
      const id = crypto.randomUUID(), at = this.now();
      this.db.prepare('INSERT INTO jobs(id,source_key,feature,provider,revision,digest,effect,state,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, input.sourceKey, input.feature, input.provider, input.revision, input.digest, input.effect, 'queued', at, at);
      this.event(id, 'job.queued', {feature: input.feature});
      return this.job(id);
    });
  }
  job(id) {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)) throw Error('Invalid job ID');
    const job = this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    if (!job) throw Error('Runtime job not found');
    return job;
  }
  start(id) {
    return this.transaction(() => {
      const job = this.job(id);
      if (this.queue.owned(id)) throw Error('Queued work requires its fenced worker claim');
      if (job.state !== 'queued') throw Error('Job is not queued; review before resuming');
      this.authorize({feature: job.feature, provider: job.provider, revision: job.revision});
      this.db.prepare("UPDATE jobs SET state='running',updated=? WHERE id=?").run(this.now(), id);
      this.event(id, 'job.started', {}); return this.job(id);
    });
  }
  settle(input) {
    exact(input, ['id', 'state', 'receipt']);
    if (!['completed', 'failed', 'waiting_user', 'outcome_unknown', 'cancelled'].includes(input.state)) throw Error('Invalid job outcome');
    // Receipts are structured host metadata only. Do not send prompts, tokens or media.
    exact(input.receipt, ['code', 'evidenceId']);
    for (const value of Object.values(input.receipt)) if (typeof value !== 'string' || !/^[a-zA-Z0-9_.:-]{1,160}$/.test(value)) throw Error('Invalid receipt metadata');
    return this.transaction(() => {
      const job = this.job(input.id);
      if (this.queue.owned(input.id)) throw Error('Queued work requires its fenced worker claim');
      if (job.state !== 'running') throw Error('Job is no longer running; outcome requires review');
      this.authorize({feature: job.feature, provider: job.provider, revision: job.revision});
      this.db.prepare('UPDATE jobs SET state=?,receipt=?,updated=? WHERE id=?').run(input.state, bounded(input.receipt), this.now(), input.id);
      this.event(input.id, 'job.' + input.state, input.receipt); return this.job(input.id);
    });
  }
  resume(input) {
    exact(input, ['id', 'revision']);
    return this.transaction(() => {
      const job = this.job(input.id);
      if (job.state !== 'waiting_user') throw Error('Only a paused job can resume; uncertain effects must be reconciled');
      // Provider changes require a new operation, not reinterpretation of the old request.
      this.authorize({feature: job.feature, provider: job.provider, revision: input.revision});
      this.db.prepare("UPDATE jobs SET state='queued',reason=NULL,revision=?,updated=? WHERE id=?").run(input.revision, this.now(), input.id);
      this.queue.invalidate();
      this.event(input.id, 'job.resumed', {}); return this.job(input.id);
    });
  }
  reconcile(input) {
    exact(input, ['id', 'expectedUpdated', 'outcome', 'note']);
    if (!['completed', 'failed', 'cancelled'].includes(input.outcome) || typeof input.note !== 'string' || input.note.trim().length < 20 || input.note.length > 4000) throw Error('Provide a verified outcome and a specific review note');
    return this.transaction(() => {
      const job = this.job(input.id);
      if (!['waiting_user', 'outcome_unknown'].includes(job.state) || job.updated !== input.expectedUpdated) throw Error('Operation review changed; refresh before recording an outcome');
      if (job.state === 'waiting_user' && input.outcome === 'completed') throw Error('Paused work cannot be declared completed through outcome reconciliation');
      const receipt = {code: 'owner_verified_' + input.outcome, evidenceId: hash(input.note.trim())};
      this.db.prepare('UPDATE jobs SET state=?,receipt=?,reason=NULL,updated=? WHERE id=?').run(input.outcome, JSON.stringify(receipt), this.now(), job.id);
      this.queue.invalidate();
      this.event(job.id, 'job.reconciled', receipt); return this.job(job.id);
    });
  }
  events(after = 0) {
    if (!Number.isSafeInteger(after) || after < 0) throw Error('Invalid event cursor');
    return this.db.prepare('SELECT * FROM events WHERE seq>? ORDER BY seq LIMIT 100').all(after);
  }
}
module.exports = {RuntimeStore, hash, bounded, exact};
