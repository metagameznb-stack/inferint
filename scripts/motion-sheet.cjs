'use strict';
// motion-sheet.cjs — body-motion loops: one animation loop per mood/action.
// Anchor is a waist-up portrait (body motion visible); every frame chains
// off the anchor with a motion-only edit template. Grid: STAGES columns x
// MOODS rows, so each row reads as one animation loop.
//
// Host-side tool: complements (does not replace) the in-app generation path.
// Qualified on the Linux Vulkan sd-cli build only; the CPU path at 1024^2
// masters is prohibitively slow (~90s+/frame) and unqualified. See
// docs/HEADLESS_SPRITE_TOOLS.md.
//
// usage: node scripts/motion-sheet.cjs <outdir> <ref.png> [exe] [backend] <cases.json>
//   cases.json  {"anchor","editPrefix","editSuffix","moods":[{name,stages[5]}],"sequences":{...}}
//               Starter template: resources/sprite/cases/motion-6moods-5stage.json
//               Frame count is exactly STAGES x MOODS (the anchor doubles as
//               idle stage 0 — do not add a separate idle-0 stage).
// env:   INFERINT_FLUX_ASSETS  model dir (default ~/.cache/local-models/flux2-klein)
//        INFERINT_SD_CLI       sd-cli binary (default: "sd-cli" on PATH)
//        GEN_SIZE CELL_SIZE STAGES  (defaults 1024 384 5)
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '..');
const workflow = require(path.join(REPO, 'src/sprite/workflow.cjs'));
const ASSETS = process.env.INFERINT_FLUX_ASSETS
  || path.join(os.homedir(), '.cache/local-models/flux2-klein');

const [outdir, refPng, exeArg, backendArg, casesPath] = process.argv.slice(2);
if (!outdir || !refPng || !casesPath) {
  console.error('usage: motion-sheet.cjs <outdir> <ref.png> [exe] [backend] <cases.json>');
  process.exit(1);
}
const spec = JSON.parse(fs.readFileSync(casesPath, 'utf8'));
const rawExe = exeArg || process.env.INFERINT_SD_CLI || 'sd-cli';
const exe = /[\\/]/.test(rawExe) ? path.resolve(rawExe) : rawExe;
const backend = backendArg || 'vulkan';
fs.mkdirSync(outdir, { recursive: true });
const log = path.join(outdir, 'native.log');
const style = path.join(REPO, 'resources/sprite/starters/style.png');

const GEN = Number(process.env.GEN_SIZE || 1024);
const CELL = Number(process.env.CELL_SIZE || 384);
const STAGES = Number(process.env.STAGES || 5);
const threads = Math.max(1, Math.min(8, Math.floor(os.availableParallelism() / 2)));
const moods = spec.moods;
if (moods.some(m => m.stages.length !== STAGES)) throw new Error('every mood must have exactly ' + STAGES + ' stages');
// Repo validator contract (src/sprite/manifest.cjs): the manifest must define
// all six required sequences. Mood names become sequence names, so the cases
// file must cover them — fail BEFORE paying for generation.
const REQUIRED = ['idle', 'talk', 'blink', 'thinking', 'success', 'error'];
const missing = REQUIRED.filter((n) => !moods.some((m) => m.name === n));
if (missing.length) throw new Error('cases file must define moods covering the repo-required sequences: ' + missing.join(', '));
const COLUMNS = STAGES, ROWS = moods.length;

const baseArgs = [
  '--diffusion-model', path.join(ASSETS, 'flux-2-klein-4b-Q4_0.gguf'),
  '--llm', path.join(ASSETS, 'Qwen3-4B-Q4_K_M.gguf'),
  '--vae', path.join(ASSETS, 'flux2-vae.safetensors'),
  '--backend', backend,
  '--offload-to-cpu',
  '--threads', String(threads),
  '--flash-attn', 'auto',
  '--rng', 'cpu',
  '--sampling-method', 'euler',
  '--scheduler', 'flux2',
  '--cfg-scale', '1.0',
  '--steps', '4',
  '--seed', '271828',
  '-W', String(GEN), '-H', String(GEN),
];
if (backend !== 'vulkan') throw new Error('motion-sheet currently qualified on vulkan only');
baseArgs.push('--max-vram', '4');

// frame list: frame 0 IS idle stage 0 (the anchor prompt doubles as the
// neutral rest stage); every other frame chains off it with the motion edit.
const frames = [{ name: 'idle-0', prompt: spec.anchor }];
moods.forEach((m, mi) => m.stages.forEach((text, s) => {
  const idx = mi * STAGES + s;
  if (idx === 0) return; // anchor already generated idle-0
  frames.push({ name: m.name + '-' + s, prompt: spec.editPrefix + text + spec.editSuffix });
}));
if (frames.length !== COLUMNS * ROWS) throw new Error(`frame count ${frames.length} != grid ${COLUMNS}x${ROWS}`);

const results = [];
for (let i = 0; i < frames.length; i++) {
  const out = path.join(outdir, i + '.png');
  const refs = i === 0 ? [refPng, style] : [path.join(outdir, '0.png')];
  for (const r of refs) if (!fs.existsSync(r)) throw new Error('missing reference ' + r);
  const args = [...baseArgs, '-o', out, '-p', frames[i].prompt];
  for (const r of refs) args.push('-r', r);
  const t0 = Date.now();
  const fd = fs.openSync(log, 'a', 0o600);
  const res = spawnSync(exe, args, { cwd: path.dirname(exe), stdio: ['ignore', fd, fd], timeout: 15 * 60 * 1000 });
  fs.closeSync(fd);
  if (res.error) throw new Error('spawn failed: ' + res.error.message);
  if (res.status !== 0) throw new Error('frame ' + i + ' exited ' + (res.signal || res.status) + '; see ' + log);
  const b = fs.readFileSync(out);
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47 || b.readUInt32BE(16) !== GEN || b.readUInt32BE(20) !== GEN)
    throw new Error('frame ' + i + ' failed image validation');
  const ms = Date.now() - t0;
  results.push({ i, name: frames[i].name, ms });
  console.error(`frame ${i + 1}/${frames.length} ${frames[i].name} ok in ${(ms / 1000).toFixed(1)}s`);
}

const mf = workflow.manifest('Generated avatar');
mf.frameWidth = CELL; mf.frameHeight = CELL;
mf.columns = COLUMNS; mf.rows = ROWS;
mf.sequences = {};
for (const m of moods) {
  const cfg = spec.sequences[m.name] || { fps: 4, loop: true };
  mf.sequences[m.name] = {
    frames: m.stages.map((_, s) => moods.indexOf(m) * STAGES + s),
    fps: cfg.fps, loop: cfg.loop,
  };
}
fs.writeFileSync(path.join(outdir, 'manifest.json'), JSON.stringify(mf, null, 2));
console.log(JSON.stringify({ status: 'frames-saved', outdir, frames: results.length, grid: COLUMNS + 'x' + ROWS, totalMs: results.reduce((a, r) => a + r.ms, 0) }));
