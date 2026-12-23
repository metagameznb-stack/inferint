#!/usr/bin/env node
/* Live acceptance driver: the CHAT-EXPOSED image generation path (UA-I01
 * stage 2.4), end to end through real product code.
 *
 *   cap_image_generate tool call -> SpriteChatTool.call (validation,
 *   cancellation wiring) -> registerSpriteDesktop.generateFromChat (saved
 *   reference + available backend, honest refusal) -> SpriteService.generate
 *   -> KleinGenerator -> forked worker -> sd-cli (ROCm) -> pack -> importBytes
 *   -> artifact registry record -> artifact bytes served for inline chat.
 *
 * The desktop here is the REAL composition root function from
 * src/sprite/desktop.cjs (the one main.cjs boots), not a reconstruction.
 * Only the Electron shell around it is stubbed: window/dialog/push/handle.
 * The host stub documents the truth of this box: no app-managed inference
 * runners exist, so admission must clear without releasing anything.
 *
 * Production state is never written: the qualification root is disposable
 * and seeded with hard links from the verified production install.
 *
 * Usage:
 *   electron --no-sandbox --disable-gpu scripts/qualify-chat-image.cjs
 *   (qualRoot from INFERINT_SPRITE_LIVE_DIR, default ~/.hermes/cache/scratch/sprite-live-qual)
 */
"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto");

const repo = path.join(__dirname, "..");
const qualRoot =
  process.env.INFERINT_SPRITE_LIVE_DIR ||
  path.join(os.homedir(), ".hermes/cache/scratch/sprite-live-qual");
const receiptPath = path.join(qualRoot, "chat-image-receipt.json");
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

async function main() {
  const { app, nativeImage } = require("electron");
  await app.whenReady();
  const { registerSpriteDesktop } = require(path.join(repo, "src/sprite/desktop.cjs"));
  const { ArtifactRegistry } = require(path.join(repo, "src/storage/artifact-registry.cjs"));
  const { SpriteChatTool, TOOL_NAME } = require(path.join(repo, "src/sprite/chat-tool.cjs"));
  const M = require(path.join(repo, "src/sprite/manifest.cjs"));

  // ---- Real desktop composition (the function main.cjs boots) ----
  const handlers = {};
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
  const desktop = registerSpriteDesktop({
    root: qualRoot,
    handle: (name, fn) => {
      handlers[name] = fn;
    },
    window: () => null,
    dialog: { showOpenDialog: async () => ({ canceled: true }) },
    push: () => {},
    nativeImage,
    generators: {},
    // Honest host stub: no app-managed inference runners on this box.
    // loom-serve (:8084) is a system service outside app authority, untouched.
    host,
    BrowserWindow: null,
    ipcMain: null,
    builtinRoot: path.join(repo, "resources/sprite/starters"),
    assetOptions: {},
  });

  const registry = new ArtifactRegistry({ root: qualRoot });
  const chatId = crypto.randomUUID();
  const tool = new SpriteChatTool({
    desktop: () => desktop,
    registry: () => registry,
    store: { root: qualRoot },
    chat: (id) => (id === chatId ? { id: chatId, projectId: null } : null),
  });

  log("setup.tool", {
    toolName: TOOL_NAME,
    exposed: tool.tools().length === 1,
    handlersRegistered: Object.keys(handlers).filter((h) => h.startsWith("sprite-")).sort(),
  });

  // Real reference: the tracked M3 evidence anchor (512x512).
  const anchor = fs.readFileSync(
    path.join(repo, "resources/parity/linux-klein-m3-2026-12-16/0.png"),
  );
  desktop.service.setReference(anchor, "m3-anchor");
  const reference = desktop.service.reference();
  log("setup.reference", { name: reference.name, bytes: reference.bytes.length });

  const avatarRoot = path.join(qualRoot, "sprite-display/avatars");
  const listAvatars = () =>
    fs
      .readdirSync(avatarRoot)
      .filter((d) => fs.statSync(path.join(avatarRoot, d)).isDirectory());
  const before = listAvatars();

  // ---- Phase: bounded refusal probe (no generation work) ----
  let refusal = null;
  try {
    await tool.call(TOOL_NAME, { style: "x".repeat(501) }, { context: { chatId } });
  } catch (e) {
    refusal = String(e.message);
  }
  log("refuse.oversizeStyle", {
    rejected: !!refusal,
    message: refusal,
    avatarsUnchanged: listAvatars().length === before.length,
  });
  if (!refusal || !/Style must be 1-500/.test(refusal))
    throw Error("Oversize style not refused: " + refusal);

  // ---- Phase: successful chat-exposed generation ----
  const t0 = Date.now();
  const result = await tool.call(TOOL_NAME, { style: "pixel-art assistant avatar" }, { context: { chatId } });
  const t1 = Date.now();
  const after = listAvatars();
  const added = after.filter((d) => !before.includes(d));
  if (added.length !== 1)
    throw Error("Expected exactly one new avatar, got: " + JSON.stringify(added));
  const avatarDir = path.join(avatarRoot, added[0]);
  const sheet = path.join(avatarDir, "sheet.png");
  const sheetImage = nativeImage.createFromPath(sheet);
  const entry = registry.get(result.artifactId);
  const handoffReceipt = readJson(path.join(qualRoot, "sprite-display/handoff.json"));
  const generationReceipt = readJson(path.join(qualRoot, "sprite-display/generation.json"));
  log("generate.success", {
    toolResult: {
      ok: result.ok,
      artifactId: result.artifactId,
      name: result.name,
      format: result.format,
      width: result.width,
      height: result.height,
      frames: result.frames,
    },
    ms: t1 - t0,
    avatarId: added[0],
    sheetSize: sheetImage.getSize(),
    artifact: {
      kind: entry.kind,
      chatId: entry.chatId,
      relative: entry.relative,
      bytes: entry.bytes,
      resolvesToSheet: registry.resolve(result.artifactId) === sheet,
    },
    handoffStage: handoffReceipt?.stage,
    handoffReleased: handoffReceipt?.released?.length,
    generationStatus: generationReceipt?.status,
    hostCalls: host.calls.slice(),
    avatarsBefore: before.length,
    avatarsAfter: after.length,
  });
  if (!result.ok) throw Error("Tool did not report success");
  if (result.width !== 1024 || result.height !== 768)
    throw Error("Tool result dimensions wrong");
  if (entry.kind !== "output" || entry.chatId !== chatId)
    throw Error("Artifact registry entry wrong");
  if (registry.resolve(result.artifactId) !== sheet)
    throw Error("Artifact does not resolve to the generated sheet");
  if (handoffReceipt?.stage !== "completed")
    throw Error("Handoff did not complete: " + JSON.stringify(handoffReceipt?.stage));

  // ---- Phase: inline presentation bytes (what artifact-bytes serves) ----
  const served = fs.readFileSync(registry.resolve(result.artifactId));
  const servedImage = nativeImage.createFromBuffer(served);
  log("present.bytes", {
    bytes: served.length,
    pngHeader: served.readUInt32BE(0) === 0x89504e47,
    decodedSize: servedImage.getSize(),
  });
  if (servedImage.isEmpty() || servedImage.getSize().width !== 1024)
    throw Error("Served bytes are not a decodable 1024px sheet");

  // ---- Phase: cancellation through the tool's abort wiring ----
  const controller = new AbortController();
  const cancelTimer = setTimeout(() => controller.abort(), 30_000);
  const beforeCancel = listAvatars().length;
  let cancelError = null;
  try {
    await tool.call(
      TOOL_NAME,
      { style: "cancel probe" },
      { signal: controller.signal, context: { chatId } },
    );
  } catch (e) {
    cancelError = String(e.message);
  } finally {
    clearTimeout(cancelTimer);
  }
  const jobRoot = path.join(qualRoot, "sprite-generator/jobs");
  const jobDirs = fs.existsSync(jobRoot)
    ? fs.readdirSync(jobRoot).filter((d) => fs.statSync(path.join(jobRoot, d)).isDirectory())
    : [];
  const latestJob = jobDirs
    .map((d) => path.join(jobRoot, d))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  const workerState = latestJob ? readJson(path.join(latestJob, "worker-state.json")) : null;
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
    avatarsUnchanged: listAvatars().length === beforeCancel,
  });
  if (!cancelError) throw Error("Cancellation did not reject the chat tool call");
  if (workerState?.cleaned !== true)
    throw Error("Worker cleanup not confirmed after cancellation");
  if (!["restored", "completed"].includes(handoffAfterCancel?.stage))
    throw Error("Handoff left in stage: " + handoffAfterCancel?.stage);
  if (listAvatars().length !== beforeCancel)
    throw Error("Cancelled generation left a partial avatar");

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