'use strict';
// Master doc item 2: durable provider-receipt history. Pins: receipts round-
// trip verified on read, tampered entries counted and never trusted, the
// store stays bounded, the adapter records adoption/recovery/refusal/restart
// receipts bound to the reviewed bytes, receipts never carry profile secrets,
// and a receipts failure never blocks a lifecycle operation.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { RunnerServiceRegistry } = require('../src/lifecycle/runner-services.cjs');
const { ReceiptStore, MAX_RECEIPTS } = require('../src/lifecycle/receipts.cjs');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-receipts-'));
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

test('receipts round-trip verified on read', (t) => {
  const { directory } = fixture(t);
  const store = new ReceiptStore({ root: directory, now: () => 42 });
  const entry = store.record({ operation: 'adopt', serviceId: 'runner:profile-1', provider: 'llama.cpp', executableHash: 'a'.repeat(64), descriptorHash: 'b'.repeat(64), outcome: 'owned', reason: 'test' });
  assert.equal(entry.at, 42);
  const reloaded = new ReceiptStore({ root: directory, now: () => 42 });
  assert.equal(reloaded.corrupt, 0);
  assert.equal(reloaded.list('runner:profile-1').length, 1);
  assert.equal(reloaded.list('runner:profile-1')[0].operation, 'adopt');
  assert.equal(reloaded.list('runner:missing').length, 0);
});

test('a tampered receipt entry is counted and never trusted', (t) => {
  const { directory } = fixture(t);
  const store = new ReceiptStore({ root: directory, now: () => 42 });
  store.record({ operation: 'adopt', serviceId: 'runner:profile-1', outcome: 'owned', reason: 'test' });
  store.record({ operation: 'recovery', serviceId: 'runner:profile-1', outcome: 'refused', reason: 'executable-changed' });
  const file = path.join(directory, 'receipts.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved.entries[0].outcome = 'allowed'; // tamper without re-digesting
  fs.writeFileSync(file, JSON.stringify(saved, null, 2));
  const reloaded = new ReceiptStore({ root: directory, now: () => 42 });
  assert.equal(reloaded.corrupt, 1, 'the tampered entry is detected');
  assert.equal(reloaded.list().length, 1, 'only the verified entry survives');
  assert.equal(reloaded.list()[0].outcome, 'refused');
});

test('the receipt store stays bounded', (t) => {
  const { directory } = fixture(t);
  const store = new ReceiptStore({ root: directory, now: () => 1 });
  for (let i = 0; i < MAX_RECEIPTS + 25; i++)
    store.record({ operation: 'adopt', serviceId: 'runner:p' + i, outcome: 'owned', reason: 'bulk' });
  assert.equal(store.list().length, MAX_RECEIPTS);
  const reloaded = new ReceiptStore({ root: directory, now: () => 1 });
  assert.equal(reloaded.list().length, MAX_RECEIPTS, 'the bound persists across restarts');
});

test('adoption records a receipt bound to the reviewed bytes', (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  const receipts = services.receipts.list('runner:profile-1');
  assert.equal(receipts.length, 1);
  assert.equal(receipts[0].operation, 'adopt');
  assert.equal(receipts[0].outcome, 'owned');
  assert.equal(receipts[0].provider, 'llama.cpp');
  assert.match(receipts[0].executableHash, /^[a-f0-9]{64}$/);
  assert.match(receipts[0].descriptorHash, /^[a-f0-9]{64}$/);
  const entry = services.registry.get('runner:profile-1');
  assert.equal(receipts[0].executableHash, entry.executableHash, 'bound to the exact reviewed bytes');
});

test('a tampered-executable refusal is receipted', (t) => {
  const { services, exe, profile } = fixture(t);
  services.adopt(profile);
  fs.appendFileSync(exe, ' // swapped-after-review');
  const verdict = services.recoveryVerdict(profile);
  assert.equal(verdict.allowed, false);
  const refusal = services.receipts.list('runner:profile-1').find((r) => r.operation === 'recovery');
  assert.ok(refusal, 'the refusal is receipted');
  assert.equal(refusal.outcome, 'refused');
  assert.equal(refusal.reason, 'executable-changed');
});

test('a recorded restart is receipted', (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  services.recordRecovery(profile);
  const restart = services.receipts.list('runner:profile-1').find((r) => r.operation === 'restart');
  assert.ok(restart);
  assert.equal(restart.outcome, 'recorded');
});

test('receipts never carry profile secrets', (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  services.recoveryVerdict(profile);
  const text = JSON.stringify(services.receipts.list());
  assert.ok(!text.includes('super-secret-value'), 'no secret value in receipts');
  assert.ok(!text.includes('API_KEY'), 'no secret key name in receipts');
  assert.ok(!text.includes('--port'), 'no runner arguments in receipts');
});

test('a receipts failure never blocks a lifecycle operation', (t) => {
  const { directory, profile } = fixture(t);
  // Put a directory where the receipts file belongs: the store refuses to
  // load (read fails on both platforms) and the adapter degrades to
  // receipts=null without touching adoption. (A symlink would need target
  // existence/privileges that differ across platforms; a directory is
  // universal.)
  const root2 = path.join(directory, 'lifecycle2');
  fs.mkdirSync(path.join(root2, 'receipts.json'), { recursive: true });
  const broken = new RunnerServiceRegistry({ root: root2, now: () => 1000000 });
  assert.equal(broken.receipts, null, 'receipts degrade to null');
  const result = broken.adopt(profile);
  assert.equal(result.serviceId, 'runner:profile-1', 'adoption still works');
});

test('receipt records refuse invalid identities', (t) => {
  const { directory } = fixture(t);
  const store = new ReceiptStore({ root: directory, now: () => 1 });
  assert.throws(() => store.record({ operation: '', serviceId: 'runner:p1' }), /Invalid receipt operation/);
  assert.throws(() => store.record({ operation: 'adopt', serviceId: '' }), /Invalid receipt service id/);
  assert.throws(() => store.record({ operation: 'x'.repeat(65), serviceId: 'runner:p1' }), /Invalid receipt operation/);
});

test('a verified runtime install is receipted bound to the reviewed digest', (t) => {
  const { services } = fixture(t);
  const plan = { version: 'b11960', sha256: 'c'.repeat(64), location: '/tmp/runtimes/llama.cpp-b11960' };
  services.recordInstall(plan, { executable: '/tmp/x/llama-server', reused: false });
  const rows = services.receipts.list('runtime:llama.cpp');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].operation, 'install-runtime');
  assert.equal(rows[0].outcome, 'installed');
  assert.equal(rows[0].executableHash, plan.sha256, 'bound to the reviewed download digest');
  assert.ok(rows[0].reason.includes('b11960'));
});

test('a reused verified install is receipted as reused', (t) => {
  const { services } = fixture(t);
  const plan = { version: 'b11960', sha256: 'c'.repeat(64), location: '/tmp/runtimes/x' };
  services.recordInstall(plan, { executable: '/tmp/x/llama-server', reused: true });
  const rows = services.receipts.list('runtime:llama.cpp');
  assert.equal(rows[0].outcome, 'reused');
  assert.ok(rows[0].reason.includes('reused'));
});

test('a cancelled install is not a state change and is not receipted', (t) => {
  const { services } = fixture(t);
  services.recordInstall({ version: 'b11960', sha256: 'c'.repeat(64) }, { cancelled: true });
  assert.equal(services.receipts.list('runtime:llama.cpp').length, 0);
});

test('a receipts failure never blocks an install receipt', (t) => {
  const { directory } = fixture(t);
  const root2 = path.join(directory, 'lifecycle2');
  fs.mkdirSync(path.join(root2, 'receipts.json'), { recursive: true });
  const broken = new RunnerServiceRegistry({ root: root2, now: () => 1000000 });
  assert.equal(broken.receipts, null);
  // Must not throw even though receipts is unavailable.
  broken.recordInstall({ version: 'b11960', sha256: 'c'.repeat(64) }, { reused: false });
});