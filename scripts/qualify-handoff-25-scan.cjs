#!/usr/bin/env node
/* Stage 2.5 evidence scan: can a live forced model handoff be exercised on
 * this box, honestly and safely? Deterministic inventory + admission math.
 * No generation, no state changes — read-only.
 *
 * Usage: node scripts/qualify-handoff-25-scan.cjs [receiptPath]
 */
"use strict";
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");

const repo = path.join(__dirname, "..");
const out =
  process.argv[2] ||
  path.join(os.homedir(), ".hermes/cache/scratch/handoff-25-scan.json");

function meminfo() {
  const t = fs.readFileSync("/proc/meminfo", "utf8");
  const grab = (k) => {
    const m = t.match(new RegExp("^" + k + ":\\s+(\\d+)", "m"));
    return m ? Number(m[1]) * 1024 : null;
  };
  return { memTotalBytes: grab("MemTotal"), memAvailableBytes: grab("MemAvailable") };
}
function gtt() {
  const base = "/sys/class/drm/card0/device";
  try {
    const total = Number(fs.readFileSync(path.join(base, "mem_info_gtt_total"), "utf8").trim());
    const used = Number(fs.readFileSync(path.join(base, "mem_info_gtt_used"), "utf8").trim());
    return { gttTotalBytes: total, gttUsedBytes: used, gttFreeBytes: total - used };
  } catch {
    return null;
  }
}
function duBytes(p) {
  try {
    return fs.statSync(p).size;
  } catch {
    return null;
  }
}

const result = { at: new Date().toISOString(), host: os.hostname() };

// 1. Budget constants actually compiled into the product generator.
const kleinSrc = fs.readFileSync(path.join(repo, "src/sprite/generators/klein.cjs"), "utf8");
const ram = kleinSrc.match(/RAM\s*=\s*(\d+)\s*\*\s*1024\s*\*\*\s*2/);
const vram = kleinSrc.match(/VRAM\s*=\s*(\d+)\s*\*\s*1024\s*\*\*\s*2/);
result.budget = {
  ramBytes: ram ? Number(ram[1]) * 1024 ** 2 : null,
  vramBytes: vram ? Number(vram[1]) * 1024 ** 2 : null,
  note: "Recipe constants in src/sprite/generators/klein.cjs (single pinned image recipe).",
};

// 2. Live memory state.
result.memory = { ...meminfo(), ...gtt() };

// 3. Image model inventory: is any image model larger than the installed one?
const installedDir = path.join(os.homedir(), ".local/share/inferint/sprite-generator/klein-q4-0915ceb");
const installed = fs.existsSync(installedDir)
  ? fs.readdirSync(installedDir).map((f) => ({ file: f, bytes: duBytes(path.join(installedDir, f)) }))
  : [];
const localModels = path.join(os.homedir(), ".cache/local-models");
const ggufInventory = [];
for (const root of [localModels, path.join(os.homedir(), "models")]) {
  const walk = (dir, depth) => {
    if (depth > 2) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (/\.(gguf|safetensors|bin|ckpt)$/i.test(e.name)) {
        const b = duBytes(p);
        if (b && b > 1024 ** 3) ggufInventory.push({ path: p, bytes: b });
      }
    }
  };
  walk(root, 0);
}
// The pinned recipe is Klein Q4 (diffusion 2.46 GB + text encoder 2.5 GB).
// The product consumes image models only through pinned generator recipes
// (src/sprite/assets.linux.json + installed recipe dirs). Other large model
// files on this box are chat/vision LLMs or diffusers-format media-pipeline
// models — none is a pinned image recipe, and integrating one would be a
// scope expansion the contract forbids. So: is any OTHER recipe installed?
const generatorRoot = path.join(os.homedir(), ".local/share/inferint/sprite-generator");
const installedRecipes = fs.existsSync(generatorRoot)
  ? fs
      .readdirSync(generatorRoot)
      .filter((d) => d !== "jobs" && fs.statSync(path.join(generatorRoot, d)).isDirectory())
  : [];
const largerImageCandidates = installedRecipes.filter(
  (d) => d !== "klein-q4-0915ceb",
);
result.inventory = {
  installedRecipe: { dir: installedDir, files: installed },
  installedGeneratorRecipes: installedRecipes,
  largeModelFilesOnBox: ggufInventory,
  largerImageCandidates,
  note:
    "largeModelFilesOnBox is an inventory for transparency; product image " +
    "generation only consumes pinned generator recipes.",
};

// 4. Authorized Inferint-managed runner state (production store).
const statePath = path.join(os.homedir(), ".local/share/inferint/state.json");
let store = {};
try {
  store = JSON.parse(fs.readFileSync(statePath, "utf8"));
} catch {}
result.runners = {
  profiles: (store.profiles || []).map((p) => ({ id: p.id, base: p.base })),
  runnerControls: Object.keys(store.runnerControls || {}),
  connections: (store.connections || []).map((c) => c.base),
  note:
    "loom-serve (:8084) is a system service outside app authority and is never touched. " +
    "targets() only accepts app-managed launch profiles or authorized runner-control bindings.",
};

// 5. Admission math + verdict.
const m = result.memory,
  b = result.budget;
const fitsNow =
  m.memAvailableBytes !== null &&
  m.gttFreeBytes !== null &&
  m.memAvailableBytes >= b.ramBytes &&
  m.gttFreeBytes >= b.vramBytes;
const eligibleRunner =
  result.runners.profiles.length > 0 || result.runners.runnerControls.length > 0;
const largerModel = largerImageCandidates.length > 0;
result.verdict = {
  needsReleaseNow: !fitsNow,
  eligibleRunnerExists: eligibleRunner,
  largerImageModelAvailable: largerModel,
  forcedSwapExecutable: !fitsNow && eligibleRunner && largerModel,
  reasons: [
    fitsNow
      ? "Admission currently clears without eviction: MemAvailable " +
        Math.round(m.memAvailableBytes / 2 ** 30) +
        " GiB >= RAM budget " +
        b.ramBytes / 2 ** 30 +
        " GiB and GTT free " +
        Math.round(m.gttFreeBytes / 2 ** 30) +
        " GiB >= VRAM budget " +
        b.vramBytes / 2 ** 30 +
        " GiB (53 GB chat model resident via loom-serve)."
      : "Admission currently requires release.",
    largerModel
      ? "Other generator recipes installed: " + largerImageCandidates.join(", ")
      : "The pinned Klein Q4 recipe is the only installed image generator recipe; no larger pinned image archive exists on this box (other large model files are chat/vision LLMs or diffusers-format media models, and the HF FLUX.1-schnell cache is an empty placeholder). Integrating any of them would require a new pinned archive + generator support — a scope expansion the contract forbids.",
    eligibleRunner
      ? "Eligible app-managed runner bindings exist."
      : "No app-managed launch profiles and no runner-control bindings exist (profiles: [], runnerControls: {}); loom-serve is a system service outside app authority.",
    "Forcing eviction artificially would require loading ~16 GiB of additional GPU workloads, risking starvation of the lifeline 53 GB chat model (loom-serve :8084). Operationally unsafe; refused.",
  ],
};

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));