'use strict';
// Item 17 step 4: the scoped user is created on Linux first run with access
// limited to a declared subset of folders — OS-level enforcement, never
// app-level politeness. The suite drives an injected runner, so it never
// touches the real OS; enforcement claims require probe evidence and the
// module fails closed when the mechanism is unavailable.

const test = require('node:test');
const assert = require('node:assert/strict');

const { scopedUserSpec, ScopedUserService } = require('../src/security/scoped-user.cjs');

// A scriptable runner: every call is recorded; responses are scripted by
// (cmd, first-arg-of-interest). Nothing here ever touches the real OS.
function fakeRunner(script) {
  const calls = [];
  return {
    calls,
    run(cmd, args) {
      calls.push({ cmd, args: [...args] });
      const key = script.find((entry) => entry.cmd === cmd && entry.match(args));
      return key ? key.result : { status: 1, stdout: '', stderr: 'unexpected call: ' + cmd };
    },
  };
}

const SPEC = scopedUserSpec({
  username: 'inferint',
  home: '/home/inferint',
  folders: ['/srv/harbor', '/srv/harbor/runs'],
});

test('the spec is plain identity and folders — validated, frozen, secret-free', () => {
  assert.equal(SPEC.username, 'inferint');
  assert.deepEqual([...SPEC.folders], ['/srv/harbor', '/srv/harbor/runs']);
  assert.throws(() => scopedUserSpec({ username: 'Root!', home: '/home/x', folders: ['/a'] }), /Invalid scoped username/);
  assert.throws(() => scopedUserSpec({ username: 'ok', home: 'relative/home', folders: ['/a'] }), /Invalid scoped home/);
  assert.throws(() => scopedUserSpec({ username: 'ok', home: '/home/ok', folders: [] }), /Declare 1-50 scoped folders/);
  assert.throws(() => scopedUserSpec({ username: 'ok', home: '/home/ok', folders: ['/srv/../../etc'] }), /Invalid scoped folder/);
  // A secret in the spec is rejected by construction: the spec carries no
  // secret fields, and the plan never embeds material beyond paths.
  const plan = new ScopedUserService({ spec: SPEC, runner: fakeRunner([]) }).creationPlan();
  assert.equal(
    JSON.stringify(plan).toLowerCase().includes('password'),
    false,
    'the plan must never carry secret material',
  );
});

test('first-run status is honest: exists on Linux, documented-not-qualified elsewhere', () => {
  const exists = new ScopedUserService({
    spec: SPEC,
    platform: 'linux',
    runner: fakeRunner([{ cmd: 'getent', match: (args) => args[1] === 'inferint', result: { status: 0, stdout: 'inferint:x:1001:1001::/home/inferint:/usr/sbin/nologin', stderr: '' } }]),
  });
  assert.equal(exists.status().exists, true);

  const absent = new ScopedUserService({
    spec: SPEC,
    platform: 'linux',
    runner: fakeRunner([{ cmd: 'getent', match: () => true, result: { status: 2, stdout: '', stderr: '' } }]),
  });
  const status = absent.status();
  assert.equal(status.supported, true);
  assert.equal(status.exists, false, 'absent scoped user is reported, never silently created');

  const windows = new ScopedUserService({
    spec: SPEC,
    platform: 'win32',
    runner: fakeRunner([]),
  });
  const win = windows.status();
  assert.equal(win.supported, false);
  assert.match(win.reason, /not qualified yet/);
});

test('the creation plan is exact OS-level enforcement: nologin account + declared-subset ACLs', () => {
  const service = new ScopedUserService({ spec: SPEC, runner: fakeRunner([]) });
  const plan = service.creationPlan();
  assert.equal(plan.length, 3, 'one account creation + one ACL grant per declared folder');
  assert.equal(plan[0].cmd, 'useradd');
  assert.ok(plan[0].args.includes('--shell'));
  assert.equal(plan[0].args[plan[0].args.indexOf('--shell') + 1], '/usr/sbin/nologin', 'no interactive shell for the scoped user');
  assert.equal(plan[1].cmd, 'setfacl');
  assert.deepEqual(plan[1].args, ['-m', 'u:inferint:rx', '/srv/harbor']);
  assert.deepEqual(plan[2].args, ['-m', 'u:inferint:rx', '/srv/harbor/runs']);
  for (const step of plan) assert.equal(step.requires, 'owner-approved privilege');
});

test('creation fails closed when the privilege is missing — documented, never silently retried', () => {
  const runner = fakeRunner([
    { cmd: 'getent', match: () => true, result: { status: 2, stdout: '', stderr: '' } },
    { cmd: 'useradd', match: () => true, result: { status: 1, stdout: '', stderr: 'permission denied' } },
  ]);
  const service = new ScopedUserService({ spec: SPEC, platform: 'linux', runner });
  assert.throws(() => service.create(), /failed closed[\s\S]*permission denied[\s\S]*owner-approved privilege/);
  const useraddCalls = runner.calls.filter((call) => call.cmd === 'useradd');
  assert.equal(useraddCalls.length, 1, 'a refused creation is never retried silently');

  const existsRunner = fakeRunner([
    { cmd: 'getent', match: () => true, result: { status: 0, stdout: 'inferint:x:1001::', stderr: '' } },
  ]);
  const result = new ScopedUserService({ spec: SPEC, platform: 'linux', runner: existsRunner }).create();
  assert.equal(result.created, false);
  assert.match(result.reason, /already exists/);

  const otherPlatform = new ScopedUserService({ spec: SPEC, platform: 'darwin', runner: fakeRunner([]) });
  assert.throws(() => otherPlatform.create(), /not qualified/);
});

test('a successful creation performs exactly the plan, in order', () => {
  const runner = fakeRunner([
    { cmd: 'getent', match: () => true, result: { status: 2, stdout: '', stderr: '' } },
    { cmd: 'useradd', match: () => true, result: { status: 0, stdout: '', stderr: '' } },
    { cmd: 'setfacl', match: () => true, result: { status: 0, stdout: '', stderr: '' } },
  ]);
  const result = new ScopedUserService({ spec: SPEC, platform: 'linux', runner }).create();
  assert.equal(result.created, true);
  assert.deepEqual(result.performed, ['useradd', 'setfacl', 'setfacl']);
  assert.deepEqual(
    runner.calls.map((call) => call.cmd),
    ['getent', 'useradd', 'setfacl', 'setfacl'],
  );
});

test('enforcement is claimed only on probe evidence: declared folders readable, outside denied', () => {
  const good = new ScopedUserService({
    spec: SPEC,
    platform: 'linux',
    runner: fakeRunner([
      { cmd: 'runuser', match: (args) => args.includes('/srv/harbor') && !args.includes('/srv/harbor/runs'), result: { status: 0, stdout: '', stderr: '' } },
      { cmd: 'runuser', match: (args) => args.includes('/srv/harbor/runs'), result: { status: 0, stdout: '', stderr: '' } },
      { cmd: 'runuser', match: (args) => args.includes('/etc/shadow'), result: { status: 1, stdout: '', stderr: '' } },
    ]),
  });
  const verified = good.verifyEnforcement({ outsideFolder: '/etc/shadow' });
  assert.equal(verified.verified, true);
  assert.equal(verified.probes.length, 2);
  assert.equal(verified.outsideReadable, false);

  // A declared folder the scoped user cannot read: enforcement incomplete.
  const incomplete = new ScopedUserService({
    spec: SPEC,
    platform: 'linux',
    runner: fakeRunner([
      { cmd: 'runuser', match: (args) => args.includes('/srv/harbor') && !args.includes('/srv/harbor/runs'), result: { status: 1, stdout: '', stderr: '' } },
      { cmd: 'runuser', match: (args) => args.includes('/srv/harbor/runs'), result: { status: 0, stdout: '', stderr: '' } },
      { cmd: 'runuser', match: (args) => args.includes('/etc/shadow'), result: { status: 1, stdout: '', stderr: '' } },
    ]),
  });
  const bad = incomplete.verifyEnforcement({ outsideFolder: '/etc/shadow' });
  assert.equal(bad.verified, false);
  assert.match(bad.reason, /not readable/);

  // A folder outside the subset readable by the scoped user: broken.
  const broken = new ScopedUserService({
    spec: SPEC,
    platform: 'linux',
    runner: fakeRunner([
      { cmd: 'runuser', match: () => true, result: { status: 0, stdout: '', stderr: '' } },
    ]),
  });
  const leaked = broken.verifyEnforcement({ outsideFolder: '/etc/shadow' });
  assert.equal(leaked.verified, false);
  assert.match(leaked.reason, /enforcement is broken/);

  // Probe hygiene: the probe folder must be outside the declared subset.
  assert.throws(() => good.verifyEnforcement({ outsideFolder: '/srv/harbor' }), /outside the declared subset/);
  assert.throws(() => good.verifyEnforcement({ outsideFolder: 'relative' }), /Invalid probe folder/);
});
