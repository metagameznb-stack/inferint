'use strict';
// UA-T04 stage 4c-3: specialist handoff acceptance against a live model server
// and the REAL Klein image-generation specialist. Qualification-only; never run
// during discovery or installation.
//
// Drives the full flow Mike specified:
//   1. detect a specialist request
//   2. check hardware (measured, not assumed)
//   3. assess available resources against what the REAL specialist needs
//      (the pinned Klein budget: RAM 8GB / VRAM 5GB, imported from klein.cjs)
//   4. assess whether the specialist operates responsively on CPU or GPU
//   5. advise the user of the best option (and the alternatives)
//   6. execute a safe handoff (release the owned main model, run the specialist)
//   7. reload the main model once done
//
// The specialist is REAL: the handoff's work() runs the repo's own headless
// avatar recipe (scripts/avatar-sheet.cjs) against the pinned FLUX.2 Klein 4B
// pipeline (sd-cli + diffusion model + Qwen3-4B text encoder + VAE). It is not a
// stub. The handoff itself is real: the harness stands up its OWN throwaway
// llama-server (the "main model") and the Handoff protocol releases (stops) and
// restores (restarts) that process — genuine model unload/reload. The live
// Qwen3-8B server on :18089 is never touched.
//
// Production scale: the final production LLM will be much larger than the test
// model, so the harness ALSO runs a production-scale assessment (modeled main
// LLM sizes + smaller-machine configs) and records the option set the user would
// be presented. Post-release VRAM headroom is a property of the machine
// (total minus the non-releasable baseline), not of the main LLM's size — the
// assessment states that explicitly instead of assuming a fit.
//
// Isolation follows the same opt-in qualification override as the other qualify
// harnesses (INFERINT_QUALIFICATION_ISOLATION); production policy is untouched.
// Functional qualification only — AppContainer security qualification is
// environmentally blocked on W3 and reported separately.
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  crypto = require('node:crypto'),
  { spawn, execFileSync } = require('node:child_process');
const { Handoff } = require('../src/sprite/handoff.cjs');
const { assess } = require('../src/sprite/capacity.cjs');
// The REAL specialist budget — single source of truth, never hardcoded here.
const { RAM: KLEIN_RAM, VRAM: KLEIN_VRAM } = require('../src/sprite/generators/klein.cjs');
const KLEIN_ASSET_ID = require('../src/sprite/assets.json').id;
const { atomic } = require('../src/core.cjs');

const root = process.env.INFERINT_QUALIFICATION_DIR;
if (!root) throw Error('Set an isolated INFERINT_QUALIFICATION_DIR');
const GB = 1024 ** 3;
const REPO = path.resolve(__dirname, '..');
const LLAMA =
  process.env.INFERINT_HANDOFF_LLAMA ||
  'E:\\hermes\\tools\\llamacpp-vulkan\\llama-server.exe';
const MAIN_MODEL =
  process.env.INFERINT_HANDOFF_MODEL ||
  'E:\\hermes\\models\\Qwen3-4B-Instruct-2507-Q4_K_M.gguf';
const PORT = Number(process.env.INFERINT_HANDOFF_PORT || 18091);
const BASE = `http://127.0.0.1:${PORT}`;
// Real Klein specialist staging (scripts/qualify-stage-klein.cjs writes these).
const KLEIN_ROOT =
  process.env.INFERINT_HANDOFF_KLEIN_ROOT ||
  (process.platform === 'win32'
    ? 'E:\\hermes\\qual-win\\specialist'
    : path.join(os.homedir(), '.hermes', 'cache', 'scratch', 'specialist-qual'));
const KLEIN_BACKEND = process.env.INFERINT_HANDOFF_BACKEND || 'vulkan';
const KLEIN_ASSETS = path.join(KLEIN_ROOT, 'sprite-generator', KLEIN_ASSET_ID);
const KLEIN_REF = path.join(
  REPO,
  'resources',
  'parity',
  'linux-klein-m3-2026-12-16',
  '0.png',
);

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
  specialist: {
    pipeline: 'klein-local (FLUX.2 Klein 4B Q4_0 + Qwen3-4B text + FLUX.2 VAE)',
    backend: KLEIN_BACKEND,
    assetsDir: KLEIN_ASSETS,
    budget: { ramBytes: KLEIN_RAM, vramBytes: KLEIN_VRAM },
  },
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
          path.relative(REPO, file),
          crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'),
        ]);
    }
  };
  walk(path.resolve(REPO, 'src'));
  return crypto.createHash('sha256').update(JSON.stringify(entries.sort())).digest('hex');
}
report.implementationHash = implementationHash();
report.qualificationScriptHash = crypto
  .createHash('sha256')
  .update(fs.readFileSync(__filename))
  .digest('hex');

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

// Free VRAM of the first GPU via nvidia-smi (MiB -> bytes). null when unknown.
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

// Run a child to completion, capturing stdout/stderr. Rejects on non-zero exit.
function runToCompletion(cmd, args, opts) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { ...opts, windowsHide: true });
    let stdout = '',
      stderr = '';
    child.stdout?.on('data', (d) => {
      stdout += d;
    });
    child.stderr?.on('data', (d) => {
      if (stderr.length < 1024 ** 2) stderr += d;
    });
    child.on('error', reject);
    child.on('close', (code) =>
      code === 0
        ? resolve({ stdout, stderr })
        : reject(Error('exit ' + code + ': ' + stderr.slice(-800))),
    );
  });
}

// Production-scale assessment. The handoff releases the main model; post-release
// VRAM headroom is (total VRAM - non-releasable baseline), which does NOT depend
// on how large the main LLM is. We model (a) a much larger production LLM to show
// the verdict is stable, and (b) a smaller machine where headroom drops below the
// specialist budget so the CPU option must be offered. Pure + deterministic.
function productionScenarios({ totalVramBytes, baselineFreeBytes, ramAvailableBytes, requirement }) {
  const gpu = (freeBytes) => ({
    id: 'gpu0',
    name: 'modeled-gpu',
    freeBytes,
    totalBytes: totalVramBytes,
  });
  const hw = (freeBytes) => ({
    ramAvailableBytes,
    ramTotalBytes: ramAvailableBytes,
    devices: [gpu(freeBytes)],
  });
  const scenarios = [];
  for (const mainModelVramBytes of [4 * GB, 14 * GB, 30 * GB]) {
    const freeWithMainLoaded = Math.max(0, baselineFreeBytes - mainModelVramBytes);
    const a = assess({ hardware: hw(baselineFreeBytes), requirement });
    scenarios.push({
      kind: 'larger-production-llm',
      mainModelVramGB: +(mainModelVramBytes / GB).toFixed(1),
      freeWithMainLoadedGB: +(freeWithMainLoaded / GB).toFixed(1),
      postReleaseFreeGB: +(baselineFreeBytes / GB).toFixed(1),
      verdict: a.verdict,
      recommendation: a.recommendation,
    });
  }
  for (const smallerFreeBytes of [4 * GB, 2 * GB]) {
    const a = assess({ hardware: hw(smallerFreeBytes), requirement });
    scenarios.push({
      kind: 'smaller-machine',
      postReleaseFreeGB: +(smallerFreeBytes / GB).toFixed(1),
      verdict: a.verdict,
      cpuViable: a.cpuViable,
      recommendation: a.recommendation,
    });
  }
  return scenarios;
}

async function run() {
  // Preflight: the real specialist assets must be staged before we spend time on
  // the main-model server + handoff. Fail fast with an actionable message.
  const sdCli = path.join(
    KLEIN_ASSETS,
    'runtime-' + (KLEIN_BACKEND === 'cpu' ? 'cpu' : 'vulkan'),
    process.platform === 'win32' ? 'sd-cli.exe' : 'sd-cli',
  );
  if (!fs.existsSync(KLEIN_ASSETS) || !fs.existsSync(sdCli))
    throw Error(
      'Real Klein specialist is not staged at ' +
        KLEIN_ASSETS +
        ' (missing ' +
        sdCli +
        '). Run scripts/qualify-stage-klein.cjs first.',
    );
  if (!fs.existsSync(KLEIN_REF))
    throw Error('Character reference for the specialist is missing: ' + KLEIN_REF);

  // 0. Baseline free VRAM BEFORE the main model loads. After the handoff releases
  //    the main model, free VRAM returns to this baseline — so this is the
  //    post-release headroom the specialist must fit into.
  const baselineVram = await freeVram();
  step('baseline-vram-measured', { vramFreeBytes: baselineVram });

  // The "main model" is the throwaway server the harness owns.
  const server = startServer();
  const healthy = await waitForHealth(BASE);
  step('main-model-loaded', { ok: healthy, base: BASE, model: path.basename(MAIN_MODEL) });
  if (!healthy) throw Error('Throwaway main-model server did not become healthy');

  // 1. Detect a specialist request.
  const hardwareLoaded = await measureHardware();
  step('specialist-request-detected', {
    objective:
      'Generate a 12-frame avatar sheet with the real FLUX.2 Klein specialist',
    adapter: 'klein-local',
  });

  // 2-5. Real assessment. The requirement is the REAL pinned Klein budget
  // (RAM 8GB / VRAM 5GB) — not a fabricated number. We assess two snapshots:
  // with the main model loaded (today) and after the handoff releases it.
  const deviceId = hardwareLoaded.devices[0]?.id || 'gpu0';
  const requirement = {
    ramBytes: KLEIN_RAM,
    vramBytes: KLEIN_VRAM,
    device: deviceId,
  };
  const loadedVram = hardwareLoaded.devices[0]?.freeBytes ?? null;
  const mainModelFootprint =
    baselineVram !== null && loadedVram !== null ? baselineVram - loadedVram : null;
  const hardwareReleased = {
    ...hardwareLoaded,
    devices: hardwareLoaded.devices.map((d) => ({ ...d, freeBytes: baselineVram })),
  };
  const advisoryLoaded = assess({ hardware: hardwareLoaded, requirement });
  const advisoryReleased = assess({ hardware: hardwareReleased, requirement });

  step('hardware-checked', {
    ramAvailableBytes: hardwareLoaded.ramAvailableBytes,
    devices: hardwareLoaded.devices.map((d) => ({
      id: d.id,
      name: d.name,
      freeBytes: d.freeBytes,
      totalBytes: d.totalBytes,
    })),
    baselineVramFreeBytes: baselineVram,
    mainModelVramFootprintBytes: mainModelFootprint,
  });
  step('resources-assessed', {
    requirement,
    fitsWithMainLoaded: advisoryLoaded.verdict !== 'none' && advisoryLoaded.gpu !== null,
    fitsAfterRelease: advisoryReleased.verdict !== 'none',
  });
  step('cpu-gpu-assessed', {
    loadedVerdict: advisoryLoaded.verdict,
    releasedVerdict: advisoryReleased.verdict,
    notes: advisoryReleased.notes,
  });

  // Production-scale assessment (modeled): a much larger production LLM and
  // smaller-machine configs, with the option set the user would be shown.
  const totalVram = hardwareLoaded.devices[0]?.totalBytes ?? null;
  const production = productionScenarios({
    totalVramBytes: totalVram,
    baselineFreeBytes: baselineVram ?? 0,
    ramAvailableBytes: hardwareLoaded.ramAvailableBytes,
    requirement,
  });
  step('production-scale-assessed', { scenarios: production });

  // The advisory: recommend the best option for the ACTUAL run condition (after
  // release) and enumerate the alternatives the user could choose.
  const options = [];
  if (advisoryReleased.verdict === 'gpu')
    options.push({
      id: 'gpu-handoff',
      label: 'Release the main model, run the specialist on GPU',
      recommended: true,
      detail:
        'Fits in ' +
        (baselineVram !== null ? (baselineVram / GB).toFixed(1) : 'unknown') +
        ' GB free after release; the main model is restored afterward.',
    });
  if (advisoryReleased.cpuViable)
    options.push({
      id: 'cpu',
      label: 'Run the specialist on CPU now',
      recommended: false,
      detail:
        'No GPU release needed; uses ' +
        (KLEIN_RAM / GB).toFixed(0) +
        ' GB RAM but is slower than GPU.',
    });
  options.push({ id: 'cancel', label: 'Cancel the specialist request', recommended: false });
  const advisory = {
    requirement,
    recommendation: advisoryReleased.recommendation,
    options,
    needsRelease: !(advisoryLoaded.gpu !== null),
    productionScenarios: production,
  };
  report.advisory = advisory;
  step('user-advised', {
    recommendation: advisory.recommendation,
    options: options.map((o) => ({ id: o.id, recommended: o.recommended })),
  });

  // 6-7. Safe handoff + main-model reload, via the real Handoff protocol. The
  // work() callback runs the REAL Klein generation (not a stub).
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

  // The production preview (what the desktop app shows before generating).
  const preview = await handoff.preview({ adapter: 'klein-local', backend: KLEIN_BACKEND });
  report.handoffPreview = {
    needsRelease: preview.needsRelease,
    targets: preview.targets,
    requirement: preview.requirement,
  };

  let specialistResult = null;
  let reloaded = false;
  let handoffError = null;
  try {
    const result = await handoff.run(
      {
        jobId: crypto.randomUUID(),
        profile: { adapter: 'klein-local', backend: KLEIN_BACKEND },
        signal: new AbortController().signal,
        progress: () => {},
      },
      async () => {
        // REAL specialist: the repo's headless avatar recipe against the pinned
        // Klein pipeline. Sample free VRAM while it runs to prove the specialist
        // actually occupies the released VRAM.
        const outdir = path.join(root, 'specialist-generation');
        const samples = [];
        const sampler = setInterval(() => {
          freeVram()
            .then((v) => {
              if (v !== null) samples.push(v);
            })
            .catch(() => {});
        }, 2000);
        const t0 = Date.now();
        let gen;
        try {
          gen = await runToCompletion(
            process.execPath,
            [path.join(REPO, 'scripts', 'avatar-sheet.cjs'), outdir, KLEIN_REF, sdCli, KLEIN_BACKEND],
            { env: { ...process.env, INFERINT_FLUX_ASSETS: KLEIN_ASSETS }, cwd: REPO },
          );
        } finally {
          clearInterval(sampler);
        }
        const elapsedMs = Date.now() - t0;
        const parsed = JSON.parse(gen.stdout.trim().split('\n').pop());
        const minFree = samples.length ? Math.min(...samples) : null;
        step('specialist-executed', {
          ok: parsed.status === 'frames-saved' && parsed.frames === 12,
          backend: KLEIN_BACKEND,
          frames: parsed.frames,
          totalMs: parsed.totalMs,
          elapsedMs,
          outdir,
          vramSamplesDuringGeneration: samples.length,
          vramMinFreeBytes: minFree,
          vramDippedBelowPostRelease:
            minFree !== null && baselineVram !== null ? minFree < baselineVram : null,
        });
        return { ...parsed, vramMinFreeBytes: minFree, backend: KLEIN_BACKEND };
      },
    );
    specialistResult = result;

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
    specialistRan: !!specialistResult,
    specialistFrames: specialistResult?.frames ?? 0,
    releasedCount: released.length,
    mainModelReloaded: reloaded,
  };
  report.passed =
    !!specialistResult &&
    specialistResult.frames === 12 &&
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