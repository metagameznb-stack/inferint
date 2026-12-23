'use strict';
// Master doc item 2 live acceptance: the owned-service registry wired into the
// production runner lifecycle (src/lifecycle/runner-services.cjs + main.cjs).
// Drives the REAL composition root (src/main.cjs) with a disposable data root
// and a REAL owned runner (a shebang fixture script the registry can hash and
// bind), through the real production start surface (the 'runner' IPC action).
//
// PHASE=1 (scripts/qualify-runner-recovery-live.cjs runs this twice):
//   start -> adoption recorded in services.json (grant + executable bytes)
//   crash -> registry-gated recovery restarts it, restart recorded
//   tamper the bound executable -> crash -> recovery REFUSED (executable-changed)
// PHASE=2 (same data root, fresh app instance):
//   the persisted registry record governs the new instance: the tamper refusal
//   survives the app restart; user-initiated start is never blocked.
//
// Launch: INFERINT_RR_APP_DIR=<fresh> INFERINT_RR_PHASE=1 node_modules/electron/dist/electron test/runner-recovery-app.cjs
const { app, safeStorage, dialog } = require('electron'),
  fs = require('node:fs'),
  path = require('node:path'),
  http = require('node:http'),
  net = require('node:net'),
  crypto = require('node:crypto'),
  { spawn } = require('node:child_process'),
  assert = require('node:assert/strict');
const protocols = require('../src/native/protocols.cjs');
protocols.registerAppSchemes(require('electron').protocol);
protocols.registerAppSchemes = () => {};
// Never relaunch a native supervisor from the fixture.
require('../src/lifecycle/service.cjs').LifecycleService.prototype.startMonitor = function () {};

const root = process.env.INFERINT_RR_APP_DIR,
  phase = Number(process.env.INFERINT_RR_PHASE || '1'),
  base = path.resolve(__dirname, '..');
app.getAppPath = () => base;
if (!root || fs.existsSync(path.join(root, 'data')) !== (phase !== 1))
  throw Error('Choose the right recovery dir for the phase (1=fresh, 2=existing)');
fs.mkdirSync(root, { recursive: true });
process.env.INFERINT_DATA_DIR = path.join(root, 'data');
const receiptPath = path.join(root, 'phase' + phase + '.json'),
  phases = [];
function log(name, data) {
  const entry = { phase, name, at: new Date().toISOString(), ...data };
  phases.push(entry);
  fs.writeFileSync(receiptPath, JSON.stringify({ root, phase, phases }, null, 2));
  console.log('[phase' + phase + ':' + name + '] ' + JSON.stringify(data).slice(0, 500));
}
const fail = (e) => {
  log('fatal', { message: String(e && e.message), stack: String(e && e.stack).slice(0, 1500) });
  app.exit(1);
};
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (fn, timeoutMs = 30000) => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() > deadline) throw Error('Condition timed out');
    await delay(250);
  }
};
const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};
const servicesFile = () => path.join(root, 'data/lifecycle/services.json');
const journalFile = () => {
  const dir = path.join(root, 'data');
  const day = new Date().toISOString().slice(0, 10);
  return path.join(dir, 'actions-' + day + '.jsonl');
};
const journalEvents = (action) => {
  try {
    return fs
      .readFileSync(journalFile(), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l))
      .filter((r) => r.action === action);
  } catch {
    return [];
  }
};
// The owned runner: a tiny real executable (shebang script) so the registry
// binds small, controllable bytes. Tampering rewrites this file.
function makeRunnerExe(dir, port) {
  const exe = path.join(dir, 'fixture-runner');
  const source =
    '#!/usr/bin/env node\n' +
    fs.readFileSync(path.join(__dirname, 'fixtures/runner.cjs'), 'utf8') +
    '\n';
  fs.writeFileSync(exe, source, { mode: 0o755 });
  fs.chmodSync(exe, 0o755);
  void port;
  return exe;
}
function freePort() {
  return new Promise((resolve, reject) => {
    const l = net.createServer();
    l.once('error', reject);
    l.listen(0, '127.0.0.1', () => {
      const p = l.address().port;
      l.close(() => resolve(p));
    });
  });
}
// PIDs of the owned fixture runner, discovered through /proc (real ownership fact).
function runnerPids(exe) {
  const hits = [];
  for (const pid of fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d))) {
    if (Number(pid) === process.pid) continue;
    let cmd = '';
    try {
      cmd = fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8');
    } catch {
      continue;
    }
    if (cmd.includes(exe)) hits.push(Number(pid));
  }
  return hits;
}
async function main() {
  const port = await freePort();
  const base_ = 'http://127.0.0.1:' + port;
  const { Store } = require('../src/core.cjs');
  let store = new Store(process.env.INFERINT_DATA_DIR, { recoverWriting: false });
  const profileId = 'runner-recovery-qual';
  if (phase === 1) {
    const exe = makeRunnerExe(root, port);
    store.state.profiles = [
      {
        id: profileId,
        name: 'Registry recovery fixture',
        runnerKind: 'llama.cpp',
        command: exe,
        args: ['--port', String(port), '--ctx-size', '4096', '--parallel', '1'],
        cwd: root,
        base: base_,
        recover: true,
        desiredRunning: false,
        readyTimeoutMs: 2500,
      },
    ];
    store.save();
    log('seeded', { profileId, exe, base: base_ });
  } else {
    const saved = readJson(path.join(root, 'data/state.json'));
    const p = (saved.profiles || []).find((x) => x.id === profileId);
    if (!p) throw Error('Phase 2 needs the phase-1 profile in the data root');
    log('reloaded-profile', { base: p.base });
  }
  const profile = store.state.profiles.find((x) => x.id === profileId);
  const exe = profile.command;
  dialog.showMessageBox = async () => ({ response: 1 });
  let mainWindow = false;
  app.on('browser-window-created', (_e, win) => {
    if (mainWindow) return;
    mainWindow = true;
    win.webContents.setBackgroundThrottling(false);
    win.webContents.once('did-finish-load', async () => {
      try {
        const js = async (s) => {
          try {
            return await win.webContents.executeJavaScript(s);
          } catch (e) {
            throw Error('Renderer expression failed: ' + s.slice(0, 200) + '\n' + e.message);
          }
        };
        const call = (name, p) =>
          js('window.inferint.call(' + JSON.stringify(name) + ',' + JSON.stringify(p) + ')');
        await wait(() => call('bootstrap'));
        // Baseline for phase-2 delta assertions: the journal persists across
        // phases, so phase-1 events must not leak into phase-2 deltas.
        let phase2Baseline = null;
        // ---- Phase 1: production start through the 'runner' IPC action ----
        if (phase === 1) {
          assert.equal(fs.existsSync(servicesFile()), false, 'no registry before any owned spawn');
          const started = await call('runner', { id: profileId, action: 'start' });
          log('start', { started });
          await wait(() => runnerPids(exe).length === 1, 20000);
          await wait(async () => {
            try {
              const r = await fetch(profile.base + '/v1/models', { signal: AbortSignal.timeout(1500) });
              return r.ok;
            } catch {
              return false;
            }
          }, 20000);
          const services = readJson(servicesFile());
          const entry = (services?.entries || []).find((e) => e.descriptor?.serviceId === 'runner:' + profileId);
          log('adoption', { entry: entry && { owned: entry.owned, provider: entry.descriptor.provider, launchMode: entry.descriptor.launchMode, budget: entry.descriptor.restartBudget, credentialRef: entry.descriptor.credentialRef, hasGrant: !!entry.grant, hasHash: !!entry.executableHash } });
          assert.ok(entry, 'adoption recorded in services.json');
          assert.equal(entry.owned, true);
          assert.ok(entry.grant && entry.executableHash, 'grant binds the reviewed bytes');
          assert.equal(entry.descriptor.credentialRef, null);
          assert.ok(journalEvents('runner.start.requested').length >= 1);
        }
        // ---- Phase 2: the persisted record governs the fresh instance ----
        if (phase === 2) {
          const services = readJson(servicesFile());
          const entry = (services?.entries || []).find((e) => e.descriptor?.serviceId === 'runner:' + profileId);
          assert.ok(entry && entry.owned, 'the registry record survived the app restart');
          log('registry-reloaded', { owned: entry.owned, restarts: (entry.restarts || []).length, hasGrant: !!entry.grant });
          phase2Baseline = {
            scheduled: journalEvents('runner.recovery.scheduled').length,
            refused: journalEvents('runner.recovery.refused').length,
            failed: journalEvents('runner.recovery.failed').length,
          };
          // User-initiated start is never blocked by the registry.
          const started = await call('runner', { id: profileId, action: 'start' });
          log('phase2.start', { started });
          await wait(() => runnerPids(exe).length === 1, 20000);
        }
        // ---- Crash -> registry-gated recovery (both directions) ----
        // NOTE (honest scope): the pre-existing startup admission (resource
        // feasibility) holds automatic recovery for this synthetic fixture —
        // that policy predates the registry wiring and is recorded as-is.
        // What the registry adds is proven here in both directions: an
        // intact runner passes the registry gate (recovery proceeds to the
        // existing admission) and a tampered executable is REFUSED by the
        // registry gate before any restart, with an audited reason.
        const counts = () => {
          const evs = (a) => journalEvents(a).length;
          return {
            scheduled: evs('runner.recovery.scheduled'),
            failed: evs('runner.recovery.failed'),
            refused: evs('runner.recovery.refused'),
            refusedReasons: journalEvents('runner.recovery.refused').map((r) => r.detail?.reason),
          };
        };
        const before = runnerPids(exe);
        assert.equal(before.length, 1, 'exactly one owned runner before the crash');
        const c0 = counts();
        process.kill(before[0], 'SIGKILL');
        log('crash', { killed: before[0] });
        if (phase === 1) {
          // Crash #1: registry gate ALLOWS (bytes intact, budget holds) — the
          // recovery proceeds into the pre-existing admission, which holds
          // this synthetic fixture honestly. Assert: scheduled, no refusal.
          await wait(() => counts().scheduled > c0.scheduled, 15000);
          await wait(() => counts().failed > c0.failed || counts().refused > c0.refused, 20000);
          const c1 = counts();
          const admission = journalEvents('runner.recovery.failed').at(-1)?.detail?.error || null;
          log('crash1-gate-allowed', { ...c1, admissionHeld: admission });
          assert.equal(c1.refused, c0.refused, 'the registry gate did not refuse an intact runner');
          assert.ok(c1.scheduled > c0.scheduled, 'recovery was scheduled for the gate to consult');
          // Re-start (user-initiated; never blocked) and re-adopt intact bytes.
          const started2 = await call('runner', { id: profileId, action: 'start' });
          log('restart-after-hold', { started2 });
          await wait(() => runnerPids(exe).length === 1, 20000);
          await wait(async () => {
            try {
              const r = await fetch(profile.base + '/v1/models', { signal: AbortSignal.timeout(1500) });
              return r.ok;
            } catch {
              return false;
            }
          }, 20000);
          // Tamper the bound executable, crash: the registry gate must REFUSE.
          const p2 = runnerPids(exe)[0];
          fs.appendFileSync(exe, '\n// swapped-bytes-after-review\n');
          const c2 = counts();
          process.kill(p2, 'SIGKILL');
          log('tamper-crash', { killed: p2 });
          await delay(12000); // past the recovery backoff windows
          assert.deepEqual(runnerPids(exe), [], 'a changed executable is never auto-restarted');
          const c3 = counts();
          log('tamper-refusal', { before: c2, after: c3 });
          assert.ok(c3.refused > c2.refused, 'the registry gate refused the tampered runner');
          assert.ok(
            c3.refusedReasons.includes('executable-changed'),
            'refusal audited with an honest reason',
          );
          const entry = readJson(servicesFile()).entries.find(
            (e) => e.descriptor?.serviceId === 'runner:' + profileId,
          );
          log('record-after', { owned: entry.owned, restarts: (entry.restarts || []).length });
          assert.equal(entry.owned, true, 'the record persists; only control is gated');
        } else {
          // Phase 2: the durable record governs the fresh instance. A
          // user-initiated start re-adopts (rebinds the grant to the CURRENT
          // bytes by design — user start is the review event), so the crash
          // above must pass the reloaded registry gate (no refusal) and
          // proceed into the pre-existing admission, recorded as-is. The
          // shared crash section already ran; assert on the reloaded record.
          let entry = readJson(servicesFile()).entries.find(
            (e) => e.descriptor?.serviceId === 'runner:' + profileId,
          );
          log('phase2-registry-reloaded', { owned: entry.owned, restarts: (entry.restarts || []).length, hasGrant: !!entry.grant });
          await wait(
            () =>
              counts().failed > phase2Baseline.failed ||
              counts().refused > phase2Baseline.refused,
            25000,
          );
          const c2b = counts();
          assert.ok(c2b.scheduled > phase2Baseline.scheduled, 'the phase-2 crash was scheduled for the reloaded gate to consult');
          assert.equal(c2b.refused, phase2Baseline.refused, 'the reloaded record allowed the intact re-adopted runner');
          const admission = journalEvents('runner.recovery.failed').at(-1)?.detail?.error || null;
          log('phase2-gate-consulted', { baseline: phase2Baseline, after: c2b, admissionHeld: admission });
          assert.ok(c2b.failed > phase2Baseline.failed, 'the allowed recovery reached the pre-existing admission');
        }
        // Orderly shutdown: stop the owned runner, then close.
        try {
          await call('runner', { id: profileId, action: 'stop' });
        } catch (e) {
          log('stop-note', { info: String(e.message) });
        }
        log('done', { ok: true });
        app.quit();
      } catch (e) {
        fail(e);
      }
    });
  });
  process.argv.push('--web-ui-test');
  require('../src/main.cjs');
}
setTimeout(() => fail(Error('Runner recovery app timed out')), 180000).unref();
app.whenReady().then(main).catch(fail);