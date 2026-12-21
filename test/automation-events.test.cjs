'use strict';
// UA-A02: durable bounded event registry + occurrence identity metadata.
// Pins the producer allowlist, dedupe/debounce/rate-limit/causal-depth/
// self-trigger policy rejections (returned, never thrown), restart
// persistence, storm bounding under clock jumps, fail-closed keyless stores,
// and that event payloads stay inert data. Plus the fire occurrence stamp
// (UTC + local schedule metadata) added at claim time.
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  crypto = require('node:crypto');
const D = require('../src/automations/definition.cjs'),
  { RuntimeStore } = require('../src/runtime/store.cjs'),
  { EventRegistry } = require('../src/automations/events.cjs');
const initial = Date.parse('2026-12-20T12:00:00Z');

function fixture(t, options = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-a02-'));
  let now = initial;
  const open = () =>
    new RuntimeStore({ root, assetKey: 'd'.repeat(64), now: () => now });
  const runtime = open();
  t.after(() => {
    try {
      runtime.close();
    } catch {}
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    root,
    runtime,
    open,
    get now() {
      return now;
    },
    set now(v) {
      now = v;
    },
    registry(custom = {}) {
      const reg = new EventRegistry(runtime, {
        debounceMs: 0,
        rateLimit: 1000,
        ...custom,
      });
      reg.registerProducer('desktop', ['file.changed', 'report.due']);
      return reg;
    },
  };
}

test('producer allowlist gates every event; accepted envelopes round-trip sealed', t => {
  const f = fixture(t),
    reg = f.registry();
  assert.throws(() => reg.registerProducer('desktop', ['x']), /already registered/);
  const bad = reg.record({
    type: 'file.changed',
    source: 'stranger',
    subject: 'job-1',
    revision: 1,
    time: f.now,
    data: { note: 'hello' },
  });
  assert.deepEqual(bad, { accepted: false, reason: 'unregistered_producer' });
  const wrongType = reg.record({
    type: 'shell.exec',
    source: 'desktop',
    subject: 'job-1',
    revision: 1,
    time: f.now,
  });
  assert.deepEqual(wrongType, { accepted: false, reason: 'unknown_type' });
  const ok = reg.record({
    type: 'file.changed',
    source: 'desktop',
    subject: 'job-1',
    revision: 1,
    time: f.now,
    data: { note: 'hello', grants: ['*'], authorization: 'approved' },
  });
  assert.equal(ok.accepted, true);
  assert.ok(ok.id);
  const back = reg.recent({ subject: 'job-1', limit: 5 });
  assert.equal(back.length, 1);
  assert.equal(back[0].id, ok.id);
  assert.deepEqual(back[0].data, {
    note: 'hello',
    grants: ['*'],
    authorization: 'approved',
  });
  assert.equal(
    JSON.stringify(reg.stats()),
    JSON.stringify([{ type: 'file.changed', n: 1 }]),
  );
});

test('dedupe is durable: same source/type/subject/revision records once', t => {
  const f = fixture(t),
    reg = f.registry();
  const first = reg.record({
    type: 'report.due',
    source: 'desktop',
    subject: 'job-1',
    revision: 3,
    time: f.now,
  });
  assert.equal(first.accepted, true);
  const dup = reg.record({
    type: 'report.due',
    source: 'desktop',
    subject: 'job-1',
    revision: 3,
    time: f.now + 1000,
  });
  assert.deepEqual(dup, {
    accepted: false,
    reason: 'duplicate',
    id: first.id,
  });
  assert.equal(
    f.runtime.db
      .prepare('SELECT count(*) n FROM automation_events')
      .get().n,
    1,
  );
  // Different revision = a new occurrence, not a duplicate.
  const next = reg.record({
    type: 'report.due',
    source: 'desktop',
    subject: 'job-1',
    revision: 4,
    time: f.now,
  });
  assert.equal(next.accepted, true);
  assert.notEqual(next.id, first.id);
});

test('debounce suppresses rapid repeats per source/type/subject, then releases', t => {
  const f = fixture(t, {}),
    reg = f.registry({ debounceMs: 60000 });
  const first = reg.record({
    type: 'file.changed',
    source: 'desktop',
    subject: 'job-1',
    revision: 1,
    time: f.now,
  });
  assert.equal(first.accepted, true);
  const fast = reg.record({
    type: 'file.changed',
    source: 'desktop',
    subject: 'job-1',
    revision: 2,
    time: f.now + 1000,
  });
  assert.deepEqual(fast, {
    accepted: false,
    reason: 'debounced',
    id: first.id,
  });
  // A different subject is a different stream — not debounced.
  const other = reg.record({
    type: 'file.changed',
    source: 'desktop',
    subject: 'job-2',
    revision: 1,
    time: f.now + 1000,
  });
  assert.equal(other.accepted, true);
  f.now += 60000;
  const released = reg.record({
    type: 'file.changed',
    source: 'desktop',
    subject: 'job-1',
    revision: 2,
    time: f.now,
  });
  assert.equal(released.accepted, true);
});

test('event storms stay bounded: rate limit caps accepted events per window', t => {
  const f = fixture(t),
    reg = f.registry({ rateLimit: 5, rateWindowMs: 300000 });
  let accepted = 0,
    limited = 0;
  for (let i = 0; i < 12; i++) {
    const res = reg.record({
      type: 'file.changed',
      source: 'desktop',
      subject: 'job-' + i,
      revision: 1,
      time: f.now,
    });
    if (res.accepted) accepted++;
    else if (res.reason === 'rate_limited') limited++;
    else assert.fail('unexpected reason ' + res.reason);
  }
  assert.equal(accepted, 5);
  assert.equal(limited, 7);
  assert.equal(
    f.runtime.db
      .prepare('SELECT count(*) n FROM automation_events')
      .get().n,
    5,
  );
  // Backward clock jump can only widen the window (more conservative), never
  // unbound accepts: further records stay rejected.
  f.now -= 600000;
  const afterJump = reg.record({
    type: 'file.changed',
    source: 'desktop',
    subject: 'job-99',
    revision: 1,
    time: f.now,
  });
  assert.equal(afterJump.accepted, false);
});

test('causal chains are bounded, unknown parents rejected, cycles never hang', t => {
  const f = fixture(t),
    reg = f.registry({ maxDepth: 2 });
  const root = reg.record({
    type: 'file.changed',
    source: 'desktop',
    subject: 'job-1',
    revision: 1,
    time: f.now,
  });
  const child = reg.record({
    type: 'report.due',
    source: 'desktop',
    subject: 'job-1',
    revision: 2,
    time: f.now,
    parent: root.id,
  });
  assert.equal(child.accepted, true);
  const missing = reg.record({
    type: 'report.due',
    source: 'desktop',
    subject: 'job-1',
    revision: 3,
    time: f.now,
    parent: crypto.randomUUID(),
  });
  assert.deepEqual(missing, { accepted: false, reason: 'unknown_parent' });
  // Depth cap: chain root -> child -> grand -> great-grand exceeds maxDepth 2.
  const grand = reg.record({
    type: 'report.due',
    source: 'desktop',
    subject: 'job-1',
    revision: 4,
    time: f.now,
    parent: child.id,
  });
  assert.equal(grand.accepted, true);
  const great = reg.record({
    type: 'report.due',
    source: 'desktop',
    subject: 'job-1',
    revision: 5,
    time: f.now,
    parent: grand.id,
  });
  assert.equal(great.reason, 'depth_exceeded');
  // A corrupted/legacy cycle row must degrade to a rejection, never a hang.
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  f.runtime.db
    .prepare(
      'INSERT INTO automation_events(id,type,source,subject,revision,time,parent,dedupe_key,body,created) VALUES (?,?,?,?,?,?,?,?,?,?)',
    )
    .run(
      a,
      'file.changed',
      'desktop',
      'job-1',
      10,
      f.now,
      b,
      'desktop|file.changed|job-1|10',
      f.runtime.queue.seal(
        { id: a, type: 'file.changed', source: 'desktop', subject: 'job-1', revision: 10, time: f.now, parent: b, origin: null, data: null },
        'automation-event:' + a,
      ),
      f.now,
    );
  f.runtime.db
    .prepare(
      'INSERT INTO automation_events(id,type,source,subject,revision,time,parent,dedupe_key,body,created) VALUES (?,?,?,?,?,?,?,?,?,?)',
    )
    .run(
      b,
      'file.changed',
      'desktop',
      'job-1',
      11,
      f.now,
      a,
      'desktop|file.changed|job-1|11',
      f.runtime.queue.seal(
        { id: b, type: 'file.changed', source: 'desktop', subject: 'job-1', revision: 11, time: f.now, parent: a, origin: null, data: null },
        'automation-event:' + b,
      ),
      f.now,
    );
  const cyclic = reg.record({
    type: 'report.due',
    source: 'desktop',
    subject: 'job-1',
    revision: 12,
    time: f.now,
    parent: a,
  });
  assert.equal(cyclic.reason, 'cycle');
});

test('a workflow cannot retrigger itself: origin === subject is rejected by default', t => {
  const f = fixture(t),
    reg = f.registry();
  const self = reg.record({
    type: 'file.changed',
    source: 'desktop',
    subject: 'automation-1',
    revision: 1,
    time: f.now,
    origin: 'automation-1',
  });
  assert.deepEqual(self, { accepted: false, reason: 'self_trigger' });
  const cross = reg.record({
    type: 'file.changed',
    source: 'desktop',
    subject: 'automation-2',
    revision: 1,
    time: f.now,
    origin: 'automation-1',
  });
  assert.equal(cross.accepted, true);
});

test('registry state survives restart: dedupe identity is durable', t => {
  const f = fixture(t);
  const first = f.runtime.automations.events;
  first.registerProducer('desktop', ['file.changed']);
  const ok = first.record({
    type: 'file.changed',
    source: 'desktop',
    subject: 'job-1',
    revision: 7,
    time: f.now,
  });
  assert.equal(ok.accepted, true);
  try {
    f.runtime.close();
  } catch {}
  const reopened = f.open();
  t.after(() => {
    try {
      reopened.close();
    } catch {}
  });
  const second = reopened.automations.events;
  second.registerProducer('desktop', ['file.changed']);
  const dup = second.record({
    type: 'file.changed',
    source: 'desktop',
    subject: 'job-1',
    revision: 7,
    time: f.now,
  });
  assert.deepEqual(dup, {
    accepted: false,
    reason: 'duplicate',
    id: ok.id,
  });
  reopened.close();
});

test('keyless stores fail closed: event recording requires the protected key', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-a02-keyless-'));
  const keyless = new RuntimeStore({ root });
  t.after(() => {
    try {
      keyless.close();
    } catch {}
    fs.rmSync(root, { recursive: true, force: true });
  });
  const reg = new EventRegistry(keyless);
  reg.registerProducer('desktop', ['file.changed']);
  assert.throws(
    () =>
      reg.record({
        type: 'file.changed',
        source: 'desktop',
        subject: 'job-1',
        revision: 1,
        time: Date.parse('2026-12-20T12:00:00Z'),
      }),
    /Protected queue key/,
  );
});

test('claimed fires carry occurrence identity: UTC due plus local schedule metadata', t => {
  const f = fixture(t);
  const definition = D.validate({
    title: 'Morning digest',
    kind: 'task',
    prompt: 'Summarize overnight results',
    sourceChatId: crypto.randomUUID(),
    schedule: {
      type: 'daily',
      timeZone: 'America/New_York',
      time: '09:00',
    },
  });
  const value = { kind: 'task' };
  const job = f.runtime.automations.save({
    definition,
    binding: { value, hash: D.hash(value) },
    creator: 'desktop',
  });
  const j = f.runtime.automations.job(job.id);
  f.now = j.next_due;
  const fire = f.runtime.automations.claim({ id: job.id, revision: job.revision });
  assert.ok(fire);
  const body = f.runtime.automations.fire(fire.id);
  assert.equal(body.occurrence.utc, fire.due);
  assert.equal(body.occurrence.timeZone, 'America/New_York');
  assert.match(body.occurrence.local, /T09:00$/);
  assert.equal(
    Date.parse(body.occurrence.local + ':00-05:00'),
    body.occurrence.utc,
  );
});