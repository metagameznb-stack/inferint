# Standalone Image Generation Pipeline — Live Evidence

Date: 2026-12-08/09 (QA host: Linux, Ryzen AI MAX+ 395, gfx1151, 96GB unified).
Question: can the avatar image-generation pipeline be used as a standalone,
accessible image generator (outside the sprite-sheet recipe and the Electron app)?
Answer: **yes — proven headless on Linux with the repo's pinned assets.**

## What made it possible

The repo's automatic setup targets Windows x64, but the *pinned runtime release*
(stable-diffusion.cpp `master-1163-0915ceb`) also ships Linux binaries:
`Linux-Ubuntu-24.04-x86_64-rocm-10.1.0`, `Linux-Ubuntu-26.04-x86_64-vulkan`,
`Linux-Ubuntu-26.04-x86_64` (CPU). The Linux ROCm package bundles
`sd-server` + `libggml-hip.so` + zen4 CPU backends.

The three pinned model files were downloaded and **sha256-verified against
`src/sprite/assets.json` exactly**:

| Role | File | Bytes | sha256 (first 16) |
|---|---|---|---|
| diffusion | flux-2-klein-4b-Q4_0.gguf | 2460378560 | d1023499ef3f2f82 |
| text | Qwen3-4B-Q4_K_M.gguf | 2497281312 | f6f8517777098610 |
| vae | flux2-vae.safetensors | 168120878 | ca70d2202afe6415 |

Server launched with the repo's exact recipe (klein.cjs sampling parity):
`--backend CPU --mmap --threads 8 --flash-attn auto --rng cpu --cfg-scale 1.0
--steps 4 --seed 271828 -W 512 -H 512 --weight-residency-ttl 600` on port 1244.

## Proven runs (real generations, not fixtures)

1. **Text-to-image**: "a watercolor fox sitting in an autumn forest, soft warm
   light" → 512×512 PNG, 690,247 bytes, completed in 92.1s (sampling 86.3s,
   ~21s/step on 8 zen4 threads). Vision-checked: coherent watercolor fox, no
   artifacts.
2. **Reference-conditioned** (the avatar pipeline's input path): the repo's
   untouched `workflow.cjs` anchor prompt + Relay starter frame-0 + bundled
   `style.png`, passed as structured `ref_images` (the server equivalent of
   sd-cli `-r`) → completed; output is a clean pixel-art bust portrait on the
   recipe's dark charcoal background. Identity fidelity to the specific
   reference is model-dependent — the repo's own acceptance record already
   states structural validation "does not prove good eyes, mouths, identity or
   artistic continuity" and requires human preview.

## Findings that matter for accessibility

- **Inline `<image:ID>` prompt images are rejected** with "inline prompt images
  require a compatible text encoder and vision weights" (`src/dgl/ops/prompt.cpp`
  `supports_prompt_images()`). The pinned Qwen3-4B is text-only. The structured
  **`ref_images`** field works with the same pin — use it, not prompt interpolation.
- **Prebuilt ROCm binary on gfx1151**: loads and detects the device
  (ROCm 10.1 build vs local ROCm 7.2.1 runtime) but 4-step sampling never
  completed a step in >8 minutes (pathological; GPU ~72% busy). CPU/zen4 backend
  is the reliable fallback (86s for the 4-step image).
- **Source-built Vulkan sd-cli: QUALIFIED (2026-12-09).** Built at the pinned
  commit 0915ceb (`-DSD_VULKAN=ON`, target `sd-cli`, build with `-j4` — `-j16`
  OOM-kills in the memory-capped worker cgroup). Detects `Vulkan0 = AMD Radeon
  Graphics (RADV GFX1151)` and generated the same 512×512 4-step fox in
  **4.9s total** (vs 92–95s CPU — ~19x faster), vision-verified coherent,
  near-identical output size (692,055 vs 690,247 bytes) at identical
  seed/recipe. Requires `LD_LIBRARY_PATH=<build>/lib:<build>/bin`.
  Binary: `~/.hermes/cache/scratch/sd-src/build/bin/sd-cli` (scratch: re-build
  if pruned — cmake flags and pitfalls recorded in the
  flux2-klein-image-pipeline skill).
- **fluxgen transport note**: `--exe` must be an absolute path (relative exe +
  spawn cwd double-resolves to ENOENT; the tool now resolves and reports spawn
  errors explicitly).
- **Background worker cgroups are memory-capped**: the first server run (no
  `--mmap`) was OOM-killed during VAE decode; a `-j16` source build was killed
  too. With `--mmap` (reclaimable file-backed pages) + residency TTL, idle RSS
  is ~177MB and jobs complete reliably. Build with `-j4` or lower.
- **Job API**: `POST /sdcpp/v1/img_gen {prompt, ref_images:[b64...]}` → poll
  `GET /sdcpp/v1/jobs/{id}` → `result.images[0].b64_json`. Statuses: queued →
  generating → completed/failed/cancelled.

## Durable artifacts (QA host)

- Generator: `~/.hermes/scripts/fluxgen.cjs` — transports: `--server <url>`
  (sdcpp API, proven) and `--exe <sd-cli>` (ready when a Linux sd-cli exists);
  modes: single image (`--prompt`, repeatable `--ref`) and `--recipe avatar`
  (repo's 12-frame chain via `workflow.cjs`, needs `INFERINT_REPO`).
- Assets: `~/.cache/local-models/flux2-klein/` (pinned models, hash-verified;
  `assets-pins.json` copied beside them so the tool survives repo pruning).
- Service: sd-server on `127.0.0.1:1244` (CPU, mmap, recipe defaults). Restart:
  see command above from `~/.cache/local-models/flux2-klein/bin/build/bin`
  with `LD_LIBRARY_PATH=.`.
- Fast GPU path: source-built Vulkan `sd-cli` at
  `~/.hermes/cache/scratch/sd-src/build/bin/sd-cli` (qualified 2026-12-09,
  4.9s/image); run via `fluxgen.cjs --exe <abs path> --backend vulkan` with
  `LD_LIBRARY_PATH=<build>/lib:<build>/bin`.

## Reproduction

```
node ~/.hermes/scripts/fluxgen.cjs --server http://127.0.0.1:1244 \
  --prompt "a watercolor fox sitting in an autumn forest, soft warm light" -o fox.png
# reference-conditioned:
node ~/.hermes/scripts/fluxgen.cjs --server http://127.0.0.1:1244 \
  --prompt "<workflow.cjs anchor prompt>" --ref character.png --ref style.png -o anchor.png
```

Raw job records and outputs: `~/.cache/local-models/flux2-klein/jobs/`,
`/tmp/sdcpp-final.json`, proof images under
`~/.hermes/cache/scratch/inferint-linux/proof-*.png` (scratch: 24h prune risk;
durable copies in the jobs dir).