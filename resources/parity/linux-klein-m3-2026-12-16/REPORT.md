# M3 — Klein image-generation Linux adapter: acceptance evidence

Date: 2026-12-16 · Host: Evo X2 / Strix Halo (gfx1151, 80 GB unified), Ubuntu 24.04, ROCm 7.2.1

## What was qualified

- **Runtime**: pinned Linux archive `sd-master-0915ceb-bin-Linux-Ubuntu-24.04-x86_64-rocm-10.1.0.zip`
  (release `master-1163-0915ceb`, same release pin as Windows `assets.json`),
  334,657,768 bytes, sha256 `5d8aa86a584f19d3ab2ee4cfe2ff2a078dc80d64dc7dfbaab10175ff4524f22c`,
  44 files, 1.63 GB uncompressed (extract policy in `assets.linux.json`: 2 GB total/entry budget,
  `build/bin/` prefix strip — vs Windows 256 MB cap).
- **Devices**: `sd-cli --list-devices` → `ROCm0` (AMD gfx1151, 81,920 MiB) + `CPU` (Ryzen AI MAX+ 395).
- **Model files**: identical pins to Windows (`flux-2-klein-4b-Q4_0.gguf` `d1023499…f9ff4`,
  `Qwen3-4B-Q4_K_M.gguf` `f6f85177…813a`, `flux2-vae.safetensors` `ca70d220…`) — no perplexity
  change; same engines, same weights, same generation args on both platforms.

## Acceptance run (headless harness, exact in-app recipe)

`scripts/avatar-sheet.cjs` (12-frame workflow.cjs recipe, frame 0 from reference + bundled
style, frames 1–11 chained on 0.png) against the pinned archive sd-cli, backend `ROCm0`:

- **12/12 frames OK**, totalMs **102,649** (~8.6 s/frame avg; frame 0 = 19.0 s incl. model load,
  frames 2–12 = 6.8–8.8 s) — matches the qualified Windows/Linux headless profile.
- Frame 0 visually verified: clean pixel-art character render, no corruption/artifacts
  (vision inspection; see `0.png`).
- All frames pass PNG + dimension validation in-harness.

## Platform gate

`scripts/ci-platform-gate.cjs` on linux-x64: **1585 tests / 1563 pass / 0 fail / 22 skips**
(exit 0). The +3 vs the M1 baseline (1582/1560) are the new `test/sprite-assets-linux.test.cjs`
cases (extract policy, Linux matches, /proc recovery watch).

## Code changes

- `src/sprite/assets.linux.json` (new): Linux pin manifest — same release + model hashes as
  Windows, ROCm runtime archive pin, Linux extract policy.
- `src/sprite/local-assets.cjs`: platform-selected manifest; parameterized extract policy
  (prefix strip for `build/bin/` nesting, 2 GB budget); `roles()` = `["gpu"]` on Linux vs
  `["cpu","vulkan"]` on Windows; `sd-cli` (no `.exe`); PowerShell probe check Windows-only.
- `src/sprite/generators/klein.cjs`: `ROCm\d+` backend pattern on Linux, ROCm device labels,
  `/proc`-based recovery watch (`linuxNativeMatches`, exported for tests), platform-correct
  executable name.
- `test/sprite-assets-linux.test.cjs` (new): 3 Linux-gated tests.

## Remaining owner step

In-app (Electron GUI) generation on a real Linux desktop session is the M5 owner-attended
qualification; the headless harness + gate qualify the adapter code path itself.