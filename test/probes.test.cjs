'use strict';
// Master doc item 2: layered readiness probes. The registry (registry.cjs)
// validates a healthProbe descriptor; probes.cjs executes it. These tests pin
// the contract reconcile.cjs consumes: a running service whose probe fails is
// 'down' -> the "unhealthy" verdict, an inconclusive probe is 'unknown' (never
// 'down', so it can only withhold the signal), and the real node defaults work
// against a local server. Probes stay local and credential-free.
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  http = require('node:http'),
  net = require('node:net');
const {
  probeHealth,
  probeServices,
  nodeHttpOk,
  nodePortOpen,
  parsePortTarget,
} = require('../src/lifecycle/probes.cjs');
const { RunnerServiceRegistry } = require('../src/lifecycle/runner-services.cjs');
const { reconcile } = require('../src/lifecycle/reconcile.cjs');

function fixture(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-probes-'));
  t.after(() => {
    try {
      fs.rmSync(directory, { recursive: true, force: true });
    } catch {}
  });
  const exe = path.join(directory, 'runner-bin');
  fs.writeFileSync(exe, 'reviewed-runner-bytes');
  const services = new RunnerServiceRegistry({
    root: path.join(directory, 'lifecycle'),
  });
  const profile = {
    id: 'profile-1',
    name: 'Test runner',
    runnerKind: 'llama.cpp',
    command: exe,
    args: ['--port', '1234'],
    cwd: directory,
    base: 'http://127.0.0.1:1234',
    recover: true,
    desiredRunning: true,
    environment: { API_KEY: 'super-secret-value' },
  };
  return { directory, exe, services, profile };
}

// --- probeHealth: verdict mapping -------------------------------------------

test('probeHealth maps a truthful dep to healthy and a false dep to down', async () => {
  const probe = { type: 'http', target: 'http://127.0.0.1:9/health', timeoutMs: 100 };
  assert.equal(await probeHealth(probe, { httpOk: async () => true }), 'healthy');
  assert.equal(await probeHealth(probe, { httpOk: async () => false }), 'down');
});

test('probeHealth treats a throwing dep and a hung dep as unknown, never down', async () => {
  const probe = { type: 'http', target: 'http://127.0.0.1:9/health', timeoutMs: 60 };
  assert.equal(
    await probeHealth(probe, {
      httpOk: async () => {
        throw Error('boom');
      },
    }),
    'unknown',
  );
  // A dep that never settles must hit the deadline, not hang the caller.
  assert.equal(
    await probeHealth(probe, { httpOk: () => new Promise(() => {}) }),
    'unknown',
  );
});

test('probeHealth dispatches on the descriptor type and needs the matching dep', async () => {
  assert.equal(
    await probeHealth({ type: 'port', target: '127.0.0.1:80', timeoutMs: 100 }, {
      portOpen: async () => true,
    }),
    'healthy',
  );
  assert.equal(
    await probeHealth({ type: 'process', target: '/bin/runner', timeoutMs: 100 }, {
      processAlive: async () => true,
    }),
    'healthy',
  );
  // A missing dep withholds the signal instead of guessing.
  assert.equal(
    await probeHealth({ type: 'http', target: 'http://x/', timeoutMs: 100 }, {}),
    'unknown',
  );
  assert.equal(
    await probeHealth({ type: 'port', target: '127.0.0.1:80', timeoutMs: 100 }, {
      httpOk: async () => true,
    }),
    'unknown',
  );
  // An invalid descriptor or blank target is inconclusive, never a throw.
  assert.equal(await probeHealth(null), 'unknown');
  assert.equal(
    await probeHealth({ type: 'http', target: '  ', timeoutMs: 100 }, {
      httpOk: async () => true,
    }),
    'unknown',
  );
});

// --- probeServices ----------------------------------------------------------

test('probeServices probes each adopted service and skips the rest', async (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  const map = await probeServices({
    registry: services.registry,
    serviceIds: ['runner:profile-1', 'runner:ghost'],
    deps: { httpOk: async () => false },
  });
  assert.equal(map.get('runner:profile-1'), 'down');
  assert.equal(map.has('runner:ghost'), false); // no descriptor -> skipped
});

test('probeServices tolerates a missing registry and never throws', async () => {
  const map = await probeServices({ registry: null, serviceIds: ['x'] });
  assert.equal(map.size, 0);
});

// --- end-to-end: probe -> health -> reconcile verdict -----------------------

test('a running service whose http probe fails yields the unhealthy verdict', async (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  const healthMap = await probeServices({
    registry: services.registry,
    serviceIds: ['runner:profile-1'],
    deps: { httpOk: async () => false },
  });
  assert.equal(healthMap.get('runner:profile-1'), 'down');
  const { services: rows } = reconcile({
    profiles: [profile],
    runnerServices: services,
    observed: {
      isRunning: (id) => id === profile.id,
      health: (serviceId) => healthMap.get(serviceId) || 'unknown',
    },
  });
  assert.equal(rows[0].verdict, 'unhealthy');
  assert.equal(rows[0].action, 'review');
});

test('a running service whose probe passes stays in-sync', async (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  const healthMap = await probeServices({
    registry: services.registry,
    serviceIds: ['runner:profile-1'],
    deps: { httpOk: async () => true },
  });
  const { services: rows } = reconcile({
    profiles: [profile],
    runnerServices: services,
    observed: {
      isRunning: (id) => id === profile.id,
      health: (serviceId) => healthMap.get(serviceId) || 'unknown',
    },
  });
  assert.equal(rows[0].verdict, 'in-sync');
});

test('an inconclusive probe withholds the unhealthy signal (stays in-sync)', async (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  const healthMap = await probeServices({
    registry: services.registry,
    serviceIds: ['runner:profile-1'],
    deps: {
      httpOk: () => new Promise(() => {}), // hangs -> deadline -> unknown
    },
  });
  assert.equal(healthMap.get('runner:profile-1'), 'unknown');
  const { services: rows } = reconcile({
    profiles: [profile],
    runnerServices: services,
    observed: {
      isRunning: (id) => id === profile.id,
      health: (serviceId) => healthMap.get(serviceId) || 'unknown',
    },
  });
  // 'unknown' is not 'down', so the service is never flagged unhealthy on a
  // guess — the best-effort posture holds end to end.
  assert.equal(rows[0].verdict, 'in-sync');
});

// --- real node defaults against a local server ------------------------------

test('nodeHttpOk answers true for a 2xx and false for a 5xx local server', async (t) => {
  const servers = [];
  const listen = (handler) =>
    new Promise((resolve) => {
      const s = http.createServer(handler);
      s.listen(0, '127.0.0.1', () => resolve(s));
    });
  const okServer = await listen((req, res) => {
    res.writeHead(200);
    res.end();
  });
  const errServer = await listen((req, res) => {
    res.writeHead(500);
    res.end();
  });
  servers.push(okServer, errServer);
  t.after(() => {
    for (const s of servers) {
      try {
        s.close();
      } catch {}
    }
  });
  assert.equal(await nodeHttpOk(`http://127.0.0.1:${okServer.address().port}/health`, 2000), true);
  assert.equal(await nodeHttpOk(`http://127.0.0.1:${errServer.address().port}/health`, 2000), false);
  // A dead local port is a definitive down (connection refused), not a crash.
  const dead = await probeHealth(
    { type: 'http', target: 'http://127.0.0.1:1/health', timeoutMs: 300 },
    { httpOk: nodeHttpOk },
  );
  assert.equal(dead, 'down');
});

test('nodePortOpen is true for a listening local port and false for a closed one', async (t) => {
  const server = net.createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    try {
      server.close();
    } catch {}
  });
  assert.equal(await nodePortOpen(`127.0.0.1:${server.address().port}`, 2000), true);
  assert.equal(await nodePortOpen('127.0.0.1:1', 2000), false);
});

test('parsePortTarget accepts host:port, :port, port and URL forms', () => {
  assert.deepEqual(parsePortTarget('127.0.0.1:8080'), { host: '127.0.0.1', port: 8080 });
  assert.deepEqual(parsePortTarget(':9000'), { host: '127.0.0.1', port: 9000 });
  assert.deepEqual(parsePortTarget('7000'), { host: '127.0.0.1', port: 7000 });
  assert.deepEqual(parsePortTarget('http://example.com:1234/x'), {
    host: 'example.com',
    port: 1234,
  });
  assert.equal(parsePortTarget('nonsense').port, null);
});

// --- custody: probes never carry a credential -------------------------------

test('a probe reads only the healthProbe descriptor, never the credentialRef', async (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile); // descriptor carries credentialRef: null + a secret env
  const entry = services.registry.get('runner:profile-1');
  assert.equal(entry.descriptor.credentialRef, null);
  // The probe target is the base URL; no secret material is reachable from it.
  const health = await probeHealth(entry.descriptor.healthProbe, {
    httpOk: async (target) => {
      assert.ok(!String(target).includes('super-secret-value'));
      return true;
    },
  });
  assert.equal(health, 'healthy');
});

// --- continuous health pass (the periodic monitor's body) ------------------

test('the continuous health pass surfaces a runner that degrades after boot', async (t) => {
  const { services, profile } = fixture(t);
  services.adopt(profile);
  const runningIds = new Set([profile.id]);
  // Mirrors the periodic monitor in main.cjs: probe the tracked running
  // runners, reconcile, and keep only actionable drift.
  const continuousDrift = async (httpOk) => {
    const healthMap = await probeServices({
      registry: services.registry,
      serviceIds: [...runningIds].map((id) => 'runner:' + id),
      deps: { httpOk, portOpen: async () => true, processAlive: () => true },
    });
    const reconciliation = reconcile({
      profiles: [profile],
      runnerServices: services,
      observed: {
        isRunning: (id) => runningIds.has(id),
        health: (serviceId) => healthMap.get(serviceId) || 'unknown',
      },
    });
    return reconciliation.services.filter(
      (s) =>
        s.verdict !== 'in-sync' &&
        s.verdict !== 'stopped' &&
        s.verdict !== 'not-adopted',
    );
  };
  // At boot the runner is healthy: no drift.
  assert.equal((await continuousDrift(async () => true)).length, 0);
  // Later the same runner stops answering: the continuous pass surfaces it.
  const drifted = await continuousDrift(async () => false);
  assert.equal(drifted.length, 1);
  assert.equal(drifted[0].verdict, 'unhealthy');
  assert.equal(drifted[0].action, 'review');
});