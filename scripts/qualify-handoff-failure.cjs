#!/usr/bin/env node
/* Stage 2.5 Phase C: controlled generation failure with CONFIRMED cleanup.
 *
 * Completes the durability matrix the earlier phases left open:
 *   - Phase A (qualify-handoff-live.cjs): pre-admission failure (asset
 *     integrity) rejects before handoff admission.
 *   - Phase B (qualify-handoff-live.cjs): uncertain worker exit (SIGKILL of
 *     the supervisor) pauses restoration (recovery-required) until recovery
 *     confirms cleanup; pending receipts block new generation.
 *   - Phase C (this script): a failure INSIDE the admitted handoff run whose
 *     cleanup is confirmable (native sd-cli terminated, worker writes its
 *     cleaned marker) → handoff.run's finally confirms cleanup, performs
 *     restoration and records the failure — the normal failure path.
 *
 * Method: start a real generation (real desktop composition), wait for the
 * native sd-cli process, SIGTERM it mid-generation. The worker supervisor
 * observes the native exit, records cleaned:true, and the spawner rejects;
 * the handoff must then restore and save the failure.
 *
 * Usage:
 *   electron --no-sandbox --disable-gpu scripts/qualify-handoff-failure.cjs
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
const receiptPath = path.join(qualRoot, "handoff-25-phasec-receipt.json");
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
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const { app } = require("electron");
  await app.whenReady();

  const avatarRoot = path.join(qualRoot, "sprite-display/avatars");
  const listAvatars = () =>
    fs
      .readdirSync(avatarRoot)
      .filter((d) => fs.statSync(path.join(avatarRoot, d)).isDirectory());
  const avatarsBefore = listAvatars().length;

  const child = spawn(
    process.execPath,
    [path.join(__dirname, "qualify-handoff-crash-child.cjs")],
    {
      env: { ...process.env, INFERINT_SPRITE_LIVE_DIR: qualRoot },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let childLog = "";
  child.stdout.on("data", (d) => (childLog += d));
  child.stderr.on("data", (d) => (childLog += d));

  const jobsRoot = path.join(qualRoot, "sprite-generator/jobs");
  const nativePids = (jobBase) => {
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

  // Wait for the worker supervisor to appear.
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
  if (!latest?.workerPid) throw Error("Child never reached a running worker");
  const jobBase = path.basename(latest.directory);

  // Wait for the native sd-cli process and let it work for a bit.
  let natives = [];
  const nativeDeadline = Date.now() + 120_000;
  while (Date.now() < nativeDeadline) {
    natives = nativePids(jobBase);
    if (natives.length) break;
    await delay(2000);
  }
  if (!natives.length) throw Error("No native generation process appeared");
  log("phaseC.setup", {
    workerPid: latest.workerPid,
    jobDir: jobBase,
    nativePids: natives,
    childLog: childLog.slice(-300),
  });
  // Frames rotate the native process every few seconds, so catch a live one
  // and terminate it immediately (scan + kill in one tight loop, no delay).
  const alive = (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  let killed = null;
  const catchDeadline = Date.now() + 90_000;
  while (Date.now() < catchDeadline && !killed) {
    for (const pid of nativePids(jobBase)) {
      if (!alive(pid)) continue;
      try {
        process.kill(pid, "SIGTERM");
        killed = pid;
        log("phaseC.sigterm", { pid });
        break;
      } catch (e) {
        log("phaseC.sigtermError", { pid, error: String(e.message) });
      }
    }
    if (!killed) await delay(300);
  }
  if (!killed) throw Error("Never caught a live native process to terminate");

  // The admitted handoff run must now fail, confirm cleanup, restore, and
  // record the failure.
  let stage = null;
  const settle = Date.now() + 150_000;
  while (Date.now() < settle) {
    stage = readJson(path.join(qualRoot, "sprite-display/handoff.json"))?.stage;
    if (["restored", "recovery-required"].includes(stage)) break;
    await delay(2000);
  }
  const handoff = readJson(path.join(qualRoot, "sprite-display/handoff.json"));
  const generation = readJson(path.join(qualRoot, "sprite-display/generation.json"));
  const workerState = readJson(path.join(latest.directory, "worker-state.json"));
  log("phaseC.result", {
    stage: handoff?.stage,
    error: handoff?.error || null,
    generationStatus: generation?.status,
    workerStatus: workerState?.status,
    workerCleaned: workerState?.cleaned,
    avatarsUnchanged: listAvatars().length === avatarsBefore,
    childLog: childLog.slice(-400),
  });
  if (handoff?.stage !== "restored")
    throw Error("Failure did not restore the handoff: " + handoff?.stage);
  if (!handoff?.error) throw Error("Failure not recorded in the handoff receipt");
  if (generation?.status !== "failed")
    throw Error("Generation receipt not failed: " + generation?.status);
  if (workerState?.cleaned !== true)
    throw Error("Worker cleanup not confirmed: " + JSON.stringify(workerState));
  if (listAvatars().length !== avatarsBefore)
    throw Error("Failure left a partial artifact");

  try {
    child.kill("SIGKILL");
  } catch {}
  if (child.exitCode === null && child.signalCode === null)
    await new Promise((r) => child.on("exit", r));
  log("done", { ok: true, receipt: receiptPath });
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