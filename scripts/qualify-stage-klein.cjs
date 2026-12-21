'use strict';
// Qualification setup (host-side one-shot): stage the pinned Klein generation
// assets — FLUX.2 Klein 4B Q4_0 diffusion model, Qwen3-4B text encoder, FLUX.2
// VAE, and the CPU+Vulkan sd-cli runtimes — into an isolated directory using the
// repo's own pinned-download + sha256-verification machinery (LocalAssets).
//
// This is the SAME install path the desktop app uses, so the staged assets are
// byte-identical to the pins the Klein generator verifies at generation time.
// It is NOT part of the app runtime or the test gate; it exists so a W3/Linux
// qualification host can stand up the real specialist pipeline for the
// specialist-handoff acceptance (T04 4c-3).
//
// usage: node scripts/qualify-stage-klein.cjs [rootDir]
//   rootDir  default E:\hermes\qual-win\specialist (Windows) / ~/.hermes/cache/scratch/specialist-qual (elsewhere)
// After a successful run the model directory and sd-cli executables are printed.
const path = require('node:path');
const os = require('node:os');
const { LocalAssets } = require('../src/sprite/local-assets.cjs');

const defaultRoot =
  process.platform === 'win32'
    ? 'E:\\hermes\\qual-win\\specialist'
    : path.join(os.homedir(), '.hermes', 'cache', 'scratch', 'specialist-qual');
const root = process.argv[2] || defaultRoot;

const assets = new LocalAssets({ root });
const status0 = assets.status();
console.log(
  '[stage] target=' + assets.root + ' supported=' + status0.supported +
    ' installed=' + status0.installed + ' expectedBytes=' + status0.bytes,
);

assets
  .install({ progress: (m) => console.log('[stage] ' + m) })
  .then((status) => {
    const modelDir = assets.root;
    const out = {
      installed: status.installed,
      model: status.model,
      runtime: status.runtime,
      bytes: status.bytes,
      modelDir,
      sdCli: {
        vulkan: path.join(assets.runtime('vulkan'), assets.executable()),
        cpu: path.join(assets.runtime('cpu'), assets.executable()),
      },
      files: assets.source.files.map((f) => ({
        role: f.role,
        file: path.join(modelDir, f.file),
        bytes: f.bytes,
      })),
    };
    console.log('STAGE_OK ' + JSON.stringify(out, null, 2));
  })
  .catch((e) => {
    console.error('STAGE_FAIL ' + (e && e.stack ? e.stack : e));
    process.exit(1);
  });