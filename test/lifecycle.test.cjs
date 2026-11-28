'use strict';
const net = require('node:net');
const { createLifecycle } = require('../src/lifecycle/desktop.cjs');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { LifecycleService, winQuote } = require('../src/lifecycle/service.cjs');
const { startupIntent } = require('../src/lifecycle/intent.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-lifecycle-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'src'));
  for (const file of [
    'app.exe',
    'supervisor.exe',
    'server.exe',
    'src/main.cjs',
  ])
    fs.writeFileSync(path.join(root, file), 'fixture ' + file);
  const profile = {
    id: 'runner',
    name: 'Reviewed runner',
    command: path.join(root, 'server.exe'),
    args: ['--model', 'tiny.gguf'],
    base: 'http://127.0.0.1:65531',
    recover: true,
  };
  const audit = [],
    tasks = [],
    launches = [],
    store = {
      root,
      state: { profiles: [profile], connections: [] },
      audit: (...args) => audit.push(args),
    };
  let now = 1000;
  const app = {
    isPackaged: false,
    getPath: () => path.join(root, 'app.exe'),
    getAppPath: () => root,
  };
  const service = new LifecycleService({
    store,
    app,
    platform: 'win32',
    supervisor: path.join(root, 'supervisor.exe'),
    runTask: async (script) => tasks.push(script),
    launch: (...args) => launches.push(args),
    now: () => now,
  });
  return {
    root,
    profile,
    store,
    service,
    tasks,
    launches,
    audit,
    advance: (ms) => {
      now += ms;
    },
  };
}

test('startup preview changes nothing; apply pins app and runner with explicit after-sign-in semantics', async (t) => {
  const f = fixture(t),
    plan = f.service.prepare({
      enabled: true,
      startAtLogin: true,
      runnerProfileId: 'runner',
    });
  assert.equal(fs.existsSync(f.service.file), false);
  assert.equal(f.tasks.length, 0);
  assert.match(plan.limits.join(' '), /No pre-sign-in/);
  const status = await f.service.apply(plan.token);
  assert.equal(status.enabled, true);
  assert.equal(status.startAtLogin, true);
  assert.equal(f.tasks.length, 1);
  assert.equal(f.launches.length, 1);
  assert.equal(f.service.approvedRunner(), f.profile);
  assert.match(f.tasks[0], /LogonType=3/);
  assert.match(f.tasks[0], /RunLevel=0/);
  assert.match(f.tasks[0], /Triggers.Create\(9\)/);
  assert.equal(f.tasks[0].includes('password'), false);
  await assert.rejects(f.service.apply(plan.token), /expired/);
});

test('modified runner launch data or executable invalidates an automatic launch grant', async (t) => {
  const f = fixture(t);
  await f.service.apply(
    f.service.prepare({
      enabled: true,
      startAtLogin: false,
      runnerProfileId: 'runner',
    }).token,
  );
  f.profile.desiredRunning = true;
  f.profile._attempts = 1;
  assert.equal(f.service.approvedRunner(), f.profile);
  f.profile.args.push('--different');
  assert.throws(() => f.service.approvedRunner(), /changed/);
  f.profile.args.pop();
  fs.appendFileSync(f.profile.command, ' changed bytes');
  assert.throws(() => f.service.approvedRunner(), /changed/);
});

test('stale preview, changed app and registration failure never leave a new enabled policy', async (t) => {
  const f = fixture(t);
  let p = f.service.prepare({ enabled: true, startAtLogin: true });
  f.advance(300001);
  await assert.rejects(f.service.apply(p.token), /expired/);
  p = f.service.prepare({ enabled: true, startAtLogin: false });
  fs.appendFileSync(path.join(f.root, 'src/main.cjs'), 'changed');
  await assert.rejects(f.service.apply(p.token), /Application changed/);
  p = f.service.prepare({ enabled: true, startAtLogin: true });
  f.service.runTask = async () => {
    throw Error('Task registration denied');
  };
  await assert.rejects(f.service.apply(p.token), /registration denied/);
  assert.equal(f.service.status().enabled, false);
  assert.equal(f.launches.length, 0);
});

test('pause does not stop the app or runner; resume creates an explicit retry-reset token', async (t) => {
  const f = fixture(t);
  await f.service.apply(
    f.service.prepare({
      enabled: true,
      startAtLogin: false,
      runnerProfileId: 'runner',
    }).token,
  );
  const calls = f.launches.length;
  f.service.pause();
  assert.equal(f.service.approvedRunner(), null);
  f.service.startMonitor();
  assert.equal(f.launches.length, calls);
  f.service.resume();
  assert.equal(f.launches.length, calls + 1);
  assert.ok(f.service.policy().resumeToken);
  assert.equal(f.service.approvedRunner(), f.profile);
  const heartbeat = JSON.parse(
    fs.readFileSync(path.join(f.service.root, 'heartbeat.json')),
  );
  assert.equal(heartbeat.pid, process.pid);
  assert.equal(heartbeat.dataRoot, f.root);
});

test('corrupt or misplaced policy fails closed and is preserved', (t) => {
  const f = fixture(t);
  fs.mkdirSync(f.service.root);
  fs.writeFileSync(f.service.file, '{broken');
  assert.equal(f.service.status().needsReview, true);
  assert.throws(() => f.service.prepare({ enabled: true, startAtLogin: true }));
  assert.equal(fs.readFileSync(f.service.file, 'utf8'), '{broken');
});

test('disabling supervision prepares only owned task removal, with no elevated or boot service registration', async (t) => {
  const f = fixture(t);
  await f.service.apply(
    f.service.prepare({ enabled: true, startAtLogin: true }).token,
  );
  await f.service.apply(
    f.service.prepare({ enabled: false, startAtLogin: false }).token,
  );
  assert.match(f.tasks.at(-1), /Existing task is not owned/);
  assert.match(f.tasks.at(-1), /DeleteTask/);
  assert.equal(f.tasks.at(-1).includes('RegisterTaskDefinition'), false);
  assert.equal(f.service.status().enabled, false);
});

test('explicit startup setup requests route locally; questions and unrelated service work stay in chat', () => {
  for (const text of [
    'Set up Inferint as a service',
    'Please make Inferint start on boot',
    'Configure Inferint automatic restart',
    'Keep Inferint running in the background',
  ])
    assert.equal(startupIntent(text), true, text);
  for (const text of [
    'What is an Inferint service?',
    'Set up nginx as a service',
    'Explain how to configure Inferint automatic restart',
    'Read this file about the Inferint service',
  ])
    assert.equal(startupIntent(text), false, text);
  assert.equal(startupIntent('Set up Inferint as a service', 'chat'), false);
  assert.equal(
    startupIntent('Set up Inferint as a service', 'auto', ['file']),
    false,
  );
});

test('Windows argument quoting preserves spaces, embedded quotes and trailing backslashes', () => {
  assert.equal(
    winQuote('C:\\folder with spaces\\'),
    '"C:\\folder with spaces\\\\"',
  );
  assert.equal(winQuote('a"b'), '"a\\"b"');
});

test('related-server startup leaves occupied ports alone and rejects insufficient resources before launch', async (t) => {
  const f = fixture(t),
    server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  f.profile.base = 'http://127.0.0.1:' + server.address().port;
  let starts = 0,
    checks = 0,
    deny = true;
  const desktop = createLifecycle({
    store: f.store,
    app: { getPath: () => '', getAppPath: () => '' },
    handle() {},
    dialog: {},
    window: () => null,
    emit() {},
    startRunner() {
      starts++;
    },
    running: new Map(),
    resources: {
      async evaluateProfile() {
        checks++;
        if (deny === true) throw Error('Insufficient memory');
        if (deny === 'closed') desktop.close();
        return { feasibility: deny === 'unknown' ? 'unknown' : 'feasible' };
      },
    },
  });
  desktop.service.approvedRunner = () => f.profile;
  await desktop.startRelatedRunner();
  assert.equal(starts, 0);
  assert.equal(checks, 0);
  await new Promise((resolve) => server.close(resolve));
  await assert.rejects(desktop.startRelatedRunner(), /Insufficient memory/);
  assert.equal(starts, 0);
  deny = false;
  deny = 'unknown';
  await assert.rejects(desktop.startRelatedRunner(), /feasibility is unknown/);
  assert.equal(starts, 0);
  deny = false;
  await desktop.startRelatedRunner();
  assert.equal(starts, 1);
  assert.equal(checks, 3);
  deny = 'closed';
  await desktop.startRelatedRunner();
  assert.equal(starts, 1);
});

test('clean Windows session end records a launch hold without changing pause or runner approval', async (t) => {
  const f = fixture(t);
  await f.service.apply(
    f.service.prepare({
      enabled: true,
      startAtLogin: true,
      runnerProfileId: 'runner',
    }).token,
  );
  const grant = f.service.policy().runner;
  f.service.pause();
  f.service.sessionEnding();
  const p = f.service.policy();
  assert.equal(p.enabled, true);
  assert.equal(p.paused, true);
  assert.deepEqual(p.runner, grant);
  assert.equal(p.sessionEndingAt, 1000);
  assert.ok(p.sessionEndingToken);
});
