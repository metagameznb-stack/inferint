#!/usr/bin/env node
/* Stage 2.5 live durability acceptance: what this box can honestly exercise.
 *
 * The forced swap itself is NOT executable here (no larger pinned image model,
 * no eligible app-managed runner, unsafe to force) — recorded unverified by
 * scripts/qualify-handoff-25-scan.cjs. What IS verified live, through real
 * product code:
 *
 *   Phase A: controlled generation failure (pinned asset removed) → handoff
 *            failure recorded, restoration performed, no partial artifact.
 *   Phase B: real process crash mid-generation (SIGKILL of the driver while
 *            the worker runs) → pending handoff receipt blocks the next
 *            generation; recovery refuses while the orphaned worker is alive
 *            (uncertain exit); after the worker is confirmed stopped, recovery
 *            records the interrupted/cleaned evidence, restores, and unblocks.
 *
 * Real desktop composition (registerSpriteDesktop) + real sprite service +
 * real handoff + real worker. Host is the honest stub of this box (no
 * app-managed inference runners). Qualification root is disposable; production
 * state is never written (the Phase A unlink removes only the qual directory
 * entry of a hard link; production keeps its own).
 *
 * Usage:
 *   electron --no-sandbox --disable-gpu scripts/qualify-handoff-live.cjs
 */
"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  { spawn } = require("node:child_process");

const repo = path.join(__dirname, "..");
const qualRoot =
  process.env.INFERINT_SPRITE_LIVE_DIR ||
  path.join(os.homedir(), ".hermes/cache/scratch/sprite-live-qual");
const receiptPath = path.join(qualRoot, "handoff-25-receipt.json");
const phases = [];

function log(phase, data) {
  const entry = { phase, at: new Date().toISOString(), ...data };
  phases.push(entry);
  fs.mkdirSync(qualRoot, { recursive: true });
  fs.writeFileSync(receiptPath, JSON.stringify({ root: qualRoot, phases }, null, 2));
  console.log("[" + entry.phase + "] " + JSON.stringify(data).slice(0, 700));
}
function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}
function memSample() {
  const t = fs.readFileSync("/proc/meminfo", "utf8");
  const grab = (k) => {
    const m = t.match(new RegExp("^" + k + ":\\s+(\\d+)", "m"));
    return m ? Number(m[1]) * 1024 : null;
  };
  let gtt = null;
  try {
    const base = "/sys/class/drm/card0/device";
    const total = Number(fs.readFileSync(path.join(base, "mem_info_gtt_total"), "utf8").trim());
    const used = Number(fs.readFileSync(path.join(base, "mem_info_gtt_used"), "utf8").trim());
    gtt = { gttTotalBytes: total, gttFreeBytes: total - used };
  } catch {}
  return { memAvailableBytes: grab("MemAvailable"), ...gtt };
}
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

function honestHost() {
  const calls = [];
  return {
    calls,
    async quiesce() {
      calls.push("quiesce");
    },
    async targets() {
      calls.push("targets");
      return [];
    },
    async capture(t) {
      throw Error("No app-managed targets exist on this host: " + t.id);
    },
    async release(e) {
      throw Error("No app-managed targets exist on this host: " + e.id);
    },
    async restore(e) {
      calls.push("restore:" + e.id);
    },
    finished() {
      calls.push("finished");
    },
    failed(e) {
      calls.push("failed:" + e.id);
    },
  };
}

async function main() {
  const { app, nativeImage } = require("electron");
  await app.whenReady();
  const { registerSpriteDesktop } = require(path.join(repo, "src/sprite/desktop.cjs"));

  const buildDesktop = () =>
    registerSpriteDesktop({
      root: qualRoot,
      handle: () => {},
      window: () => null,
      dialog: { showOpenDialog: async () => ({ canceled: true }) },
      push: () => {},
      nativeImage,
      generators: {},
      host: honestHost(),
      BrowserWindow: null,
      ipcMain: null,
      builtinRoot: path.join(repo, "resources/sprite/starters"),
      assetOptions: {},
    });

  const anchor = fs.readFileSync(
    path.join(repo, "resources/parity/linux-klein-m3-2026-12-16/0.png"),
  );
  const installDir = path.join(qualRoot, "sprite-generator/klein-q4-0915ceb");
  const prodInstall = path.join(
    os.homedir(),
    ".local/share/inferint/sprite-generator/klein-q4-0915ceb",
  );
  const vaePin = path.join(installDir, "flux2-vae.safetensors");
  const vaeProd = path.join(prodInstall, "flux2-vae.safetensors");
  const vaeBytes = fs.statSync(vaeProd).size;
  const avatarRoot = path.join(qualRoot, "sprite-display/avatars");
  const listAvatars = () =>
    fs
      .readdirSync(avatarRoot)
      .filter((d) => fs.statSync(path.join(avatarRoot, d)).isDirectory());
  const avatarsBefore = listAvatars().length;

  // ---- Phase 0: baseline ----
  const desktop1 = buildDesktop();
  desktop1.service.setReference(anchor, "m3-anchor");
  log("phase0.baseline", {
    memory: memSample(),
    avatars: avatarsBefore,
    handoffStage: readJson(path.join(qualRoot, "sprite-display/handoff.json"))?.stage || null,
  });

  // ---- Phase A: controlled generation failure → restore ----
  fs.unlinkSync(vaePin); // qual directory entry only; production link intact
  log("phaseA.unlink", { removed: vaePin, productionIntact: fs.existsSync(vaeProd) });
  let failError = null;
  try {
    await desktop1.service.generate([{ bytes: anchor }], "failure probe");
  } catch (e) {
    failError = String(e.message);
  }
  const handoffA = readJson(path.join(qualRoot, "sprite-display/handoff.json"));
  const generationA = readJson(path.join(qualRoot, "sprite-display/generation.json"));
  log("phaseA.failure", {
    rejected: !!failError,
    error: failError,
    handoffStage: handoffA?.stage,
    handoffError: handoffA?.error || null,
    generationStatus: generationA?.status,
    avatarsUnchanged: listAvatars().length === avatarsBefore,
    memory: memSample(),
  });
  if (!failError) throw Error("Controlled failure did not reject generation");
  if (handoffA?.stage !== "restored")
    throw Error("Handoff did not restore after failure: " + handoffA?.stage);
  if (!handoffA?.error) throw Error("Handoff failure not recorded");
  if (generationA?.status !== "failed")
    throw Error("Generation receipt not failed: " + generationA?.status);
  if (listAvatars().length !== avatarsBefore)
    throw Error("Failure left a partial artifact");
  // Restore the pinned file (hard link back to the production entry).
  fs.linkSync(vaeProd, vaePin);
  if (fs.statSync(vaePin).size !== vaeBytes)
    throw Error("Relinked VAE size mismatch");
  log("phaseA.relink", { bytes: fs.statSync(vaePin).size, ok: true });

  // ---- Phase B: crash mid-generation → pending receipt → recovery ----
  const child = spawn(process.execPath, [path.join(__dirname, "qualify-handoff-crash-child.cjs")], {
    env: { ...process.env, INFERINT_SPRITE_LIVE_DIR: qualRoot },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let childLog = "";
  child.stdout.on("data", (d) => (childLog += d));
  child.stderr.on("data", (d) => (childLog += d));
  const jobsRoot = path.join(qualRoot, "sprite-generator/jobs");
  let latest = null;
  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline) {
    latest = readJson(path.join(jobsRoot, "latest.json"));
    if (latest?.workerPid) {
      try {
        process.kill(latest.workerPid, 0);
        break;
      } catch {}
    }
    await delay(2000);
  }
  if (!latest?.workerPid) throw Error("Crash child never reached a running worker");
  const workerPid = latest.workerPid;
  const jobDir = latest.directory;
  const jobBase = path.basename(jobDir);
  const nativeMatches = () => {
    const hits = [];
    for (const pid of fs.readdirSync("/proc").filter((d) => /^\d+$/.test(d))) {
      if (Number(pid) === process.pid) continue;
      let cmd = "";
      try {
        cmd = fs.readFileSync("/proc/" + pid + "/cmdline", "utf8");
      } catch {
        continue;
      }
      if (cmd.includes(jobBase)) hits.push(Number(pid));
    }
    return hits;
  };
  log("phaseB.crash", {
    workerPid,
    jobDir: jobBase,
    memoryBeforeKill: memSample(),
    childLog: childLog.slice(-300),
  });
  // Uncertain exit: SIGKILL the worker supervisor itself (it cannot run its
  // cleanup handlers), leaving the native sd-cli process orphaned and the
  // worker-state marker unconfirmed. The child's own spawner must then pause
  // restoration (recovery-required) instead of guessing.
  process.kill(workerPid, "SIGKILL");
  let pendingStage = null;
  const settleDeadline = Date.now() + 60_000;
  while (Date.now() < settleDeadline) {
    pendingStage = readJson(path.join(qualRoot, "sprite-display/handoff.json"))?.stage;
    if (pendingStage === "recovery-required") break;
    await delay(1000);
  }
  const orphans = nativeMatches();
  log("phaseB.pendingReceipt", {
    handoffStage: pendingStage,
    workerDead: (() => {
      try {
        process.kill(workerPid, 0);
        return false;
      } catch {
        return true;
      }
    })(),
    orphanedNativePids: orphans,
    childLog: childLog.slice(-300),
    memoryAfterKill: memSample(),
  });
  if (pendingStage !== "recovery-required")
    throw Error("Crash did not pause restoration: " + pendingStage);
  if (!orphans.length)
    log("phaseB.note", { info: "No orphaned native process found; recovery evidence check still applies" });
  // The child's flow has settled (recovery-required saved); freeze it.
  try {
    child.kill("SIGKILL");
  } catch {}
  if (child.exitCode === null && child.signalCode === null)
    await new Promise((r) => child.on("exit", r));

  // Fresh desktop instance reads the durable pending receipt from disk.
  const desktop2 = buildDesktop();
  const pendingStatus = desktop2.handoff.status();
  let gateError = null;
  try {
    await desktop2.service.generate([{ bytes: anchor }], "gate probe");
  } catch (e) {
    gateError = String(e.message);
  }
  log("phaseB.gate", {
    stage: pendingStatus.stage,
    needsRecovery: pendingStatus.needsRecovery,
    generateRejected: gateError,
  });
  if (!pendingStatus.needsRecovery || pendingStatus.stage !== "recovery-required")
    throw Error("Durable pending receipt not honored by fresh instance");
  if (!gateError || !/Recover the previous avatar resource handoff/.test(gateError))
    throw Error("Pending receipt did not block generation: " + gateError);

  // Recovery while the orphaned native process is alive must refuse.
  let recoverBlocked = null;
  try {
    await desktop2.handoff.recover();
  } catch (e) {
    recoverBlocked = String(e.message);
  }
  const stillAlive = nativeMatches();
  log("phaseB.recoverBlocked", {
    blocked: !!recoverBlocked,
    error: recoverBlocked,
    nativeStillAlive: stillAlive,
  });
  if (stillAlive.length && (!recoverBlocked || !/not been confirmed stopped/.test(recoverBlocked)))
    throw Error("Recovery did not refuse while native process alive: " + recoverBlocked);

  // Confirm the orphaned native work is stopped, then recover for real.
  for (const pid of stillAlive) {
    try {
      process.kill(pid, "SIGKILL");
      log("phaseB.killNative", { pid });
    } catch {}
  }
  if (stillAlive.length) await delay(2000);

  const recovered = await desktop2.handoff.recover();
  const workerState = readJson(path.join(jobDir, "worker-state.json"));
  const handoffC = readJson(path.join(qualRoot, "sprite-display/handoff.json"));
  log("phaseB.recovered", {
    stage: recovered?.stage,
    error: recovered?.error || null,
    pending: desktop2.handoff.pending(),
    workerState,
    handoffStage: handoffC?.stage,
    avatarsUnchanged: listAvatars().length === avatarsBefore,
    memory: memSample(),
  });
  if (handoffC?.stage !== "restored") throw Error("Recovery did not restore: " + handoffC?.stage);
  if (workerState?.cleaned !== true)
    throw Error("Cleanup evidence not recorded: " + JSON.stringify(workerState));
  if (desktop2.handoff.pending()) throw Error("Receipt still pending after recovery");
  if (listAvatars().length !== avatarsBefore)
    throw Error("Crash phase left a partial artifact");

  log("done", {
    ok: true,
    forcedSwap: "unverified — see qualify-handoff-25-scan.cjs receipt",
    receipt: receiptPath,
  });
  app.exit(0);
}

process.on("unhandledRejection", (e) => {
  log("fatal", { message: String(e && e.message), stack: String(e && e.stack).slice(0, 2000) });
  try {
    require("electron").app.exit(1);
  } catch {
    process.exit(1);
  }
});

const { app } = require("electron");
app
  .whenReady()
  .then(main)
  .catch((e) => {
    log("fatal", { message: String(e && e.message), stack: String(e && e.stack).slice(0, 2000) });
    app.exit(1);
  });

module.exports = { main };