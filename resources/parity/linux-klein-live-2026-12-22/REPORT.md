# Stage 2.3 — Live production-path sprite generation: acceptance evidence

Date: 2026-12-22 · Host: Evo X2 / Strix Halo (gfx1151, 80 GB unified), Ubuntu 24.04, ROCm 10.1.0 runtime (pinned)

## What was qualified

The **real production sprite path**, end to end, against the installed pinned assets —
not the M3 headless harness (`scripts/avatar-sheet.cjs`), which bypassed the product code:

`LocalAssets` (installed, pinned, verified) → `hardware()` measurement →
`Handoff` admission (quiesce → fits → work → cleanupConfirmed → restore) →
`SpriteService.generate` → `KleinGenerator` (prepare: verify + normalize) →
forked `generation-worker.cjs` supervisor → `sd-cli` (ROCm0) ×12 frames →
`pack` (4×3 atlas) → `importBytes` (persisted avatar artifact) → handoff restore.

Driver: `scripts/qualify-sprite-live.cjs` (headless Electron, real `nativeImage`).
Qualification root: disposable (`~/.hermes/cache/scratch/sprite-live-qual`), seeded with
hard links from the verified production install; production state untouched.
Host stub records the truth of this box: no app-managed inference runners exist
(loom-serve :8084 is a system service, never touched), so a memory shortfall must
refuse honestly (`targets()` empty) instead of silently releasing anything.

## Receipts (live-receipt.json in this directory)

- **Setup**: assets `installed: true` (5,460,438,518 B, 41 runtime pins); hardware
  `ROCm0 / AMD Radeon Graphics`, `totalBytes 85899345920` (80 GiB GTT), `freeBytes
  24504840192` (~22.8 GiB live GTT free **with the 53 GB chat model resident** —
  the residency honestly counts against the pool); options: CPU available, ROCm0
  available (no probe warning).
- **Handoff preview**: requirement RAM 8 GiB / VRAM 5 GiB on ROCm0; measured
  hardware clears it → `needsRelease: false`, `targets: []` — admission is honest
  and requires no eviction on this box.
- **Generation (success path)**: 12/12 frames, total **86,604 ms** through the full
  production path (includes asset verify, model load, packing, import). Sampling
  per frame 4.0–6.1 s (euler, 4 steps, seed 271828, flux2 scheduler) — consistent
  with the M3 headless profile (~8.6 s/frame incl. load). Handoff receipt: stage
  `completed`, `released: []`, restore context recorded. Generation receipt:
  `completed`. Worker: `status: completed`, `cleaned: true`. Host calls:
  `quiesce → finished` exactly once.
- **Artifact**: `sheet.png` 1024×768 (4×3 × 256), valid `inferint.sprite-sheet/1`
  manifest, imported into the avatar library (avatars 1 → 2). Vision-inspected:
  consistent character across all 12 frames, no blank/corrupt frames, expression
  coverage for talk/blink/thinking/success/error sequences.
- **Cancellation probe (contract: cancel/cleanup real provider work)**: generation
  started, cancelled at 30 s. Result: promise rejected (`Avatar generation
  cancelled`), worker `status: cancelled`, `cleaned: true` (supervisor confirmed
  native exit before the marker), handoff stage `restored` (error recorded),
  generation receipt `cancelled`, avatar library unchanged. Cancellation was
  checked before dispatch and after return; no partial artifact imported.

## Native log highlights (native.log in this directory)

- `ggml_cuda_init: found 1 ROCm devices (Total VRAM: 81920 MiB)` — exact match to
  the stage-2.2 measured domain (80 GiB GTT).
- `load_backend: loaded ROCm backend from …/runtime-gpu/libggml-hip.so` — the
  **installed production runtime**, not a staged copy.
- `Device 0: AMD Radeon Graphics, gfx1151 (0x1151)`, flash attention auto → on
  (HIP MMA), conv2d/conv3d direct auto → on.
- Weights: diffusion 2346.40 MiB, conditioner 2375.91 MiB, VAE 160.43 MiB.
- 12× `save result image … (success)`.

## Honesty contract

- No silent provider substitution: ROCm0 was chosen from measured availability;
  had it not fit, the handoff would have refused (no app-managed targets exist).
- No native KV restoration claimed: the restore context states cache-where-available
  plus context rebuild from saved history, no tool replay.
- Measurement unknowns stay unknown (`freeBytes: null` → unavailable), never guessed.

## Status

**live-verified** (contract §5: "qualify actual chat path and representative
production model where hardware permits"). The generation half of the chat-to-image
slice is now qualified on real hardware through real product code; the chat
delivery half (chat tool → artifact → inline render) remains the next increment.