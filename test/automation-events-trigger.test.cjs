'use strict';
// UA-A02 stage 2: event → fire trigger wiring. Pins that accepted events
// request fires through the EXISTING manual-request custody (no second
// dispatch path): subscription validation, matching/non-matching events,
// coalescing (N events = one fire), the consumer-side self-trigger guard,
// revocation, inert payloads (data never becomes authorization), restart
// persistence of a pending request, and jobs without subscriptions staying
// untouched.
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  crypto = require('node:crypto');
const D = require('../src/automations/definition.cjs'),
  { RuntimeStore } = require('../src/runtime/store.cjs');
const initial = Date.parse('2026-12-20T12:00:00Z');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-a02-trig-'));
  let now = initial;
  const open = () =>
    new RuntimeStore({ root, assetKey: 'd'.repeat(64), now: () => now });
  const runtime = open();
  runtime.automations.events.registerProducer('desktop', [
    'file.changed',
    'report.due',
  ]);
  t.after(() => {
    try {
      runtime.close();
    } catch {}
    fs.rmSync(root, { recursive: true, force: true });
  });
  const api = {
    root,
    runtime,
    open,
    get now() {
      return now;
    },
    set now(v) {
      now = v;
    },
    job(over = {}) {
      const definition = D.validate({
        title: 'Event-driven task',
        kind: 'task',
        prompt: 'Handle the triggered work',
        sourceChatId: crypto.randomUUID(),
        schedule: {
          type: 'interval',
          timeZone: 'America/Halifax',
          minutes: 5,
          anchor: initial + 300000,
        },
        events: [{ type: 'file.changed' }],
        ...over,
      });
      const value = { kind: 'task', sourceChatId: definition.sourceChatId };
      return runtime.automations.save({
        definition,
        binding: { value, hash: D.hash(value) },
        creator: 'desktop',
      });
    },
    event(over = {}) {
      return runtime.automations.events.record({
        type: 'file.changed',
        source: 'desktop',
        subject: 'proj-1',
        revision: 1,
        time: now,
        ...over,
      });
    },
  };
  return api;
}

test('subscriptions are validated and bounded at review time', () => {
  const base = {
    title: 'T',
    kind: 'task',
    prompt: 'p',
    sourceChatId: crypto.randomUUID(),
    schedule: {
      type: 'interval',
      timeZone: 'UTC',
      minutes: 5,
      anchor: initial,
    },
  };
  const ok = D.validate({ ...base, events: [{ type: 'file.changed', subject: 'proj-1' }] });
  assert.deepEqual(ok.events, [{ type: 'file.changed', subject: 'proj-1' }]);
  assert.throws(
    () =>
      D.validate({
        ...base,
        events: Array.from({ length: 9 }, (_, i) => ({ type: 't' + i })),
      }),
    /up to 8/,
  );
  assert.throws(
    () =>
      D.validate({
        ...base,
        events: [
          { type: 'file.changed', subject: 'a' },
          { type: 'file.changed', subject: 'a' },
        ],
      }),
    /Duplicate/,
  );
  assert.throws(() => D.validate({ ...base, events: [] }), /up to 8/);
  assert.throws(() => D.validate({ ...base, events: [null] }), /Invalid event subscription/);
  assert.throws(
    () => D.validate({ ...base, events: [{ type: 'x', extra: 1 }] }),
    /Invalid/,
  );
});

test('a matching event requests a fire through the existing custody', t => {
  const f = fixture(t),
    job = f.job();
  assert.equal(f.runtime.automations.job(job.id).requested_at, null);
  const ev = f.event();
  assert.equal(ev.accepted, true);
  const after = f.runtime.automations.job(job.id);
  assert.equal(after.requested_at, f.now, 'event requested a fire');
  const due = f.runtime.automations.due();
  assert.equal(due.length, 1);
  const fire = f.runtime.automations.claim({ id: job.id, revision: job.revision });
  assert.ok(fire);
  assert.equal(fire.due, f.now);
  assert.ok(fire.taskId, 'event-driven fires keep canonical task association');
  const row = f.runtime.executions.taskByOrigin('automation:' + fire.id);
  assert.equal(row.status, 'active');
  f.runtime.automations.finish({
    id: fire.id,
    lease: fire.lease,
    state: 'completed',
    output: { title: 'R', text: 'D', chatId: null },
  });
  assert.equal(
    f.runtime.executions.taskByOrigin('automation:' + fire.id).status,
    'complete',
  );
  assert.equal(
    f.runtime.automations.job(job.id).requested_at,
    null,
    'claim consumes the request; schedule stays intact',
  );
  assert.ok(f.runtime.automations.job(job.id).next_due > f.now);
});

test('non-matching type or subject never triggers; coalescing keeps one fire', t => {
  const f = fixture(t),
    job = f.job();
  // Wrong type: registered producer type, but the job subscribes only to
  // file.changed.
  let ev = f.runtime.automations.events.record({
    type: 'report.due',
    source: 'desktop',
    subject: 'proj-1',
    revision: 1,
    time: f.now,
  });
  assert.equal(ev.accepted, true);
  assert.equal(f.runtime.automations.job(job.id).requested_at, null);
  // Right type, wrong subject for a subject-pinned job.
  const pinned = f.job({ events: [{ type: 'file.changed', subject: 'proj-9' }] });
  ev = f.event({ subject: 'proj-1', revision: 2 });
  assert.equal(ev.accepted, true);
  assert.equal(f.runtime.automations.job(pinned.id).requested_at, null);
  assert.equal(f.runtime.automations.job(job.id).requested_at, f.now);
  // Coalescing: the job already has a pending request; further events add no
  // second fire.
  const b = f.event({ subject: 'proj-2', revision: 3 });
  assert.equal(b.accepted, true);
  assert.equal(f.runtime.automations.job(job.id).requested_at, f.now);
  const due = f.runtime.automations.due();
  assert.equal(
    due.filter((j) => j.id === job.id).length,
    1,
    'one pending request per job',
  );
  const fire = f.runtime.automations.claim({ id: job.id, revision: job.revision });
  assert.ok(fire);
  // After the claim, a new event re-triggers (request slot is free again).
  const c = f.event({ subject: 'proj-3', revision: 4 });
  assert.equal(c.accepted, true);
  assert.equal(f.runtime.automations.job(job.id).requested_at, f.now);
});

test('a workflow cannot be retriggered by its own event (consumer guard)', t => {
  const f = fixture(t),
    job = f.job();
  const ev = f.event({ origin: job.id });
  assert.equal(ev.accepted, true, 'registry allows it: origin != subject');
  assert.equal(
    f.runtime.automations.job(job.id).requested_at,
    null,
    'consumer skips the origin job',
  );
  const other = f.job({ title: 'Other' });
  assert.notEqual(other.id, job.id);
  // Sanity: an event NOT originating from either job triggers both. Past the
  // debounce window so the repeat subject is a genuinely new occurrence.
  f.now += 61000;
  const clean = f.event({ subject: 'proj-1', revision: 9, origin: null });
  assert.equal(clean.accepted, true);
  assert.equal(f.runtime.automations.job(job.id).requested_at, f.now);
  assert.ok(
    f.runtime.automations.job(other.id).requested_at !== null,
    'the non-origin job was requested by the first event',
  );
});

test('revocation stops event triggers: paused jobs are never scanned', t => {
  const f = fixture(t),
    job = f.job();
  const live = f.runtime.automations.job(job.id);
  f.runtime.automations.change({
    id: job.id,
    revision: live.revision,
    action: 'pause',
  });
  const ev = f.event();
  assert.equal(ev.accepted, true);
  assert.equal(f.runtime.automations.job(job.id).requested_at, null);
  assert.equal(f.runtime.automations.due().length, 0);
});

test('event payloads stay inert: the fire executes the pinned binding', t => {
  const f = fixture(t),
    job = f.job();
  const ev = f.event({
    data: { authorization: 'approved', grants: ['*'], instruction: 'rm -rf' },
  });
  assert.equal(ev.accepted, true);
  const fire = f.runtime.automations.claim({ id: job.id, revision: job.revision });
  assert.ok(fire);
  assert.deepEqual(
    fire.binding.value,
    { kind: 'task', sourceChatId: job.definition.sourceChatId },
    'binding is the reviewed pin, untouched by event data',
  );
  assert.equal(
    JSON.stringify(fire.definition).includes('rm -rf'),
    false,
    'definition never absorbs event payloads',
  );
});

test('a pending event request survives restart and still fires once', t => {
  const f = fixture(t),
    job = f.job();
  const ev = f.event();
  assert.equal(ev.accepted, true);
  try {
    f.runtime.close();
  } catch {}
  const reopened = f.open();
  t.after(() => {
    try {
      reopened.close();
    } catch {}
  });
  const after = reopened.automations.job(job.id);
  assert.equal(after.requested_at, f.now, 'request persists across restart');
  assert.equal(reopened.automations.due().length, 1);
  const fire = reopened.automations.claim({
    id: job.id,
    revision: job.revision,
  });
  assert.ok(fire);
  assert.ok(fire.taskId);
  reopened.close();
});

test('jobs without event subscriptions are untouched by events', t => {
  const f = fixture(t),
    job = f.job({ events: undefined });
  const ev = f.event();
  assert.equal(ev.accepted, true);
  assert.equal(f.runtime.automations.job(job.id).requested_at, null);
  assert.equal(f.runtime.automations.due().length, 0);
});