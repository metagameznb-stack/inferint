'use strict';
// Master doc item 2, step 2: desired/observed reconciliation. Pins the
// drift matrix against the real owned-service registry: not-adopted keeps
// legacy behaviour, discovered services stay visibility-only, stale grants
// and tampered executables are flagged for review (never recovery),
// desired-but-missing runners yield a budget-gated recover plan, exhausted
// persisted budgets hold, healthy running services are in-sync, running
// without desired state yields a stop plan, and the report never carries
// profile secrets.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { RunnerServiceRegistry } = require('../src/lifecycle/runner-services.cjs');
const { reconcile } = require('../src/lifecycle/reconcile.cjs');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-reconcile-'));
  t.after(() => { try { fs.rmSync(directory, { recursive: true, force: true }); } catch {} });
  const exe = path.join(directory, 'runner-bin');
  fs.writeFileSync(exe, 'reviewed-runner-bytes');
  let clock = 1000000;
  const services = new RunnerServiceRegistry({ root: path.join(directory, 'lifecycle'), now: () => clock });
  const profile = {
    id: 'profile-1', name: 'Test runner', runnerKind: 'llama.cpp',
    command: exe, args: ['--port', '1234'], cwd: directory,
    base: 'http://127.0.0.1:1234', recover: true, desiredRunning: true,
    environment: { API_KEY: 'super-secret-value' },
  };
  return { directory, exe, services, profile, advance: (ms) => { clock += ms; } };
}
const report = (services, profiles, observed) =>
  reconcile({ profiles, runnerServices: services, observed, now: () => 1000000 });

test('a profile with no registry record keeps legacy behaviour', (t) => {
  const { services, profile } = fixture(t);
  const { services: rows } = report(services, [profile], {});
  assert.equal(rows.length, 1);
  assert.equal(rows[0].verdict, 'not-adopted');
  assert.equal(rows[0].action, 'legacy');
});

test('an adopted healthy running service is in-sync', (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  const { services: rows } = report(services, [profile], { isRunning: (id) => id === profile.id, health: () => 'up' });
  assert.equal(rows[0].verdict, 'in-sync');
  assert.equal(rows[0].action, 'none');
});

test('desired-but-missing yields a budget-gated recover plan', (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  const { services: rows } = report(services, [profile], { isRunning: () => false });
  assert.equal(rows[0].verdict, 'missing');
  assert.equal(rows[0].action, 'recover');
});

test('recovery-disabled profiles hold instead of planning recovery', (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  const { services: rows } = report(services, [{ ...profile, recover: false }], { isRunning: () => false });
  assert.equal(rows[0].verdict, 'missing');
  assert.equal(rows[0].action, 'hold');
});

test('an exhausted persisted restart budget holds the recover plan', (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  services.recordRecovery(profile);
  services.recordRecovery(profile);
  const { services: rows } = report(services, [profile], { isRunning: () => false });
  assert.equal(rows[0].verdict, 'budget-exhausted');
  assert.equal(rows[0].action, 'hold');
});

test('the budget window re-opens recovery after it expires', (t) => {
  const { services, profile, advance } = fixture(t);
  services.adopt(profile);
  services.recordRecovery(profile);
  services.recordRecovery(profile);
  advance(10 * 60 * 1000 + 1000);
  const { services: rows } = report(services, [profile], { isRunning: () => false });
  assert.equal(rows[0].verdict, 'missing');
  assert.equal(rows[0].action, 'recover');
});

test('a tampered executable is flagged for review, never recovery', (t) => {
  const { services, exe, profile } = fixture(t);
  services.adopt(profile);
  fs.appendFileSync(exe, ' // swapped-after-review');
  const { services: rows } = report(services, [profile], { isRunning: () => false });
  assert.equal(rows[0].verdict, 'tampered');
  assert.equal(rows[0].action, 'review');
});

test('a stale grant is flagged for review before any verdict on state', (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  const entry = services.registry.get('runner:profile-1');
  entry.grant.descriptorHash = 'deadbeef';
  const { services: rows } = report(services, [profile], { isRunning: () => false });
  assert.equal(rows[0].verdict, 'stale-grant');
  assert.equal(rows[0].action, 'review');
});

test('a running unhealthy service is flagged while healthy is in-sync', (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  const down = report(services, [profile], { isRunning: () => true, health: () => 'down' });
  assert.equal(down.services[0].verdict, 'unhealthy');
  assert.equal(down.services[0].action, 'review');
});

test('running without desired state yields a stop plan', (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  const { services: rows } = report(services, [{ ...profile, desiredRunning: false }], { isRunning: () => true });
  assert.equal(rows[0].verdict, 'unexpected');
  assert.equal(rows[0].action, 'stop');
});

test('a cleanly stopped service reports stopped', (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  const { services: rows } = report(services, [{ ...profile, desiredRunning: false }], { isRunning: () => false });
  assert.equal(rows[0].verdict, 'stopped');
  assert.equal(rows[0].action, 'none');
});

test('discovered services remain visibility-only', (t) => {
  const { services, profile } = fixture(t);
  const { descriptorForProfile } = require('../src/lifecycle/runner-services.cjs');
  services.registry.discover(descriptorForProfile(profile));
  const { services: rows } = report(services, [profile], { isRunning: () => true });
  assert.equal(rows[0].verdict, 'discovered');
  assert.equal(rows[0].action, 'none');
});

test('the report never carries profile secrets', (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  const { services: rows } = report(services, [profile], { isRunning: () => false });
  const text = JSON.stringify(rows);
  assert.ok(!text.includes('super-secret-value'), 'no secret value in the report');
  assert.ok(!text.includes('API_KEY'), 'no secret key name in the report');
});

test('reconcile refuses invalid inputs', (t) => {
  const { services } = fixture(t);
  assert.throws(() => reconcile({ profiles: 'nope', runnerServices: services }), /Invalid profiles/);
  assert.throws(() => reconcile({ profiles: [], runnerServices: {} }), /Invalid runner service registry/);
});