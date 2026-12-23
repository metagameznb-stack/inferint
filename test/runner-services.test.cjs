'use strict';
// Master doc item 2, step 5: the owned-service registry wired into the
// production runner lifecycle. Pins: profile->descriptor mapping (safe args,
// http/process probes, never secrets), owned adoption at spawn persisting
// across restarts, automatic recovery refused when the executable no longer
// matches the reviewed bytes or the persisted restart budget is exhausted
// (and re-allowed after the window), discovered services conferring no
// authority, and unadopted profiles keeping the legacy behaviour.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { RunnerServiceRegistry, descriptorForProfile, RECOVERY_BUDGET } = require('../src/lifecycle/runner-services.cjs');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-runner-services-'));
  t.after(() => { try { fs.rmSync(directory, { recursive: true, force: true }); } catch {} });
  const exe = path.join(directory, 'runner-bin');
  fs.writeFileSync(exe, 'reviewed-runner-bytes');
  let clock = 1000000;
  const now = () => clock;
  const profile = { id: 'profile-1', name: 'Test runner', runnerKind: 'llama.cpp', command: exe, args: ['--port', '1234'], cwd: directory, base: 'http://127.0.0.1:1234', recover: true, desiredRunning: true };
  const services = new RunnerServiceRegistry({ root: path.join(directory, 'lifecycle'), now });
  return { directory, exe, profile, services, now, advance: ms => { clock += ms; } };
}

test('a runner profile maps to a valid owned-service descriptor', t => {
  const { profile } = fixture(t);
  const d = descriptorForProfile(profile);
  assert.equal(d.serviceId, 'runner:profile-1');
  assert.equal(d.provider, 'llama.cpp');
  assert.equal(d.executable, profile.command);
  assert.deepEqual(d.args, ['--port', '1234']);
  assert.equal(d.cwd, profile.cwd);
  assert.deepEqual(d.healthProbe, { type: 'http', target: 'http://127.0.0.1:1234', timeoutMs: 2500 });
  assert.equal(d.credentialRef, null, 'the descriptor never carries secrets');
  assert.equal(d.launchMode, 'manual');
  assert.deepEqual(d.restartBudget, RECOVERY_BUDGET);
  // Without a base URL the probe degrades to a process check.
  const noBase = descriptorForProfile({ ...profile, base: undefined });
  assert.equal(noBase.healthProbe.type, 'process');
  assert.equal(noBase.healthProbe.target, profile.command);
  // Provider falls back honestly.
  assert.equal(descriptorForProfile({ ...profile, runnerKind: '' }).provider, 'inference');
});

test('invalid profiles are refused', t => {
  const { profile } = fixture(t);
  assert.throws(() => descriptorForProfile(null), /Invalid runner profile/);
  assert.throws(() => descriptorForProfile({ ...profile, id: '' }), /Invalid runner profile id/);
  assert.throws(() => descriptorForProfile({ ...profile, command: '' }), /Runner executable required/);
});

test('adoption at spawn persists; a fresh instance reloads the owned record', t => {
  const { directory, profile, services } = fixture(t);
  const result = services.adopt(profile);
  assert.equal(result.serviceId, 'runner:profile-1');
  const reloaded = new RunnerServiceRegistry({ root: path.join(directory, 'lifecycle') });
  const entry = reloaded.registry.get('runner:profile-1');
  assert.ok(entry, 'the owned record survives an app restart');
  assert.equal(entry.owned, true);
  assert.ok(entry.grant && entry.executableHash);
  assert.deepEqual(entry.descriptor.restartBudget, RECOVERY_BUDGET);
});

test('recovery of an adopted runner is allowed while the bytes match and the budget holds', t => {
  const { profile, services } = fixture(t);
  services.adopt(profile);
  assert.deepEqual(services.recoveryVerdict(profile), { allowed: true, reason: 'ok' });
});

test('an unadopted profile keeps the legacy recovery behaviour', t => {
  const { profile, services } = fixture(t);
  assert.deepEqual(services.recoveryVerdict(profile), { allowed: true, reason: 'not-adopted' });
  assert.deepEqual(services.recordRecovery(profile), { recorded: false, reason: 'not-owned' });
});

test('a changed executable refuses automatic recovery', t => {
  const { exe, profile, services } = fixture(t);
  services.adopt(profile);
  fs.writeFileSync(exe, 'swapped-bytes-after-review');
  const verdict = services.recoveryVerdict(profile);
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'executable-changed');
});

test('the persisted restart budget exhausts and survives an app restart; the window re-opens recovery', t => {
  const { directory, profile, services, now, advance } = fixture(t);
  services.adopt(profile);
  assert.equal(services.recoveryVerdict(profile).allowed, true);
  services.recordRecovery(profile);
  services.recordRecovery(profile);
  const exhausted = services.recoveryVerdict(profile);
  assert.equal(exhausted.allowed, false);
  assert.equal(exhausted.reason, 'restart-budget-exhausted');
  // The exhausted budget survives an app restart (the ledger gap this closes).
  const reloaded = new RunnerServiceRegistry({ root: path.join(directory, 'lifecycle'), now });
  assert.equal(reloaded.recoveryVerdict(profile).reason, 'restart-budget-exhausted');
  // After the window passes, recovery is allowed again — bounded, not permanent.
  advance(RECOVERY_BUDGET.windowMs + 1);
  assert.equal(services.recoveryVerdict(profile).allowed, true);
});

test('a discovered service confers no recovery authority', t => {
  const { profile, services } = fixture(t);
  services.registry.discover(descriptorForProfile(profile));
  const verdict = services.recoveryVerdict(profile);
  assert.equal(verdict.allowed, false);
  assert.equal(verdict.reason, 'not-owned');
});