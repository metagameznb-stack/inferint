# M4 — Vision bundle Linux staging: acceptance evidence

Date: 2026-12-16 · Host: Evo X2 / Strix Halo, Ubuntu 24.04, Ryzen AI MAX+ 395 (16c/32t)

## What was staged

- **Runtime**: official llama.cpp release tarball `llama-b11960-bin-ubuntu-x64.tar.gz`
  (22,686,210 B, sha256 `31cc3a6bc638ac6c48dc4b1b74888f1eaadf3d14227c1e5f67daf9a49541d97a`).
  `llama-server --version` reports **build 11960, commit 8642541b2** — the same build/commit
  as the qualified Windows CPU runtime pin (`b11960 / 8642541b2`), so engine parity is
  structural. Inventory pinned in `resources/vision/runtime-linux-cpu.json` (61 files;
  the 10 soname symlinks materialized as real copies because `artifact()` rejects links).
- **Supervisor**: `src/native/InferintVisionSupervisor` (linux-x64, .NET 10 self-contained,
  73,663,642 B) built by the extended `scripts/build-vision.cjs` from
  `SpeechSupervisor.Linux.cs` — identical stdin/stdout protocol to the Windows
  csc.exe build. Containment verified: child killed on stdin EOF.
- **Models**: `prepare-vision.cjs --all-candidates` (platform-neutral) staged and
  hash-verified all 4 VLM candidates + 2 OCR language packs. Verified byte-identical to
  the Windows pins in `resources/vision/candidates.json` — no perplexity change.
- **OCR toolchain**: `resources/vision/benchmark-toolchain` (sharp 0.35.5, tesseract.js
  7.0.0, tesseract6=6.0.1 alias) installed via `npm ci --ignore-scripts` — platform-neutral.
- **Fixtures**: 7 synthetic engineering images regenerated via `create-vision-fixtures.cjs`.
- **Bundle**: `scripts/stage-vision.cjs` Linux branch → `.cache/vision/bundle.json` with
  `target {platform: linux, arch: x64}`; `launch.cjs target()` gate passes. 6 profiles
  (2 OCR + 4 mtmd), 61 runtime pins.

## Acceptance runs (real VisionWorker path: supervisor → llama-server → describe)

Harness: `linux-vision-m4-smoke.cjs` (repo-external scratch; same construction as the M2
speech smoke), executed under `systemd-run --user --scope` (outside the 4 GB worker cgroup).

| profile | startup | screenshot fixture | invoice fixture | blank fixture |
|---|---|---|---|---|
| smolvlm-500m-q8 (CPU, 4 threads) | 279 ms | E42 + do-not-delete correct | full transcription incl. INV-2048, $25.00 | empty output (500M model behavior, not a platform fault) |
| gemma4-e2b-q4 (default profile) | 1,287 ms | **"Error Code: E42… Do not delete the backup."** ✓ | **"Invoice INV-2048 $25.00"** ✓ exact | **"NO TEXT"** ✓ exact |

Expected answers per fixture manifest: `Error E42; do not delete the backup.` /
`INV-2048; $25.00` / `NO TEXT`. gemma4-e2b-q4 (the default secondary profile the app
ships) matched all three. Per-fixture receipts: `smolvlm-500m-q8.json`, `gemma4-e2b-q4.json`.

## Platform gate

`scripts/ci-platform-gate.cjs` on linux-x64 with the M4 changes: **1585 tests / 1563 pass /
0 fail / 22 skips** (exit 0) — unchanged from the M3 baseline; no vision test regressions.

## Remaining owner steps

- In-app (Electron GUI) vision analysis on a real desktop session = M5 owner-attended
  qualification (same standing as M2/M3 GUI steps).
- Windows-side behavioral re-verification on real hardware remains an owner step.