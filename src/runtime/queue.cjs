'use strict';
const crypto = require('node:crypto');
const ref = (value) =>
  typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,160}$/.test(value);
const uuid = (value) =>
  typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
const digest = (value) =>
  crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
const hex = (value) =>
  typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const INLINE = 48 * 1024,
  MAX_RESULT = 1024 * 1024,
  LEASE = 60000;
function exact(value, fields) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !fields.includes(k))
  )
    throw Error('Invalid queue contract');
}
function json(value, max) {
  const text = JSON.stringify(value);
  if (typeof text !== 'string' || Buffer.byteLength(text) > max)
    throw Error('Queue payload exceeds limits');
  return text;
}
function route(value) {
  exact(value, [
    'actorId',
    'audienceId',
    'routeId',
    'chatId',
    'taskId',
    'callId',
  ]);
  for (const field of ['actorId', 'audienceId', 'routeId'])
    if (!ref(value[field])) throw Error('Invalid queue route');
  for (const field of ['chatId', 'taskId'])
    if (value[field] !== undefined && !uuid(value[field]))
      throw Error('Invalid conversation/task reference');
  if (value.callId !== undefined && !ref(value.callId))
    throw Error('Invalid tool call reference');
  // Canonical order prevents equivalent routes receiving different identities.
  return Object.fromEntries(
    ['actorId', 'audienceId', 'routeId', 'chatId', 'taskId', 'callId']
      .filter((k) => value[k] !== undefined)
      .map((k) => [k, value[k]]),
  );
}

class QueueJournal {
  constructor(store) {
    this.store = store;
    this.db = store.db;
    this.now = store.now;
    this.key = store.assets.key
      ? Buffer.from(
          crypto.hkdfSync(
            'sha256',
            store.assets.key,
            Buffer.alloc(0),
            'inferint-queue-v1',
            32,
          ),
        )
      : null;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS queue_inbox (
        job_id TEXT PRIMARY KEY REFERENCES jobs(id), route_hash TEXT NOT NULL, body TEXT NOT NULL,
        generation INTEGER NOT NULL DEFAULT 0, token_hash TEXT, lease_until INTEGER);
      CREATE TABLE IF NOT EXISTS queue_outbox (
        id TEXT PRIMARY KEY, job_id TEXT UNIQUE NOT NULL REFERENCES queue_inbox(job_id), route_hash TEXT NOT NULL,
        body TEXT NOT NULL, digest TEXT NOT NULL, format TEXT NOT NULL, state TEXT NOT NULL,
        generation INTEGER NOT NULL DEFAULT 0, token_hash TEXT, lease_until INTEGER,
        asset_id TEXT REFERENCES assets(id), created INTEGER NOT NULL, updated INTEGER NOT NULL);
    `);
    if (this.key) {
      const check = crypto
        .createHmac('sha256', this.key)
        .update('inferint-queue-key-check-v1')
        .digest('hex');
      const old = this.db
        .prepare("SELECT value FROM meta WHERE key='queue_key_check'")
        .get();
      if (old && old.value !== check) {
        this.key.fill(0);
        this.key = null;
      } else
        this.db
          .prepare('INSERT OR IGNORE INTO meta VALUES (?,?)')
          .run('queue_key_check', check);
    }
  }
  close() {
    this.key?.fill(0);
  }
  requireKey() {
    if (!this.key)
      throw Error(
        'Protected queue key unavailable or incompatible; plaintext queue fallback is disabled',
      );
  }
  seal(value, aad) {
    this.requireKey();
    const iv = crypto.randomBytes(12),
      cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(aad));
    const bytes = Buffer.concat([
      cipher.update(JSON.stringify(value), 'utf8'),
      cipher.final(),
    ]);
    return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64');
  }
  open(value, aad) {
    this.requireKey();
    try {
      const bytes = Buffer.from(value, 'base64'),
        decipher = crypto.createDecipheriv(
          'aes-256-gcm',
          this.key,
          bytes.subarray(0, 12),
        );
      decipher.setAuthTag(bytes.subarray(12, 28));
      decipher.setAAD(Buffer.from(aad));
      return JSON.parse(
        Buffer.concat([
          decipher.update(bytes.subarray(28)),
          decipher.final(),
        ]).toString('utf8'),
      );
    } catch {
      throw Error('Encrypted queue payload failed authentication');
    }
  }
  owned(id) {
    return !!this.db
      .prepare('SELECT 1 FROM queue_inbox WHERE job_id=?')
      .get(id);
  }
  input(id, destination) {
    this.requireKey();
    const job = this.store.job(id),
      item = this.db
        .prepare('SELECT * FROM queue_inbox WHERE job_id=?')
        .get(id);
    if (!item || item.route_hash !== digest(route(destination)))
      throw Error('Queue route denied');
    const payload = this.open(
      item.body,
      'inbox:' + job.id + ':' + item.route_hash + ':' + job.digest,
    );
    if (
      digest(payload.request) !== job.digest ||
      digest(payload.route) !== item.route_hash ||
      digest(payload.binding) !==
        digest({
          feature: job.feature,
          provider: job.provider,
          effect: job.effect,
        })
    )
      throw Error('Queue payload identity changed');
    return { job, item, payload };
  }
  // 1. Durable inbox: source-key deduplication precedes any new dispatch.
  put(input) {
    exact(input, [
      'sourceKey',
      'feature',
      'provider',
      'revision',
      'effect',
      'request',
      'route',
    ]);
    this.requireKey();
    if (
      !ref(input.sourceKey) ||
      !['read', 'write', 'send'].includes(input.effect)
    )
      throw Error('Invalid queue operation');
    exact(input.request, ['name', 'args']);
    if (
      typeof input.request.name !== 'string' ||
      !/^[a-zA-Z0-9_]{1,128}$/.test(input.request.name)
    )
      throw Error('Invalid queued tool name');
    exact(input.request.args, Object.keys(input.request.args || {}));
    json(input.request, 32768);
    const destination = route(input.route),
      routeHash = digest(destination),
      requestDigest = digest(input.request),
      source = 'queue:' + digest([routeHash, input.sourceKey]);
    this.store.authorize({
      feature: input.feature,
      provider: input.provider,
      revision: input.revision,
    });
    return this.store.transaction(() => {
      const old = this.db
        .prepare('SELECT * FROM jobs WHERE source_key=?')
        .get(source);
      if (old) {
        if (
          old.digest !== requestDigest ||
          old.feature !== input.feature ||
          old.provider !== input.provider ||
          old.effect !== input.effect
        )
          throw Error('Source event already has different queued content');
        return { id: old.id, state: old.state, duplicate: true };
      }
      if (destination.chatId) this.assertRecovery(destination.chatId);
      if (
        this.db.prepare('SELECT count(*) AS n FROM queue_inbox').get().n >=
        10000
      )
        throw Error(
          'Durable queue capacity reached; no input was acknowledged',
        );
      const id = crypto.randomUUID(),
        at = this.now(),
        body = this.seal(
          {
            request: input.request,
            route: destination,
            binding: {
              feature: input.feature,
              provider: input.provider,
              effect: input.effect,
            },
          },
          'inbox:' + id + ':' + routeHash + ':' + requestDigest,
        );
      this.db
        .prepare(
          'INSERT INTO jobs(id,source_key,feature,provider,revision,digest,effect,state,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?)',
        )
        .run(
          id,
          source,
          input.feature,
          input.provider,
          input.revision,
          requestDigest,
          input.effect,
          'queued',
          at,
          at,
        );
      this.db
        .prepare(
          'INSERT INTO queue_inbox(job_id,route_hash,body) VALUES (?,?,?)',
        )
        .run(id, routeHash, body);
      this.store.event(id, 'queue.input_accepted', {});
      return { id, state: 'queued', duplicate: false };
    });
  }
  invalidate() {
    // Called inside the owning store transaction after policy/recovery changes.
    this.db.exec(
      "UPDATE queue_inbox SET token_hash=NULL,lease_until=NULL,generation=generation+1 WHERE token_hash IS NOT NULL AND job_id IN (SELECT id FROM jobs WHERE state!='running')",
    );
    for (const out of this.db
      .prepare(
        "SELECT o.*,j.feature,j.provider,j.revision FROM queue_outbox o JOIN jobs j ON j.id=o.job_id WHERE o.state IN ('ready','claimed')",
      )
      .all()) {
      let valid = false;
      try {
        this.store.authorize({
          feature: out.feature,
          provider: out.provider,
          revision: out.revision,
        });
        valid = true;
      } catch {}
      if (!valid) {
        const state = out.state === 'claimed' ? 'uncertain' : 'held';
        this.db
          .prepare('UPDATE queue_outbox SET state=?,updated=? WHERE id=?')
          .run(state, this.now(), out.id);
        this.store.event(out.job_id, 'queue.delivery_policy_changed', {
          outboxId: out.id,
          state,
        });
      }
    }
  }
  // 2. Process restart cannot prove an in-flight external effect. Mark uncertainty.
  recover(deferProviderCheck = false) {
    for (const row of this.db
      .prepare('SELECT job_id FROM queue_inbox WHERE token_hash IS NOT NULL')
      .all())
      this.store.event(row.job_id, 'queue.worker_interrupted', {});
    this.db.exec(
      'UPDATE queue_inbox SET token_hash=NULL,lease_until=NULL,generation=generation+1 WHERE token_hash IS NOT NULL',
    );
    for (const row of this.db
      .prepare("SELECT id,job_id FROM queue_outbox WHERE state='claimed'")
      .all()) {
      this.db
        .prepare(
          "UPDATE queue_outbox SET state='uncertain',updated=? WHERE id=?",
        )
        .run(this.now(), row.id);
      this.store.event(row.job_id, 'queue.delivery_interrupted', {
        outboxId: row.id,
      });
    }
    // Host re-verifies reviewed connector contracts after boot; absence during that
    // hydration window must not invent a policy change. take() still authorizes.
    if (!deferProviderCheck) this.invalidate();
  }
  sweep() {
    for (const item of this.db
      .prepare(
        "SELECT i.job_id,j.effect FROM queue_inbox i JOIN jobs j ON j.id=i.job_id WHERE j.state='running' AND i.lease_until<?",
      )
      .all(this.now())) {
      this.db
        .prepare(
          "UPDATE jobs SET state=?,reason='worker_lease_expired',updated=? WHERE id=?",
        )
        .run(
          item.effect === 'read' ? 'waiting_user' : 'outcome_unknown',
          this.now(),
          item.job_id,
        );
      this.db
        .prepare(
          'UPDATE queue_inbox SET token_hash=NULL,lease_until=NULL,generation=generation+1 WHERE job_id=?',
        )
        .run(item.job_id);
      this.store.event(item.job_id, 'queue.worker_expired', {});
    }
    for (const row of this.db
      .prepare(
        "SELECT id,job_id FROM queue_outbox WHERE state='claimed' AND lease_until<?",
      )
      .all(this.now())) {
      this.db
        .prepare(
          "UPDATE queue_outbox SET state='uncertain',updated=? WHERE id=?",
        )
        .run(this.now(), row.id);
      this.store.event(row.job_id, 'queue.delivery_expired', {
        outboxId: row.id,
      });
    }
  }
  maintain() {
    if (this.db.isTransaction) this.sweep();
    else this.store.transaction(() => this.sweep());
  }
  read(input) {
    exact(input, ['id', 'route']);
    const { job, payload } = this.input(input.id, input.route);
    return {
      id: job.id,
      state: job.state,
      request: payload.request,
      route: payload.route,
    };
  }
  // 3. Dispatch gate: current route, provider revision, lease and recovery status.
  claim(input) {
    exact(input, ['id', 'route', 'revision']);
    this.maintain();
    return this.store.transaction(() => {
      const { job, payload } = this.input(input.id, input.route);
      if (job.state !== 'queued')
        throw Error('Queued work requires review before another attempt');
      if (payload.route.chatId) this.assertRecovery(payload.route.chatId);
      this.store.authorize({
        feature: job.feature,
        provider: job.provider,
        revision: input.revision,
      });
      if (job.revision !== input.revision)
        throw Error('Queue authorization changed; review before resuming');
      const token = crypto.randomBytes(32).toString('hex'),
        until = this.now() + LEASE;
      this.db
        .prepare("UPDATE jobs SET state='running',updated=? WHERE id=?")
        .run(this.now(), job.id);
      this.db
        .prepare(
          'UPDATE queue_inbox SET token_hash=?,lease_until=?,generation=generation+1 WHERE job_id=?',
        )
        .run(digest(token), until, job.id);
      this.store.event(job.id, 'queue.worker_claimed', {});
      return { id: job.id, token, leaseUntil: until, request: payload.request };
    });
  }
  attempt(input) {
    const current = this.input(input.id, input.route);
    if (
      !hex(input.token) ||
      current.job.state !== 'running' ||
      current.item.token_hash !== digest(input.token) ||
      current.item.lease_until < this.now()
    )
      throw Error('Worker claim is stale or expired');
    this.store.authorize({
      feature: current.job.feature,
      provider: current.job.provider,
      revision: current.job.revision,
    });
    return current;
  }
  renew(input) {
    exact(input, ['id', 'route', 'token']);
    this.maintain();
    return this.store.transaction(() => {
      this.attempt(input);
      const until = this.now() + LEASE;
      this.db
        .prepare('UPDATE queue_inbox SET lease_until=? WHERE job_id=?')
        .run(until, input.id);
      return { leaseUntil: until };
    });
  }
  // 4. Commit the result separately from delivery; a stored reply is not a resend.
  result(input) {
    exact(input, ['id', 'route', 'token', 'result', 'format']);
    if (!['json', 'text'].includes(input.format))
      throw Error('Invalid queue output format');
    exact(
      input.result,
      input.result?.kind === 'inline'
        ? ['kind', 'value']
        : ['kind', 'id', 'sha256'],
    );
    this.maintain();
    return this.store.transaction(() => {
      const { job, item } = this.attempt(input);
      let responseDigest,
        assetId = null;
      if (input.result.kind === 'inline') {
        json(input.result.value, INLINE);
        if (input.format === 'text' && typeof input.result.value !== 'string')
          throw Error('Text output must be a string');
        responseDigest = digest(input.result.value);
      } else if (
        input.result.kind === 'asset' &&
        uuid(input.result.id) &&
        hex(input.result.sha256)
      ) {
        const raw = this.db
          .prepare('SELECT manifest FROM assets WHERE id=?')
          .get(input.result.id);
        if (!raw) throw Error('Queue output asset not found');
        const asset = JSON.parse(raw.manifest);
        if (
          asset.ownerId !== 'queue:' + job.id ||
          asset.audienceId !== 'queue:' + item.route_hash ||
          asset.mime !== 'application/json' ||
          asset.bytes > MAX_RESULT ||
          asset.index.length > 1024 ||
          asset.sha256 !== input.result.sha256
        )
          throw Error('Queue output asset audience or digest mismatch');
        responseDigest = asset.sha256;
        assetId = asset.id;
      } else throw Error('Invalid queue output');
      const id = crypto.randomUUID(),
        body = this.seal(
          input.result,
          'outbox:' +
            id +
            ':' +
            job.id +
            ':' +
            item.route_hash +
            ':' +
            responseDigest +
            ':' +
            input.format,
        ),
        at = this.now();
      this.db
        .prepare(
          'INSERT INTO queue_outbox(id,job_id,route_hash,body,digest,format,state,asset_id,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?)',
        )
        .run(
          id,
          job.id,
          item.route_hash,
          body,
          responseDigest,
          input.format,
          'ready',
          assetId,
          at,
          at,
        );
      this.db
        .prepare(
          "UPDATE jobs SET state='completed',receipt=?,updated=? WHERE id=?",
        )
        .run(
          JSON.stringify({ code: 'result_durable', evidenceId: id }),
          at,
          job.id,
        );
      this.db
        .prepare(
          'UPDATE queue_inbox SET token_hash=NULL,lease_until=NULL WHERE job_id=?',
        )
        .run(job.id);
      this.store.event(job.id, 'queue.result_prepared', { outboxId: id });
      return { id, jobId: job.id, state: 'ready' };
    });
  }
  fail(input) {
    exact(input, ['id', 'route', 'token', 'state']);
    if (
      !['failed', 'waiting_user', 'outcome_unknown', 'cancelled'].includes(
        input.state,
      )
    )
      throw Error('Invalid queue failure outcome');
    this.maintain();
    return this.store.transaction(() => {
      const { job } = this.attempt(input);
      this.db
        .prepare(
          "UPDATE jobs SET state=?,reason='provider_interrupted',updated=? WHERE id=?",
        )
        .run(input.state, this.now(), job.id);
      this.db
        .prepare(
          'UPDATE queue_inbox SET token_hash=NULL,lease_until=NULL WHERE job_id=?',
        )
        .run(job.id);
      this.store.event(job.id, 'queue.provider_interrupted', {
        state: input.state,
      });
      return { id: job.id, state: input.state };
    });
  }
  output(id, destination) {
    if (!uuid(id)) throw Error('Invalid outbox identifier');
    const row = this.db
      .prepare('SELECT * FROM queue_outbox WHERE id=?')
      .get(id);
    if (!row || row.route_hash !== digest(route(destination)))
      throw Error('Outbox route denied');
    return row;
  }
  take(input) {
    exact(input, ['jobId', 'route', 'claim']);
    if (typeof input.claim !== 'boolean')
      throw Error('Explicit delivery mode required');
    this.maintain();
    return this.store.transaction(() => {
      const { job } = this.input(input.jobId, input.route),
        row = this.db
          .prepare('SELECT * FROM queue_outbox WHERE job_id=?')
          .get(job.id);
      if (!row || row.state !== 'ready')
        throw Error(
          'Saved output is not ready; uncertain delivery requires reconciliation',
        );
      this.store.authorize({
        feature: job.feature,
        provider: job.provider,
        revision: job.revision,
      });
      const descriptor = this.open(
        row.body,
        'outbox:' +
          row.id +
          ':' +
          job.id +
          ':' +
          row.route_hash +
          ':' +
          row.digest +
          ':' +
          row.format,
      );
      const token = input.claim ? crypto.randomBytes(32).toString('hex') : null;
      if (input.claim) {
        this.db
          .prepare(
            "UPDATE queue_outbox SET state='claimed',token_hash=?,lease_until=?,generation=generation+1,updated=? WHERE id=?",
          )
          .run(digest(token), this.now() + LEASE, this.now(), row.id);
        this.store.event(job.id, 'queue.output_claimed', { outboxId: row.id });
      }
      return {
        id: row.id,
        jobId: job.id,
        digest: row.digest,
        format: row.format,
        descriptor,
        token,
      };
    });
  }
  ack(input) {
    exact(input, ['id', 'route', 'token', 'digest']);
    return this.store.transaction(() => {
      const row = this.output(input.id, input.route);
      if (
        !hex(input.token) ||
        row.token_hash !== digest(input.token) ||
        row.digest !== input.digest
      )
        throw Error('Delivery acknowledgement does not match the claim');
      if (row.state === 'delivered')
        return { id: row.id, state: 'delivered', duplicate: true };
      if (!['claimed', 'uncertain'].includes(row.state))
        throw Error('Delivery was not claimed');
      this.delivered(row, 'queue.output_acknowledged');
      return { id: row.id, state: 'delivered' };
    });
  }
  // 5. A matching durable message can prove delivery without sending it again.
  adopt(input) {
    // Trusted local host bookkeeping only. Future remote APIs must not expose this method.
    exact(input, ['id', 'route', 'digest', 'proofRef']);
    if (!ref(input.proofRef))
      throw Error('A durable local message reference is required');
    return this.store.transaction(() => {
      const row = this.output(input.id, input.route);
      if (
        row.digest !== input.digest ||
        !['claimed', 'uncertain', 'delivered'].includes(row.state)
      )
        throw Error('Saved message does not match a claimed output');
      const duplicate = row.state === 'delivered';
      if (!duplicate)
        this.delivered(row, 'queue.output_adopted', input.proofRef);
      return { id: row.id, state: 'delivered', duplicate };
    });
  }
  delivered(row, kind, proofRef) {
    this.db
      .prepare("UPDATE queue_outbox SET state='delivered',updated=? WHERE id=?")
      .run(this.now(), row.id);
    this.store.event(row.job_id, kind, {
      outboxId: row.id,
      ...(proofRef ? { proofRef } : {}),
    });
  }
  release(input) {
    exact(input, ['id', 'route', 'revision', 'digest']);
    return this.store.transaction(() => {
      const row = this.output(input.id, input.route),
        job = this.store.job(row.job_id);
      if (row.state !== 'held' || row.digest !== input.digest)
        throw Error('Only an undelivered held result can be reauthorized');
      this.store.authorize({
        feature: job.feature,
        provider: job.provider,
        revision: input.revision,
      });
      this.db
        .prepare('UPDATE jobs SET revision=? WHERE id=?')
        .run(input.revision, job.id);
      this.db
        .prepare("UPDATE queue_outbox SET state='ready',updated=? WHERE id=?")
        .run(this.now(), row.id);
      this.store.event(job.id, 'queue.output_reauthorized', {
        outboxId: row.id,
      });
      return { id: row.id, state: 'ready' };
    });
  }
  cancel(input) {
    exact(input, ['id', 'route']);
    return this.store.transaction(() => {
      const { job } = this.input(input.id, input.route),
        out = this.db
          .prepare('SELECT * FROM queue_outbox WHERE job_id=?')
          .get(job.id);
      if (out) {
        if (['ready', 'held'].includes(out.state))
          this.db
            .prepare(
              "UPDATE queue_outbox SET state='cancelled',updated=? WHERE id=?",
            )
            .run(this.now(), out.id);
        else if (out.state === 'claimed')
          this.db
            .prepare(
              "UPDATE queue_outbox SET state='uncertain',updated=? WHERE id=?",
            )
            .run(this.now(), out.id);
        const state = this.db
          .prepare('SELECT state FROM queue_outbox WHERE id=?')
          .get(out.id).state;
        if (state !== out.state)
          this.store.event(job.id, 'queue.output_cancelled', {
            outboxId: out.id,
            state,
          });
        return { id: job.id, state };
      }
      if (!['queued', 'running', 'waiting_user'].includes(job.state))
        throw Error('This operation requires outcome reconciliation');
      const state =
        job.state === 'running' && job.effect !== 'read'
          ? 'outcome_unknown'
          : 'cancelled';
      this.db
        .prepare(
          "UPDATE jobs SET state=?,reason='owner_cancelled',updated=? WHERE id=?",
        )
        .run(state, this.now(), job.id);
      this.invalidate();
      this.store.event(job.id, 'queue.cancelled', { state });
      return { id: job.id, state };
    });
  }
  // 6. Recovery projection exposes identifiers only. Broken scope fails closed.
  recovery(chatId = null) {
    this.maintain();
    const items = [];
    for (const row of this.db
      .prepare(
        "SELECT j.id,j.feature,j.provider,j.effect,j.state,j.updated,i.body,i.route_hash,j.digest,o.id AS outboxId,o.state AS outputState,o.updated AS outputUpdated FROM jobs j LEFT JOIN queue_inbox i ON i.job_id=j.id LEFT JOIN queue_outbox o ON o.job_id=j.id WHERE j.state='outcome_unknown' OR o.state IN ('uncertain','held')",
      )
      .all()) {
      let scope = null,
        tool = null,
        scopeUnknown = true;
      try {
        this.requireKey();
        if (row.body) {
          const payload = this.open(
            row.body,
            'inbox:' + row.id + ':' + row.route_hash + ':' + row.digest,
          );
          if (
            digest(payload.route) !== row.route_hash ||
            digest(payload.binding) !==
              digest({
                feature: row.feature,
                provider: row.provider,
                effect: row.effect,
              })
          )
            throw Error('Recovery scope changed');
          scope = payload.route.chatId || null;
          tool = payload.request.name;
          scopeUnknown = !scope;
        }
      } catch {}
      if (chatId && scope && scope !== chatId) continue;
      if (row.state === 'outcome_unknown')
        items.push({
          kind: 'capability',
          id: row.id,
          chatId: scope,
          feature: row.feature,
          provider: row.provider,
          tool,
          effect: row.effect,
          state: row.state,
          updated: row.updated,
          scopeUnknown,
        });
      if (['uncertain', 'held'].includes(row.outputState))
        items.push({
          kind: 'delivery',
          id: row.outboxId,
          jobId: row.id,
          chatId: scope,
          feature: row.feature,
          provider: row.provider,
          tool,
          effect: row.effect,
          state: row.outputState,
          updated: row.outputUpdated,
          scopeUnknown,
        });
    }
    return {
      blocked: items.length > 0,
      total: items.length,
      globalBlocked: items.some((i) => !i.chatId),
      affectedChatIds: [...new Set(items.map((i) => i.chatId).filter(Boolean))],
      truncated: items.length > 100,
      items: items.slice(0, 100),
    };
  }
  assertRecovery(chatId) {
    if (this.recovery(chatId).blocked) {
      const e = Error(
        'Review unresolved tool effects or saved-reply delivery before continuing this conversation',
      );
      e.code = 'RECOVERY_REQUIRED';
      throw e;
    }
  }
  // 7. Owner review cancels only the outbox delivery, never the external operation.
  discardOutput(input) {
    exact(input, ['id', 'expectedUpdated', 'note']);
    if (
      !uuid(input.id) ||
      !Number.isSafeInteger(input.expectedUpdated) ||
      typeof input.note !== 'string' ||
      input.note.trim().length < 20 ||
      input.note.length > 4000
    )
      throw Error(
        'Provide the current saved-reply review and a verification note',
      );
    return this.store.transaction(() => {
      const row = this.db
        .prepare('SELECT * FROM queue_outbox WHERE id=?')
        .get(input.id);
      if (
        !row ||
        !['uncertain', 'held'].includes(row.state) ||
        row.updated !== input.expectedUpdated
      )
        throw Error('Saved reply changed; refresh recovery review');
      this.db
        .prepare(
          "UPDATE queue_outbox SET state='cancelled',updated=? WHERE id=?",
        )
        .run(this.now(), row.id);
      this.store.event(row.job_id, 'queue.delivery_discarded_by_owner', {
        outboxId: row.id,
        evidenceId: digest(input.note.trim()),
        remoteOperationUnchanged: true,
      });
      return { discarded: true, remoteOperationUnchanged: true };
    });
  }
  summary() {
    this.maintain();
    const attention = this.db
      .prepare(
        "SELECT o.id,o.job_id AS jobId,j.feature,j.provider,o.state,o.updated FROM queue_outbox o JOIN jobs j ON j.id=o.job_id WHERE o.state IN ('uncertain','held') ORDER BY o.updated DESC LIMIT 100",
      )
      .all()
      .map((item) => {
        if (!this.key) return item;
        try {
          const raw = this.db
              .prepare('SELECT * FROM queue_inbox WHERE job_id=?')
              .get(item.jobId),
            job = this.store.job(item.jobId),
            payload = this.open(
              raw.body,
              'inbox:' + job.id + ':' + raw.route_hash + ':' + job.digest,
            );
          return {
            ...item,
            ...(payload.route.chatId ? { chatId: payload.route.chatId } : {}),
          };
        } catch {
          return item;
        }
      });
    return {
      available: !!this.key,
      inbox: this.db.prepare('SELECT count(*) AS n FROM queue_inbox').get().n,
      outputStates: this.db
        .prepare(
          'SELECT state,count(*) AS count FROM queue_outbox GROUP BY state',
        )
        .all(),
      attention,
    };
  }
}
module.exports = { QueueJournal, route, digest, INLINE, MAX_RESULT };
