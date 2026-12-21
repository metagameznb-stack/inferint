'use strict';
// UA-S01 stage 1: owned-service registry. Pins: owned vs discovered
// authority (discovery never confers stop/restart/uninstall), grant binding
// (descriptor + executable bytes; edited or expired = stale), dependency
// rules (missing dependency and cycles refused), tampered executable
// (verify + uninstall refuse), restart budget enforcement persisted across
// restarts, and descriptor validation (safe args, closed probe/launch sets).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {ServiceRegistry, serviceGrant, validateDescriptor} = require('../src/lifecycle/registry.cjs');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-registry-'));
  t.after(() => { try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} });
  const exe = path.join(directory, 'provider.exe');
  fs.writeFileSync(exe, 'reviewed-provider-bytes');
  const exeHash = crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex');
  let clock = 1000000;
  const now = () => clock;
  const registry = new ServiceRegistry({root: path.join(directory, 'lifecycle'), now});
  const descriptor = (id, overrides = {}) => ({
    serviceId: id, provider: 'test-provider', executable: exe, args: ['--serve'], cwd: directory,
    dependsOn: [], healthProbe: {type: 'http', target: 'http://127.0.0.1:9/health', timeoutMs: 5000},
    credentialRef: null, launchMode: 'manual', restartBudget: {max: 2, windowMs: 60000},
    ...overrides,
  });
  return {directory, exe, exeHash, registry, descriptor, now, advance: ms => { clock += ms; }};
}

test('an owned registration persists; a fresh instance reloads the restart policy', t => {
  const {registry, descriptor, exeHash} = fixture(t);
  const grant = serviceGrant(descriptor('svc-a'), exeHash, {now: () => 1000000});
  registry.register(descriptor('svc-a'), {grant, executableHash: exeHash});
  const reloaded = new ServiceRegistry({root: registry.file.slice(0, registry.file.lastIndexOf(path.sep))});
  const entry = reloaded.get('svc-a');
  assert.ok(entry, 'the entry survives a restart');
  assert.equal(entry.owned, true);
  assert.deepEqual(entry.descriptor.restartBudget, {max: 2, windowMs: 60000});
  assert.equal(entry.grant.descriptorHash, grant.descriptorHash);
});

test('a tampered executable is caught by verify and blocks uninstall', t => {
  const {exe, registry, descriptor, exeHash} = fixture(t);
  const grant = serviceGrant(descriptor('svc-a'), exeHash, {now: () => 1000000});
  registry.register(descriptor('svc-a'), {grant, executableHash: exeHash});
  fs.writeFileSync(exe, 'swapped-bytes-after-review');
  assert.throws(() => registry.verify('svc-a'), /tampered/i);
  assert.throws(() => registry.uninstall('svc-a', {grant}), /executable changed/i, 'a tampered definition is never uninstalled as if reviewed');
});

test('a discovered service is recorded but confers no authority', t => {
  const {registry, descriptor} = fixture(t);
  registry.discover(descriptor('svc-ext'));
  const entry = registry.get('svc-ext');
  assert.equal(entry.owned, false);
  assert.equal(entry.grant, null);
  for (const action of ['stop', 'restart', 'uninstall'])
    assert.throws(() => registry.authority('svc-ext', null, action), new RegExp('confers no ' + action + ' authority'));
  assert.throws(() => registry.restartAllowed('svc-ext', null), /confers no restart authority/);
});

test('a missing dependency is refused at registration', t => {
  const {registry, descriptor} = fixture(t);
  assert.throws(() => registry.register(descriptor('svc-a', {dependsOn: ['ghost-service']})), /Unknown dependency: ghost-service/);
});

test('a dependency cycle is refused', t => {
  const {registry, descriptor} = fixture(t);
  registry.register(descriptor('svc-b'));
  registry.register(descriptor('svc-a', {dependsOn: ['svc-b']}));
  assert.throws(() => registry.register(descriptor('svc-b', {dependsOn: ['svc-a']})), /cycle/i);
  assert.equal(registry.get('svc-b').descriptor.dependsOn.length, 0, 'the refused cycle never entered the graph');
});

test('a stale grant (edited descriptor or expired) refuses control; a valid grant allows it', t => {
  const {registry, descriptor, exeHash, advance} = fixture(t);
  const d1 = descriptor('svc-a');
  const grant = serviceGrant(d1, exeHash, {now: () => 1000000, expiresAt: 2000000});
  registry.register(d1, {grant, executableHash: exeHash});
  assert.equal(registry.authority('svc-a', grant, 'restart'), true);
  // Editing the launch profile invalidates the grant (runnerGrant semantics).
  const d2 = descriptor('svc-a', {args: ['--serve', '--tampered-flag']});
  registry.register(d2, {grant, executableHash: exeHash});
  assert.throws(() => registry.authority('svc-a', grant, 'restart'), /Stale or missing grant/);
  // A fresh grant for the edited descriptor works again.
  const grant2 = serviceGrant(d2, exeHash, {now: () => 1500000});
  assert.equal(registry.authority('svc-a', grant2, 'restart'), true);
  // Expired grant refuses even when the binding is intact.
  const grant3 = serviceGrant(descriptor('svc-c'), exeHash, {now: () => 1000000, expiresAt: 1500000});
  registry.register(descriptor('svc-c'), {grant: grant3, executableHash: exeHash});
  assert.equal(registry.authority('svc-c', grant3, 'restart'), true);
  advance(600000);
  assert.throws(() => registry.authority('svc-c', grant3, 'restart'), /Stale or missing grant/);
});

test('the restart budget is enforced and persists across restarts', t => {
  const {registry, descriptor, exeHash, now} = fixture(t);
  const grant = serviceGrant(descriptor('svc-a', {restartBudget: {max: 1, windowMs: 60000}}), exeHash, {now: () => 1000000});
  registry.register(descriptor('svc-a', {restartBudget: {max: 1, windowMs: 60000}}), {grant, executableHash: exeHash});
  assert.equal(registry.restartAllowed('svc-a', grant), true);
  registry.recordRestart('svc-a');
  assert.equal(registry.restartAllowed('svc-a', grant), false, 'the budget is exhausted');
  const root = registry.file.slice(0, registry.file.lastIndexOf(path.sep));
  const reloaded = new ServiceRegistry({root, now});
  assert.equal(reloaded.restartAllowed('svc-a', grant), false, 'the exhausted budget survives a restart');
});

test('uninstall removes only the owned matching definition', t => {
  const {registry, descriptor, exeHash} = fixture(t);
  const grant = serviceGrant(descriptor('svc-a'), exeHash, {now: () => 1000000});
  registry.register(descriptor('svc-a'), {grant, executableHash: exeHash});
  registry.discover(descriptor('svc-ext'));
  assert.throws(() => registry.uninstall('svc-ext', {grant}), /confers no uninstall authority/);
  const result = registry.uninstall('svc-a', {grant});
  assert.deepEqual(result, {uninstalled: 'svc-a', owned: true});
  assert.equal(registry.get('svc-a'), null);
  assert.ok(registry.get('svc-ext'), 'the discovered service is untouched');
});

test('invalid descriptors are refused (shell args, probe, launch mode, budget, unknown field)', t => {
  const {descriptor} = fixture(t);
  assert.throws(() => validateDescriptor(descriptor('a', {args: 'rm -rf / --no-preserve-root'})), /shell strings are never accepted/);
  assert.throws(() => validateDescriptor(descriptor('a', {args: ['--ok'.repeat(2000)]})), /Invalid arg entry/);
  assert.throws(() => validateDescriptor(descriptor('a', {healthProbe: {type: 'telepathy', target: 'x', timeoutMs: 1000}})), /Invalid probe type/);
  assert.throws(() => validateDescriptor(descriptor('a', {launchMode: 'whenever'})), /Invalid launch mode/);
  assert.throws(() => validateDescriptor(descriptor('a', {restartBudget: {max: -1, windowMs: 1000}})), /Invalid restart budget max/);
  assert.throws(() => validateDescriptor(descriptor('a', {surprise: true})), /Unknown descriptor field/);
  assert.throws(() => validateDescriptor(descriptor('a', {credentialRef: 'sk-l'.repeat(80)})), /Invalid credential reference/, 'a credential reference is a reference, not a secret blob');
});