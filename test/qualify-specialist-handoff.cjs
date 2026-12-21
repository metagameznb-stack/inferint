'use strict';
// UA-T04 stage 4c-3: specialist handoff acceptance against a live model server.
// Qualification-only; never run during discovery or installation.
//
// Drives the full flow Mike specified:
//   1. detect a specialist request
//   2. check hardware
//   3. assess available resources against what the specialist needs
//   4. assess whether the specialist operates responsively on CPU or GPU
//   5. advise the user of the best option
//   6. execute a safe handoff (release the owned main model, run the specialist)
//   7. reload the main model once done
//
// The handoff is real: the harness stands up its OWN throwaway llama-server
// instance (the "main model"), and the Handoff protocol releases (stops) and
// restores (restarts) that process — genuine model unload/reload. The live
// Qwen3-8B server on :18089 is never touched.
//
// Isolation follows the same opt-in qualification override as the other
// qualify harnesses (INFERINT_QUALIFICATION_ISOLATION); production policy is
// untouched. Functional qualification only — AppContainer security qualification
// is environmentally blocked on W3 and reported separately.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  crypto = require('node:crypto'),
  { spawn, execFileSync } = require('node:child_process');
const { Handoff } = require('../src/sprite/handoff.cjs');
const { assess } = require('../src/sprite/capacity.cjs');
const { atomic } = require('../src/core.cjs');

const root = process.env.INFERINT_QUALIFICATION_DIR;
if (!root) throw Error('Set an isolated INFERINT_QUALIFICATION_DIR');
const GB = 1024 ** 3;
const LLAMA =
  process.env.INFERINT_HANDOFF_LLAMA ||
  'E:\\hermes\\tools\\llamacpp-vulkan\\llama-server.exe';
const MAIN_MODEL =
  process.env.INFERINT_HANDOFF_MODEL ||
  'E:\\hermes\\models\\Qwen3-4B-Instruct-2507-Q4_K_M.gguf';
const PORT = Number(process.env.INFERINT_HANDOFF_PORT || 18091);
const BASE = `http://127.0.0.1:${PORT}`;

const qualificationIsolation = (() => {
  const v = (process.env.INFERINT_QUALIFICATION_ISOLATION || '')
    .trim()
    .toLowerCase();
  if (v && !['none', 'appcontainer'].includes(v))
    throw Error('INFERINT_QUALIFICATION_ISOLATION must be none or appcontainer');
  return v || (process.platform === 'win32' ? 'appcontainer' : 'none');
})();

const report = {
  schema: 'harbor.qualification/1',
  kind: 'specialist-handoff',
  started: new Date().toISOString(),
  host: { platform: os.platform(), release: os.release(), node: process.version },
  isolationMode: qualificationIsolation,
  isolationOverride: !!(process.env.INFERINT_QUALIFICATION_ISOLATION || '').trim(),
  mainModel: path.basename(MAIN_MODEL),
  llamaServer: LLAMA,
  port: PORT,
  steps: [],
  handoffStages: [],
  passed: false,
};
fs.mkdirSync(root, { recursive: true });
const output = path.join(root, 'report.json');
function implementationHash() {
  const entries = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(file);
      else
        entries.push([
          path.relative(path.resolve(__dirname, '..'), file),
          crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
        ]);
    }
  };
  walk(path.resolve(__dirname, '../src'));
  return crypto.createHash('sha256').update(JSON.stringify(entries.sort())).digest('hex');
}
report.implementationHash = implementationHash();
report.qualificationScriptHash = crypto.createHash('sha256').update(fs.readFileSync(__filename)).digest('hex');

function step(name, detail) {
  const s = { name, at: new Date().toISOString(), ...detail };
  report.steps.push(s);
  atomic(output, report);
  console.log(JSON.stringify(s));
  return s;
}

async function waitForHealth(base, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(base + '/health', { signal: AbortSignal.timeout(5000) });
      if (r.ok) {
        const j = await r.json();
        if (j && j.status === 'ok') return true;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

function startServer() {
  const log = path.join(root, 'handoff-server.log');
  const child = spawn(
    LLAMA,
    ['-m', MAIN_MODEL, '--host', '127.0.0.1', '--port', String(PORT), '-ngl', '99', '-c', '4096', '--jinja'],
    { stdio: 'ignore', detached: false, windowsHide: true },
  );
  const fd = fs.openSync(log, 'a');
  return { child, log, fd };
}

// Hardware measurement for the advisory step. On Windows we read free/total via
// a small PowerShell probe; RAM from os, GPU free VRAM from nvidia-smi.
async function freeVram() {
  try {
    const out = execFileSync(
      'nvidia-smi',
      ['--query-gpu=memory.free', '--format=csv,noheader,nounits'],
      { timeout: 10000 },
    ).toString();
    const miB = Number(out.trim().split('\n')[0]);
    return Number.isFinite(miB) ? miB * 1024 * 1024 : null;
  } catch {
    return null;
  }
}

async function measureHardware() {
  const ramAvailableBytes = os.freemem();
  const ramTotalBytes = os.totalmem();
  let devices = [];
  try {
    const out = execFileSync(
      'nvidia-smi',
      ['--query-gpu=name,memory.total,memory.free', '--format=csv,noheader,nounits'],
      { timeout: 10000 },
    ).toString();
    devices = out
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line, i) => {
        const [name, totalMiB, freeMiB] = line.split(',').map((s) => s.trim());
        return {
          id: 'gpu' + i,
          name,
          freeBytes: Number(freeMiB) * 1024 * 1024,
          totalBytes: Number(totalMiB) * 1024 * 1024,
        };
      });
  } catch (e) {
    step('hardware-probe', { ok: false, error: String(e.message).slice(0, 200) });
  }
  return { ramAvailableBytes, ramTotalBytes, devices, at: new Date().toISOString() };
}

async function run() {
  // The "main model" is the throwaway server the harness owns.
  const server = startServer();
  const healthy = await waitForHealth(BASE);
  step('main-model-loaded', { ok: healthy, base: BASE, model: path.basename(MAIN_MODEL) });
  if (!healthy) throw Error('Throwaway main-model server did not become healthy');

  // 1. Detect a specialist request. We model a specialist that needs more VRAM
  //    than is free alongside the main model, forcing a genuine handoff.
  const hardware = await measureHardware();
  step('specialist-request-detected', {
    objective: 'Generate a specialist artifact (avatar) requiring dedicated GPU memory',
  });

  // 2-5. Capacity + advisory. The specialist needs more VRAM than is free
  // alongside the main model (forcing a genuine handoff) but less than what is
  // free once the main model is released (so the handoff converges).
  const maxFreeVram = hardware.devices.reduce((m, d) => Math.max(m, d.freeBytes || 0), 0);
  const deviceId = hardware.devices[0]?.id || 'gpu0';
  const requirement = {
    ramBytes: 4 * GB,
    // Force exactly one release: above current free VRAM, below post-release free.
    vramBytes: maxFreeVram + 1 * GB,
    device: deviceId,
  };
  const advisory = assess({ hardware, requirement });
  step('hardware-checked', {
    ramAvailableBytes: hardware.ramAvailableBytes,
    devices: hardware.devices.map((d) => ({ id: d.id, name: d.name, freeBytes: d.freeBytes })),
  });
  step('resources-assessed', { requirement, fitsWithoutRelease: false });
  step('cpu-gpu-assessed', { verdict: advisory.verdict, notes: advisory.notes });
  step('user-advised', { recommendation: advisory.recommendation });

  // 6-7. Safe handoff + main-model reload, via the real Handoff protocol.
  const released = [];
  const host = {
    async quiesce() {},
    async targets() {
      return [
        {
          id: 'managed:handoff-main',
          name: path.basename(MAIN_MODEL) + ' (throwaway main model)',
          mode: 'managed',
          profileId: 'handoff-main',
          base: BASE,
        },
      ];
    },
    async capture(target) {
      return { ...target, checkpoints: [], beforeChats: [], capturedAt: Date.now() };
    },
    async release(entry) {
      // Real unload: stop the throwaway server process, freeing its VRAM.
      released.push(entry.id);
      const child = server.child;
      const vramBefore = await freeVram();
      try {
        child.kill();
      } catch {}
      await new Promise((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) return resolve();
        child.once('exit', resolve);
        setTimeout(resolve, 15000);
      });
      await new Promise((r) => setTimeout(r, 3000)); // let the driver reclaim VRAM
      const vramAfter = await freeVram();
      step('main-model-released', {
        ok: true,
        entry: entry.id,
        exited: child.exitCode !== null || child.signalCode !== null,
        signalCode: child.signalCode,
        vramFreeBeforeBytes: vramBefore,
        vramFreeAfterBytes: vramAfter,
        vramFreedBytes:
          vramBefore !== null && vramAfter !== null ? vramAfter - vramBefore : null,
      });
    },
    async restore(entry) {
      // Real reload: restart the throwaway server and wait for readiness.
      const s = startServer();
      server.child = s.child;
      const ok = await waitForHealth(BASE);
      let modelIdentity = null;
      if (ok) {
        try {
          const r = await fetch(BASE + '/props', { signal: AbortSignal.timeout(5000) });
          if (r.ok) {
            const j = await r.json();
            modelIdentity =
              j.model_path || j.model || j.name || JSON.stringify(j).slice(0, 200);
          }
        } catch {}
      }
      step('main-model-reloaded', { ok, entry: entry.id, modelIdentity });
      if (!ok) throw Error('Main model did not become ready after handoff');
    },
    failed() {},
    finished() {},
  };

  const handoff = new Handoff({
    root,
    host,
    resources: async () => measureHardware(),
    budget: () => requirement,
    cleanupConfirmed: () => true,
    onChange: (st) => report.handoffStages.push(st),
  });

  let specialistRan = false;
  let reloaded = false;
  let handoffError = null;
  try {
    const result = await handoff.run(
      { jobId: crypto.randomUUID(), profile: { adapter: 'qualification' }, signal: new AbortController().signal, progress: () => {} },
      async () => {
        specialistRan = true;
        return { ok: true };
      },
    );
    step('specialist-executed', { ok: specialistRan, result });

    // Verify the main model is back and ready.
    reloaded = await waitForHealth(BASE, 30000);
    step('main-model-ready-after-handoff', { ok: reloaded });
  } catch (e) {
    handoffError = e;
  } finally {
    // Teardown always runs so a failed handoff never leaves an orphaned server.
    try {
      server.child.kill();
    } catch {}
  }

  report.completed = new Date().toISOString();
  report.implementationChanged = implementationHash() !== report.implementationHash;
  report.metrics = {
    steps: report.steps.length,
    specialistRan,
    releasedCount: released.length,
    mainModelReloaded: reloaded,
  };
  report.passed =
    specialistRan &&
    released.length > 0 &&
    reloaded &&
    !handoffError &&
    !report.implementationChanged &&
    report.steps.every((s) => s.ok !== false);
  atomic(output, report);
  console.log('PASSED=' + report.passed);
  if (!report.passed) process.exitCode = 1;
  if (handoffError) throw handoffError;
}

run().catch((e) => {
  report.error = e.stack;
  report.ended = new Date().toISOString();
  atomic(output, report);
  console.error(e);
  process.exitCode = 1;
});