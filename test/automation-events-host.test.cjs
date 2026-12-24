'use strict';
// UA-A02 stage 3: host plumbing — bootstrap producer registration and the
// event-recording RPC surface. Pins the fail-closed registration boundary
// (malformed/duplicate lists throw), the inert default (no producers → every
// record is unregistered_producer), and drift-guards the worker RPC + boot
// wiring so the host surface cannot silently lose the event path.
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { RuntimeStore } = require('../src/runtime/store.cjs');
const initial = Date.parse('2026-12-20T12:00:00Z');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-a02-host-'));
  const runtime = new RuntimeStore({
    root,
    assetKey: 'd'.repeat(64),
    now: () => initial,
  });
  t.after(() => {
    try {
      runtime.close();
    } catch {}
    fs.rmSync(root, { recursive: true, force: true });
  });
  return runtime;
}

test('bootstrap registration is the only producer path and is fail-closed', t => {
  const r = fixture(t);
  // Valid list registers; the same registry the qualified tests use accepts.
  assert.equal(
    r.automations.registerEventProducers([
      { id: 'desktop', types: ['file.changed', 'report.due'] },
    ]),
    1,
  );
  const ok = r.automations.events.record({
    type: 'file.changed',
    source: 'desktop',
    subject: 'proj-1',
    revision: 1,
    time: initial,
  });
  assert.equal(ok.accepted, true);
  // Malformed lists fail the boot path instead of half-registering.
  assert.throws(
    () => r.automations.registerEventProducers('desktop'),
    /Invalid event producer list/,
  );
  assert.throws(
    () =>
      r.automations.registerEventProducers(
        Array.from({ length: 9 }, (_, i) => ({ id: 'p' + i, types: ['x'] })),
      ),
    /Invalid event producer list/,
  );
  assert.throws(
    () => r.automations.registerEventProducers([null]),
    /Invalid event producer/,
  );
  assert.throws(
    () => r.automations.registerEventProducers([{ id: '', types: ['x'] }]),
    /Invalid event producer/,
  );
  assert.throws(
    () => r.automations.registerEventProducers([{ id: 'desktop', types: ['file.changed'] }]),
    /already registered/,
  );
  // A second, distinct producer coexists.
  r.automations.registerEventProducers([{ id: 'watcher', types: ['file.changed'] }]);
  const wrongType = r.automations.events.record({
    type: 'shell.exec',
    source: 'watcher',
    subject: 'proj-1',
    revision: 2,
    time: initial,
  });
  assert.deepEqual(wrongType, { accepted: false, reason: 'unknown_type' });
});

test('with no producers registered the default is inert and fail-closed', t => {
  const r = fixture(t);
  const blocked = r.automations.events.record({
    type: 'file.changed',
    source: 'desktop',
    subject: 'proj-1',
    revision: 1,
    time: initial,
  });
  assert.deepEqual(blocked, { accepted: false, reason: 'unregistered_producer' });
  assert.equal(
    r.db.prepare('SELECT count(*) n FROM automation_events').get().n,
    0,
  );
});

test('worker surface keeps the event path: RPC + boot wiring drift guard', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', 'src', 'runtime', 'worker.cjs'),
    'utf8',
  );
  assert.ok(
    source.includes('automationEventRecord:p=>store.automations.events.record(p)'),
    'event-recording RPC must stay on the worker surface',
  );
  assert.ok(
    source.includes(
      'store.eventProducers = require(\'../automations/producers.cjs\').createEventProducers(store.automations.events)',
    ),
    'the three real producers must be created against the live registry at boot',
  );
  assert.ok(
    source.includes(
      'store.automations.registerEventProducers([...store.eventProducers.list(), ...(value.eventProducers || [])])',
    ),
    'bootstrap producer registration must stay wired',
  );
  assert.ok(
    source.includes(
      "exact(value, ['root', 'token', 'policyFile', 'assetKey', 'speechBundle', 'visionBundle', 'eventProducers'])",
    ),
    'eventProducers must stay in the boot allowlist',
  );
  // No registration RPC may exist: producers are bootstrap-only, host-owned.
  assert.equal(
    source.includes('registerProducer'),
    false,
    'the worker RPC surface must never expose producer registration',
  );
});