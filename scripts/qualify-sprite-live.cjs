#!/usr/bin/env node
/* Live acceptance driver: the REAL production sprite path, end to end.
 *
 *   LocalAssets (installed, pinned) -> hardware measurement -> Handoff admission
 *   -> SpriteService.generate -> KleinGenerator -> forked generation-worker
 *   -> sd-cli (ROCm) -> pack -> importBytes (avatar artifact) -> handoff restore.
 *
 * Runs under headless Electron because the production decode/normalize/pack path
 * uses real nativeImage. The qualification root is disposable and seeded with
 * hard links from the verified production install; production state is never
 * written. The host stub documents the truth of this box: no app-managed
 * inference runners exist, so a memory shortfall must refuse honestly instead
 * of silently releasing anything.
 *
 * Usage:
 *   electron --no-sandbox --disable-gpu scripts/qualify-sprite-live.cjs [qualRoot]
 */
"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");

const repo = path.join(__dirname, "..");
// Electron's argv contains its own flags; user args are unreliable, so the
// qualification root comes from the environment.
const qualRoot =
  process.env.INFERINT_SPRITE_LIVE_DIR ||
  path.join(os.homedir(), ".hermes/cache/scratch/sprite-live-qual");
const receiptPath = path.join(qualRoot, "live-receipt.json");
const phases = [];

function log(phase, data) {
  const entry = { phase, at: new Date().toISOString(), ...data };
  phases.push(entry);
  fs.mkdirSync(qualRoot, { recursive: true });
  fs.writeFileSync(receiptPath, JSON.stringify({ root: qualRoot, phases }, null, 2));
  console.log(
    "[" + entry.phase + "] " + JSON.stringify(data).slice(0, 600),
  );
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

async function main() {
  const { app, nativeImage } = require("electron");
  await app.whenReady();
  const { LocalAssets } = require(path.join(repo, "src/sprite/local-assets.cjs"));
  const { Handoff } = require(path.join(repo, "src/sprite/handoff.cjs"));
  const { SpriteService } = require(path.join(repo, "src/sprite/service.cjs"));
  const klein = require(path.join(repo, "src/sprite/generators/klein.cjs"));
  const M = require(path.join(repo, "src/sprite/manifest.cjs"));

  const assets = new LocalAssets({ root: qualRoot });
  const status = assets.status();
  log("setup.assets", status);
  if (!status.installed) throw Error("Production assets not installed: " + status.reason);

  const local = klein.create({
    assets,
    nativeImage,
    root: qualRoot,
    styleFile: path.join(repo, "resources/sprite/starters/style.png"),
  });

  // Honest host stub: this qualification box has no app-managed inference
  // runners. loom-serve (:8084) is a system service outside app authority and
  // is never touched. If admission ever needs more memory, targets() is empty
  // and the handoff must refuse honestly.
  const host = {
    calls: [],
    async quiesce(signal) {
      host.calls.push("quiesce");
      signal?.throwIfAborted?.();
    },
    async targets() {
      host.calls.push("targets");
      return [];
    },
    async capture(target) {
      throw Error("No app-managed targets exist on this host: " + target.id);
    },
    async release(entry) {
      throw Error("No app-managed targets exist on this host: " + entry.id);
    },
    async restore(entry) {
      host.calls.push("restore:" + entry.id);
    },
    finished() {
      host.calls.push("finished");
    },
    failed(entry) {
      host.calls.push("failed:" + entry.id);
    },
  };

  const hardware = await assets.hardware();
  log("setup.hardware", {
    ramAvailableBytes: hardware.ramAvailableBytes,
    ramTotalBytes: hardware.ramTotalBytes,
    devices: hardware.devices,
  });

  const options = await local.options();
  const rocm = (options.options || []).find(
    (o) => o.id.startsWith("ROCm") && o.available,
  );
  log("setup.options", {
    installed: options.setup?.installed,
    warning: options.warning || null,
    chosen: rocm ? { id: rocm.id, freeBytes: rocm.freeBytes, totalBytes: rocm.totalBytes } : null,
    all: (options.options || []).map((o) => ({ id: o.id, available: o.available, reason: o.reason || null })),
  });
  if (!rocm) throw Error("No available ROCm backend; live acceptance requires the production GPU path");

  const profile = local.validate({
    schema: "inferint.sprite-generator/1",
    adapter: "klein-local",
    backend: rocm.id,
  });

  const handoff = new Handoff({
    root: qualRoot,
    host,
    resources: () => assets.hardware(),
    budget: (p) => local.budget(p),
    cleanupConfirmed: (r) => local.cleanupConfirmed(r),
    onChange: () => {},
  });
  handoff.supports = (p) => p.adapter === "klein-local";

  const service = new SpriteService({
    root: qualRoot,
    builtins: [],
    handoff,
    generators: { "klein-local": local },
    decode: (bytes, info) => {
      const image = nativeImage.createFromBuffer(bytes);
      if (image.isEmpty()) return false;
      const size = image.getSize();
      return size.width === info.width && size.height === info.height;
    },
    changed: () => {},
  });
  service.configure(profile);

  const preview = await handoff.preview(profile);
  log("handoff.preview", {
    requirement: preview.requirement,
    ramAvailableBytes: preview.hardware?.ramAvailableBytes,
    devices: preview.hardware?.devices,
    needsRelease: preview.needsRelease,
    targets: preview.targets,
  });

  // Real reference: the tracked M3 evidence anchor (512x512).
  const anchor = fs.readFileSync(
    path.join(repo, "resources/parity/linux-klein-m3-2026-12-16/0.png"),
  );
  service.setReference(anchor, "m3-anchor");
  const reference = service.reference();
  log("service.reference", { name: reference.name, bytes: reference.bytes.length });

  // ---- Phase: successful generation through the full production path ----
  const avatarRoot = path.join(qualRoot, "sprite-display/avatars");
  const listAvatars = () =>
    fs
      .readdirSync(avatarRoot)
      .filter((d) => fs.statSync(path.join(avatarRoot, d)).isDirectory());
  const before = listAvatars();
  const t0 = Date.now();
  await service.generate([reference], "pixel-art assistant avatar");
  const t1 = Date.now();
  const after = listAvatars();
  const added = after.filter((d) => !before.includes(d));
  if (added.length !== 1)
    throw Error("Expected exactly one new avatar, got: " + JSON.stringify(added));
  const avatarDir = path.join(avatarRoot, added[0]);
  const sheet = path.join(avatarDir, "sheet.png");
  const sheetImage = nativeImage.createFromPath(sheet);
  const handoffReceipt = readJson(path.join(qualRoot, "sprite-display/handoff.json"));
  const generationReceipt = readJson(path.join(qualRoot, "sprite-display/generation.json"));
  log("generate.success", {
    avatarId: added[0],
    ms: t1 - t0,
    sheetExists: fs.existsSync(sheet),
    sheetSize: sheetImage.getSize(),
    manifestName: readJson(path.join(avatarDir, "manifest.json"))?.name || null,
    avatarsBefore: before.length,
    avatarsAfter: after.length,
    handoffStage: handoffReceipt?.stage,
    handoffReleased: handoffReceipt?.released?.length,
    generationStatus: generationReceipt?.status,
    hostCalls: host.calls.slice(),
  });
  if (!fs.existsSync(sheet)) throw Error("Generated sheet.png missing");
  const size = sheetImage.getSize();
  if (size.width !== 1024 || size.height !== 768)
    throw Error("Sheet dimensions wrong: " + size.width + "x" + size.height);
  if (handoffReceipt?.stage !== "completed")
    throw Error("Handoff did not complete: " + JSON.stringify(handoffReceipt?.stage));
  if (generationReceipt?.status !== "completed")
    throw Error("Generation receipt not completed: " + JSON.stringify(generationReceipt?.status));

  // ---- Phase: cancellation mid-generation ----
  const cancelAt = 30_000;
  const cancelTimer = setTimeout(() => {
    try {
      service.cancel();
    } catch (e) {
      log("cancel.timerError", { message: String(e.message) });
    }
  }, cancelAt);
  let cancelError = null;
  try {
    await service.generate([service.reference()], "cancel probe");
  } catch (e) {
    cancelError = String(e.message);
  } finally {
    clearTimeout(cancelTimer);
  }
  const jobRoot = path.join(qualRoot, "sprite-generator/jobs");
  const jobDirs = fs.existsSync(jobRoot)
    ? fs.readdirSync(jobRoot).filter((d) =>
        fs.statSync(path.join(jobRoot, d)).isDirectory(),
      )
    : [];
  const latestJob = jobDirs
    .map((d) => path.join(jobRoot, d))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  const workerState = latestJob
    ? readJson(path.join(latestJob, "worker-state.json"))
    : null;
  const handoffAfterCancel = readJson(path.join(qualRoot, "sprite-display/handoff.json"));
  const generationAfterCancel = readJson(path.join(qualRoot, "sprite-display/generation.json"));
  log("cancel.probe", {
    rejected: !!cancelError,
    error: cancelError,
    workerCleaned: workerState?.cleaned,
    workerStatus: workerState?.status,
    handoffStage: handoffAfterCancel?.stage,
    handoffError: handoffAfterCancel?.error || null,
    generationStatus: generationAfterCancel?.status,
    avatarsUnchanged: listAvatars().length === before.length + 1,
    hostCalls: host.calls.slice(),
  });
  if (!cancelError) throw Error("Cancellation did not reject the generation");
  if (workerState?.cleaned !== true)
    throw Error("Worker cleanup not confirmed after cancellation");
  if (!["restored", "completed"].includes(handoffAfterCancel?.stage))
    throw Error("Handoff left in stage: " + handoffAfterCancel?.stage);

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

// Electron executes this file as the app script but require.main !== module,
// so the entry runs unconditionally.
const { app } = require("electron");
app
  .whenReady()
  .then(main)
  .catch((e) => {
    log("fatal", { message: String(e && e.message), stack: String(e && e.stack).slice(0, 2000) });
    app.exit(1);
  });

module.exports = { main };