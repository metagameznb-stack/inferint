'use strict';
// expression-sheet.cjs — mood x stage expression grids (e.g. 12 moods x 10
// stages at 128px native cells). Canonical-first: EVERY frame is generated
// independently from the character canonical (no chaining off a generated
// anchor), so exposure, framing and palette stay locked to the canonical
// across the whole grid. Grid: STAGES columns x MOODS rows — each row reads
// as one mood loop.
//
// Sequence naming: mood names pass through spec.seqMap (e.g. chatting->talk,
// sad->error) and a derived blink sequence comes from spec.blink
// ({from, stages, fps, loop}), so one template covers the repo-required six
// (idle/talk/blink/thinking/success/error) plus free-form moods.
//
// Wording rules for small cells (qualified 2026-12-09 — see
// docs/HEADLESS_SPRITE_TOOLS.md "Expression sheets"):
// - posture-scale motion (head bob/sway/droop/slump, blinks) reads at 128px;
//   breathing-scale shoulder motion does NOT — it vanishes at cell size.
// - never write fully-closed eyes in emotion rows: they render as a squished
//   or sleeping artifact. Use heavy-lidded/downcast; clean full blinks belong
//   to idle/blink stages only.
// - the template suffix pins bust-up framing and forbids props, so
//   prop-inviting stage text ("types at a terminal") cannot render desks,
//   keyboards or hands that break the grid.
//
// Host-side tool: complements (does not replace) the in-app generation path.
// Qualified on the Linux Vulkan sd-cli build only.
//
// usage: node scripts/expression-sheet.cjs <outdir> <ref.png> [exe] [backend] <cases.json>
//   cases.json  {"prefix","suffix","moods":[{name,stages[]}],"seqMap":{...},
//                "sequences":{mood:{fps,loop}},"blink":{from,stages,fps,loop}}
//               Starter template: resources/sprite/cases/expression-12moods-10stage.json
//               Frame count is exactly STAGES x MOODS (every stage generated).
// env:   INFERINT_FLUX_ASSETS  model dir (default ~/.cache/local-models/flux2-klein)
//        INFERINT_SD_CLI       sd-cli binary (default: "sd-cli" on PATH)
//        GEN_SIZE CELL_SIZE STAGES  (defaults 512 128 10)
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
  console.error('usage: expression-sheet.cjs <outdir> <ref.png> [exe] [backend] <cases.json>');
  process.exit(1);
}
const spec = JSON.parse(fs.readFileSync(casesPath, 'utf8'));
const rawExe = exeArg || process.env.INFERINT_SD_CLI || 'sd-cli';
const exe = /[\\/]/.test(rawExe) ? path.resolve(rawExe) : rawExe;
const backend = backendArg || 'vulkan';
fs.mkdirSync(outdir, { recursive: true });
const log = path.join(outdir, 'native.log');

const GEN = Number(process.env.GEN_SIZE || 512);
const CELL = Number(process.env.CELL_SIZE || 128);
const STAGES = Number(process.env.STAGES || 10);
const threads = Math.max(1, Math.min(8, Math.floor(os.availableParallelism() / 2)));
const moods = spec.moods;
if (moods.some(m => m.stages.length !== STAGES)) throw new Error('every mood must have exactly ' + STAGES + ' stages');

// Repo validator contract (src/sprite/manifest.cjs): the manifest must define
// all six required sequences. Mood names map through seqMap and blink is
// derived from a source mood — fail BEFORE paying for generation.
const REQUIRED = ['idle', 'talk', 'blink', 'thinking', 'success', 'error'];
const seqName = (m) => (spec.seqMap && spec.seqMap[m.name]) || m.name;
const covered = moods.map(seqName);
if (spec.blink) covered.push('blink');
const missing = REQUIRED.filter((n) => !covered.includes(n));
if (missing.length) throw new Error('cases file must cover the repo-required sequences: ' + missing.join(', '));
if (spec.blink) {
  const src = moods.findIndex((m) => m.name === spec.blink.from);
  if (src < 0) throw new Error('blink.from references unknown mood: ' + spec.blink.from);
  if (spec.blink.stages.some((s) => s < 0 || s >= STAGES)) throw new Error('blink.stages out of range');
}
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
if (backend !== 'vulkan') throw new Error('expression-sheet currently qualified on vulkan only');
baseArgs.push('--max-vram', '4');

const frames = [];
moods.forEach((m, mi) => m.stages.forEach((text, s) => {
  frames.push({ name: m.name + '-' + s, prompt: spec.prefix + text + spec.suffix });
}));
if (frames.length !== COLUMNS * ROWS) throw new Error(`frame count ${frames.length} != grid ${COLUMNS}x${ROWS}`);

const results = [];
for (let i = 0; i < frames.length; i++) {
  const out = path.join(outdir, i + '.png');
  // canonical-first: every frame references the canonical, independently.
  const refs = [refPng];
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

const mf = workflow.manifest('Expression sheet');
mf.frameWidth = CELL; mf.frameHeight = CELL;
mf.columns = COLUMNS; mf.rows = ROWS;
mf.sequences = {};
moods.forEach((m, mi) => {
  const cfg = (spec.sequences && spec.sequences[m.name]) || { fps: 4, loop: true };
  mf.sequences[seqName(m)] = {
    frames: m.stages.map((_, s) => mi * STAGES + s),
    fps: cfg.fps, loop: cfg.loop,
  };
});
if (spec.blink) {
  const src = moods.findIndex((m) => m.name === spec.blink.from);
  mf.sequences.blink = {
    frames: spec.blink.stages.map((s) => src * STAGES + s),
    fps: spec.blink.fps || 6,
    loop: spec.blink.loop !== false,
  };
}
fs.writeFileSync(path.join(outdir, 'manifest.json'), JSON.stringify(mf, null, 2));
console.log(JSON.stringify({ status: 'frames-saved', outdir, frames: results.length, grid: COLUMNS + 'x' + ROWS, totalMs: results.reduce((a, r) => a + r.ms, 0) }));
