'use strict';
// UA-A02: durable, bounded event registry for automation triggers. Event
// payloads are data, never authorization — the host decides what (if
// anything) an event triggers. Policy violations are returned to the caller
// as {accepted:false, reason}, never thrown: a storm degrades, it does not
// crash. Identity is assigned here (registry-issued ids), dedupe is enforced
// by a UNIQUE key, and all windows use the registry clock so a backward
// clock jump can only make limits more conservative.
const crypto = require('node:crypto');
const MAX_EVENTS = 5000;
const boundText = (v, name, max) => {
  if (typeof v !== 'string' || !v.trim() || v.length > max)
    throw Error('Invalid event ' + name);
  return v.trim();
};
class EventRegistry {
  constructor(runtime, options = {}) {
    this.r = runtime;
    this.db = runtime.db;
    const int = (v, d, min, max) => {
      if (v === undefined) return d;
      if (!Number.isSafeInteger(v) || v < min || v > max)
        throw Error('Invalid event registry option');
      return v;
    };
    this.debounceMs = int(options.debounceMs, 60000, 0, 3600000);
    this.rateLimit = int(options.rateLimit, 10, 1, 1000);
    this.rateWindowMs = int(options.rateWindowMs, 300000, 1000, 86400000);
    this.maxDepth = int(options.maxDepth, 8, 0, 64);
    // UA-A02 stage 2: host/runtime-wired trigger callback invoked INSIDE the
    // record transaction after the INSERT — event and trigger are atomic.
    // Never model-controlled; a throwing callback rolls back the event.
    if (options.onAccepted !== undefined && typeof options.onAccepted !== 'function')
      throw Error('Invalid event trigger callback');
    this.onAccepted = options.onAccepted || null;
    this.producers = new Map();
    this.db.exec(`CREATE TABLE IF NOT EXISTS automation_events(id TEXT PRIMARY KEY,type TEXT NOT NULL,source TEXT NOT NULL,subject TEXT NOT NULL,revision INTEGER NOT NULL,time INTEGER NOT NULL,parent TEXT,dedupe_key TEXT NOT NULL UNIQUE,body TEXT NOT NULL,created INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS automation_events_subject ON automation_events(subject,time DESC);
 CREATE INDEX IF NOT EXISTS automation_events_storm ON automation_events(source,type,time DESC);`);
  }
  // Host-owned producer registration — never model-controlled.
  registerProducer(id, types) {
    const producer = boundText(id, 'producer', 200);
    if (!Array.isArray(types) || !types.length || types.length > 32)
      throw Error('Invalid event producer types');
    const allowed = types.map((t) => boundText(t, 'event type', 64));
    if (new Set(allowed).size !== allowed.length)
      throw Error('Duplicate event producer types');
    if (this.producers.has(producer))
      throw Error('Event producer already registered');
    this.producers.set(producer, new Set(allowed));
    return { producer, types: allowed };
  }
  // Causal ancestry: parent must pre-exist; the walk counts the whole
  // ancestor chain (maxDepth = maximum chain length) with a visited set so a
  // corrupted/legacy cycle degrades to a rejection, never a hang.
  ancestry(parent) {
    const visited = new Set([parent]);
    let current = parent,
      depth = 0;
    while (current !== null && current !== undefined) {
      const row = this.db
        .prepare('SELECT id,parent FROM automation_events WHERE id=?')
        .get(current);
      if (!row) return { reason: 'unknown_parent' };
      depth += 1;
      if (depth > this.maxDepth) return { reason: 'depth_exceeded' };
      if (row.parent === null || row.parent === undefined) break;
      if (visited.has(row.parent)) return { reason: 'cycle' };
      visited.add(row.parent);
      current = row.parent;
    }
    return { depth };
  }
  record(input = {}) {
    const {
      type,
      source,
      subject,
      revision,
      time,
      parent = null,
      origin = null,
      data = null,
    } = input;
    const eventType = boundText(type, 'type', 64),
      producer = boundText(source, 'source', 200),
      target = boundText(subject, 'subject', 400);
    if (!Number.isSafeInteger(revision) || revision < 0 || revision > 1e9)
      throw Error('Invalid event revision');
    if (!Number.isSafeInteger(time) || time < 0)
      throw Error('Invalid event time');
    if (parent !== null && (typeof parent !== 'string' || parent.length > 64))
      throw Error('Invalid event parent');
    if (origin !== null && (typeof origin !== 'string' || origin.length > 200))
      throw Error('Invalid event origin');
    if (
      data !== null &&
      Buffer.byteLength(JSON.stringify(data)) > 16000
    )
      throw Error('Event payload exceeds its budget');
    const allowed = this.producers.get(producer);
    if (!allowed) return { accepted: false, reason: 'unregistered_producer' };
    if (!allowed.has(eventType))
      return { accepted: false, reason: 'unknown_type' };
    if (origin !== null && origin === target)
      return { accepted: false, reason: 'self_trigger' };
    const dedupeKey = [producer, eventType, target, revision].join('|'),
      now = this.r.now();
    return this.r.transaction(() => {
      const existing = this.db
        .prepare('SELECT id FROM automation_events WHERE dedupe_key=?')
        .get(dedupeKey);
      if (existing)
        return { accepted: false, reason: 'duplicate', id: existing.id };
      if (parent !== null) {
        const walk = this.ancestry(parent);
        if (walk.reason) return { accepted: false, ...walk };
      }
      if (this.debounceMs > 0) {
        const last = this.db
          .prepare(
            'SELECT id,created FROM automation_events WHERE source=? AND type=? AND subject=? ORDER BY created DESC LIMIT 1',
          )
          .get(producer, eventType, target);
        if (last && now - last.created < this.debounceMs)
          return { accepted: false, reason: 'debounced', id: last.id };
      }
      const windowStart = now - this.rateWindowMs;
      const storms = this.db
        .prepare(
          'SELECT count(*) n FROM automation_events WHERE source=? AND type=? AND created>?',
        )
        .get(producer, eventType, windowStart).n;
      if (storms >= this.rateLimit)
        return { accepted: false, reason: 'rate_limited' };
      const id = crypto.randomUUID();
      const envelope = {
        id,
        type: eventType,
        source: producer,
        subject: target,
        revision,
        time,
        parent,
        origin,
        data,
      };
      this.db
        .prepare(
          'INSERT INTO automation_events(id,type,source,subject,revision,time,parent,dedupe_key,body,created) VALUES (?,?,?,?,?,?,?,?,?,?)',
        )
        .run(
          id,
          eventType,
          producer,
          target,
          revision,
          time,
          parent,
          dedupeKey,
          this.r.queue.seal(envelope, 'automation-event:' + id),
          now,
        );
      if (this.onAccepted) this.onAccepted(envelope);
      const total = this.db
        .prepare('SELECT count(*) n FROM automation_events')
        .get().n;
      if (total > MAX_EVENTS)
        this.db
          .prepare(
            'DELETE FROM automation_events WHERE id NOT IN (SELECT id FROM automation_events ORDER BY created DESC LIMIT ?)',
          )
          .run(MAX_EVENTS);
      return { accepted: true, id, event: envelope };
    });
  }
  // Bounded diagnostic read — never unbounded history.
  recent({ subject = null, limit = 20 } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100)
      throw Error('Invalid event query limit');
    const rows =
      subject === null
        ? this.db
            .prepare(
              'SELECT id,body FROM automation_events ORDER BY created DESC LIMIT ?',
            )
            .all(limit)
        : this.db
            .prepare(
              'SELECT id,body FROM automation_events WHERE subject=? ORDER BY created DESC LIMIT ?',
            )
            .all(subject, limit);
    return rows.map((row) =>
      this.r.queue.open(row.body, 'automation-event:' + row.id),
    );
  }
  stats() {
    return this.db
      .prepare(
        'SELECT type,count(*) n FROM automation_events GROUP BY type ORDER BY n DESC LIMIT 32',
      )
      .all();
  }
}
module.exports = { EventRegistry, MAX_EVENTS };