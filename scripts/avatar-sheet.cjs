'use strict';
// avatar-sheet.cjs — run Inferint's exact avatar recipe (workflow.cjs 12 frames)
// headlessly against a chosen sd-cli, then the caller packs sheet.png + manifest.
// Frame chain mirrors src/sprite/generation-worker.cjs: frame 0 from references
// (character + bundled style), frames 1-11 chained on 0.png.
//
// Host-side tool: complements (does not replace) the in-app generation path.
// Qualified on Linux with the Vulkan sd-cli build (~5-9s/frame at 512^2, 4
// steps); CPU backend works but is ~90s/frame. See docs/HEADLESS_SPRITE_TOOLS.md.
//
// usage: node scripts/avatar-sheet.cjs <outdir> <ref.png> [exe] [backend] [styleHint] [cases.json]
//   ref.png     normalized character reference (<=1024px, RGB)
//   exe         sd-cli binary (default: $INFERINT_SD_CLI or "sd-cli" on PATH)
//   backend     vulkan (qualified) or cpu (slow reference path)
//   styleHint   appended to the anchor prompt (wardrobe/accessory pins)
//   cases.json  optional extra cells {"cases":[[name,text],...],"sequences":{...}}
//               using the repo edit-template so identity stays chained.
// env:   INFERINT_FLUX_ASSETS  model dir (default ~/.cache/local-models/flux2-klein)
//        GEN_SIZE CELL_SIZE COLUMNS ROWS  (defaults 512 256 4 3)
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const REPO = path.resolve(__dirname, '..');
const workflow = require(path.join(REPO, 'src/sprite/workflow.cjs'));
const ASSETS = process.env.INFERINT_FLUX_ASSETS
  || path.join(os.homedir(), '.cache/local-models/flux2-klein');

const outdir = process.argv[2];
const refPng = process.argv[3]; // normalized PNG reference
const exeArg = process.argv[4] || process.env.INFERINT_SD_CLI || 'sd-cli';
const exe = /[\\/]/.test(exeArg) ? path.resolve(exeArg) : exeArg;
const backend = process.argv[5] || 'vulkan';
if (!outdir || !refPng) {
  console.error('usage: avatar-sheet.cjs <outdir> <ref.png> [exe] [backend] [styleHint] [cases.json]');
  process.exit(1);
}
fs.mkdirSync(outdir, { recursive: true });
const log = path.join(outdir, 'native.log');
const style = path.join(REPO, 'resources/sprite/starters/style.png');

const threads = Math.max(1, Math.min(8, Math.floor(os.availableParallelism() / 2)));
const GEN = Number(process.env.GEN_SIZE || 512);
const CELL = Number(process.env.CELL_SIZE || 256);
const COLUMNS = Number(process.env.COLUMNS || 4);
const ROWS = Number(process.env.ROWS || 3);
// Optional extra cases + sequences (JSON: {cases:[[name,text]],sequences:{...}}).
// Extra frames use the repo's edit-template so identity/clothing stay chained.
const extra = process.argv[7] && fs.existsSync(process.argv[7])
  ? JSON.parse(fs.readFileSync(process.argv[7], 'utf8')) : null;
const EDIT_PREFIX = 'Edit this exact pixel-art portrait. ';
const EDIT_SUFFIX = ' Preserve the same character, facial proportions, nose, chin, head position, hairstyle, clothing, jewelry, body pose, lighting, canvas, framing, detailed pixel-art style and dark background. One portrait only. Do not add any new accessories.';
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
if (backend !== 'cpu') baseArgs.push('--max-vram', '4');

const frames = workflow.prompts(process.argv[6] || '');
if (extra) for (const [name, text] of extra.cases) frames.push({ name, prompt: EDIT_PREFIX + text + EDIT_SUFFIX });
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
  const res = spawnSync(exe, args, { cwd: path.dirname(exe), stdio: ['ignore', fd, fd], timeout: 10 * 60 * 1000 });
  fs.closeSync(fd);
  if (res.error) throw new Error('spawn failed: ' + res.error.message);
  if (res.status !== 0) throw new Error('frame ' + i + ' exited ' + (res.signal || res.status) + '; see ' + log);
  const b = fs.readFileSync(out);
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47 || b.readUInt32BE(16) !== GEN || b.readUInt32BE(20) !== GEN)
    throw new Error('frame ' + i + ' failed image validation');
  const ms = Date.now() - t0;
  results.push({ i, name: frames[i].name, ms, bytes: b.length });
  console.error(`frame ${i + 1}/${frames.length} ${frames[i].name} ok in ${(ms / 1000).toFixed(1)}s`);
}
const mf = workflow.manifest('Generated avatar');
mf.frameWidth = CELL;
mf.frameHeight = CELL;
mf.columns = COLUMNS;
mf.rows = ROWS;
if (extra && extra.sequences) Object.assign(mf.sequences, extra.sequences);
fs.writeFileSync(path.join(outdir, 'manifest.json'), JSON.stringify(mf, null, 2));
console.log(JSON.stringify({ status: 'frames-saved', outdir, frames: results.length, totalMs: results.reduce((a, r) => a + r.ms, 0) }));
