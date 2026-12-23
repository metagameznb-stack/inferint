#!/usr/bin/env node
/* Stage 2.5 crash-phase child: starts a real generation through the real
 * desktop composition and then idles. The parent qualification driver kills
 * this process mid-generation to leave a genuinely pending handoff receipt.
 * Never exits on its own (the parent SIGKILLs it).
 *
 * Usage: electron --no-sandbox --disable-gpu scripts/qualify-handoff-crash-child.cjs
 */
"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");

const repo = path.join(__dirname, "..");
const qualRoot =
  process.env.INFERINT_SPRITE_LIVE_DIR ||
  path.join(os.homedir(), ".hermes/cache/scratch/sprite-live-qual");

async function main() {
  const { app, nativeImage } = require("electron");
  await app.whenReady();
  const { registerSpriteDesktop } = require(path.join(repo, "src/sprite/desktop.cjs"));
  // Honest host stub (box truth: no app-managed inference runners).
  const host = {
    async quiesce() {},
    async targets() {
      return [];
    },
    async capture(t) {
      throw Error("No app-managed targets: " + t.id);
    },
    async release(e) {
      throw Error("No app-managed targets: " + e.id);
    },
    async restore() {},
    finished() {},
    failed() {},
  };
  const desktop = registerSpriteDesktop({
    root: qualRoot,
    handle: () => {},
    window: () => null,
    dialog: { showOpenDialog: async () => ({ canceled: true }) },
    push: () => {},
    nativeImage,
    generators: {},
    host,
    BrowserWindow: null,
    ipcMain: null,
    builtinRoot: path.join(repo, "resources/sprite/starters"),
    assetOptions: {},
  });
  const anchor = fs.readFileSync(
    path.join(repo, "resources/parity/linux-klein-m3-2026-12-16/0.png"),
  );
  desktop.service.setReference(anchor, "m3-anchor");
  console.log("[child] reference seeded; starting generation");
  desktop.service
    .generate([{ bytes: anchor }], "crash phase probe")
    .catch((e) => console.log("[child] generation ended:", String(e.message)));
  console.log("[child] generation started; idling until killed by parent");
  // Idle forever; the parent SIGKILLs this process mid-generation.
}

const { app } = require("electron");
app.whenReady().then(main).catch((e) => {
  console.log("[child] fatal:", String(e.message));
  app.exit(1);
});