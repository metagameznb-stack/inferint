# Alpha completion contract — slice 2 execution record

Date: 2026-12-22. Contract: Inferint Alpha Completion and Integration Contract v1.0
(2026-12-22). Resume seed: `docs/plans/2026-12-22-alpha-contract-slice2-resume.md`.
This record is the contract's mandated start statement for slice 2 (§5) and its running
receipt log. It is not a roadmap: every work item maps to an existing ledger ticket and seam.

## Start statement (contract §10)

- **User outcome (§5 first mandate)**: one real chat-to-image vertical slice — a request in
  the normal chat interface produces an image through the installed application path
  (production dispatch, real provider, actual persisted state), with honest resource
  admission, cancellation and recovery. Backend: Klein / FLUX.2-klein-4B via
  stable-diffusion.cpp (ROCm on Linux), the backend the owner asked to keep for testing.
- **Existing authorities (extend, never replace)**: `src/sprite/` subsystem —
  `local-assets.cjs` (pinned asset install/verify), `generators/klein.cjs` (provider
  lifecycle + sprite workflow), `generation-worker.cjs` (one-job supervisor),
  `handoff.cjs` (durable resource lease), `capacity.cjs`, `service.cjs`; chat image
  actions (`sprite-generate`, `sprite-cancel`) through the existing actions contract;
  artifact registry for result presentation.
- **Missing connection identified against current HEAD** (traced, not assumed):
  the production asset install path had never completed on Linux. `extract()` in
  `src/sprite/local-assets.cjs` rejected every symlink entry ("Unsupported runtime
  archive"); the pinned ROCm archive (`master-1163-0915ceb`, pin `5d8aa86a…f22c`,
  334,657,768 B) carries 12 SONAME symlink entries, several chained
  (`libggml.so → libggml.so.1 → libggml.so.1.0.0`). `assets.verify()` gates
  `prepare()` — no generation options exist until install completes. The M3 Linux
  acceptance (12/12 frames, 2026-12-16) ran through `scripts/avatar-sheet.cjs` against a
  manually staged archive and therefore never exercised this path; the defect was
  reproduced first (install driver failed at the symlink rejection, then at chained-link
  resolution) before any edit.
- **Secondary defect found in the same path**: extracted files were written with a
  hardcoded `0o600` mode; `sd-cli` is `0755` in the archive. The production generation
  worker spawns `job.executable` directly — a `0600` binary fails with EACCES. The
  M3/manual staging path preserved exec bits, masking the defect.
- **Bounded acceptance checks**: production install of the pinned assets completes and
  verifies on this host; the prepared runtime contains no symlinks; `sd-cli` is
  executable; the production device path (`LocalAssets.devices()` →
  `sd-cli --list-devices`) enumerates the real ROCm device; regression suites and the
  established platform gate pass; escaping/dangling/cyclic links stay rejected.

## Stage log

| Stage | Tickets | Content | Status |
|---|---|---|---|
| 2.1 | UA-I01 ( prerequisite) | Linux production asset install path: SONAME symlink entries recorded and materialized as verified copies of their chain-resolved target (bare-name-only targets, cycle detection, COPYFILE_EXCL, copies counted against the extract budget, pins describe the copies in both inspection and install modes so `verifyRuntimes` name/digest exactness holds); owner exec bit preserved from the archive unix mode (`0o600 \| mode&0o100`); 2 regression tests (materialization chain + escaping/dangling/cyclic rejection) | live-verified (install path) |
| 2.2 | UA-I01 (§5 hardware measurement) | Honest unified-memory measurement: the runtime's own VRAM report (ggml `Device N: … VRAM: X MiB`, rides stderr — `exec` gained an opt-in `mergeStderr`) decides which driver memory domain the device allocates from (`pickDeviceMemory`: closest-domain match, free side from live driver counters; no report → unknown, never guessed); `linuxVram()` now returns both domains (visible carve-out + GTT pool). Fixes the APU mis-measurement that marked ROCm0 unavailable behind the 5 GiB gate; 2 regression tests (pure domain match + devices wiring) | live-verified (measurement) |
| 2.3 | UA-I01 (§5 vertical slice, generation half) | Live acceptance of the real production path: `LocalAssets` → honest hardware measurement → `Handoff` admission (quiesce → fits → work → cleanupConfirmed → restore) → `SpriteService.generate` → `KleinGenerator` → forked `generation-worker` → `sd-cli` ROCm0 ×12 frames → pack → `importBytes`. Driver `scripts/qualify-sprite-live.cjs` (headless Electron, real nativeImage) against a disposable root seeded from the verified install; production state untouched. Success path 12/12 frames in 86.6 s (handoff `completed`, released `[]`, worker `cleaned:true`, sheet 1024×768 + valid manifest, vision-inspected); cancellation probe at 30 s rejected, worker `cancelled`+`cleaned:true`, handoff `restored`, receipt `cancelled`, library unchanged. Evidence `resources/parity/linux-klein-live-2026-12-22/` | live-verified (generation half) |

Statuses follow contract §3. The install/verify/device-probe path is **live-verified**
against the real pinned archive on real ROCm hardware (receipts below). The generation
half of the chat-to-image slice is **live-verified** through real product code on the
installed production assets (stage 2.3 receipts below); the chat delivery half
(chat tool → artifact → inline render) remains the next increment.

## Receipts (stage 2.1)

- Reproduction before fix: `scripts`-external install driver against the live manifest
  failed `Unsupported runtime archive` at the symlink rejection (first attempt) and
  `Symlink target not found: libggml-base.so.1` (intermediate chained-link gap) — both
  logged under `~/.hermes/cache/scratch/install-klein-live*.log`.
- After fix: production install completed — `INSTALL_VERIFY_OK`, install root
  `~/.local/share/inferint/sprite-generator/klein-q4-0915ceb`, 41 runtime pins,
  **0 symlinks on disk** (`find runtime-gpu/ -type l` empty), `sd-cli` mode `700`,
  materialized copies byte-identical to their targets (verified by `verify()` digests).
- Live device probe through the production path (`LocalAssets.devices()`):
  `ROCm0 / AMD Radeon Graphics`, source `sd-cli --list-devices` — the installed
  executable runs on the real gfx1151 APU.
- Regression: sprite asset suites 10/10; full suite on pinned node v24.14.0
  (TMPDIR=/tmp): **2015 tests / 1997 pass / 0 fail / 18 skipped, exit 0**
  (+2/+2 over the slice-1 baseline 2013/1995/0/18). Established platform gate
  (`scripts/ci-platform-gate.cjs`) re-run on the same tree: 2015/1997/0/18
  exit 0 (gate log `~/.hermes/cache/scratch/platform-gate-slice2-stage1.log`).
- CI run `51181857069` (`54abd40`): success linux + windows (platform source
  and package gates, including both platform release packages).
- Security invariants preserved: the prepared runtime never contains symlinks
  (`plain()` still rejects them everywhere); link targets must be bare names inside
  the runtime directory and resolve only to files extracted from the same verified
  archive; escaping (`../`), dangling and cyclic targets fail closed; extract budget
  (`maxTotalBytes`) accounts for materialized copies.

## Receipts (stage 2.2 — honest hardware measurement)

- Defect (measured, not assumed): on this unified-memory APU (Strix Halo, gfx1151) the
  driver exposes a 2 GiB visible carve-out (`mem_info_vram_total`) and an 80 GiB GTT pool
  (`mem_info_gtt_total`); the ROCm runtime allocates from GTT and reports it itself
  (`ggml_cuda_init: found 1 ROCm devices (Total VRAM: 81920 MiB)` — rides **stderr**).
  The old `linuxVram()` stamped the carve-out onto the device, so the in-app 5 GiB gate
  marked `ROCm0` unavailable although M3 generated 12/12 frames on it headlessly.
- Fix: `exec` gained an opt-in `mergeStderr` (no behavior change for existing callers);
  `linuxDevices()` merges the runtime's own per-device VRAM report and
  `pickDeviceMemory()` matches it to the closest driver domain (free side from that
  domain's live counters; no report → `null`, never guessed). `linuxVram()` now returns
  both domains.
- Live re-probe through the production path (`LocalAssets.devices()` on the installed
  assets): `ROCm0 / AMD Radeon Graphics`, `totalBytes 85899345920` (80 GiB — exact
  match to the runtime's 81920 MiB report), `freeBytes 21249503232` (~19.8 GiB live GTT
  free with the 53 GB chat model resident) — the 5 GiB admission gate now sees measured
  reality. Discrete-VRAM hosts keep the old domain (closest-match selects VRAM there);
  Windows probe path untouched.
- Regression: 2 new tests (pure domain match incl. unknown-stays-unknown; devices
  wiring with simulated APU counters); sprite suites 9/9 on the touched files.
- Honesty contract preserved: capacity.cjs/handoff.cjs semantics unchanged — a missing
  report or unreadable counters still yield `null` ("unknown"), never "fits".
- CI run `51186947479` (`492b8f8`): success linux + windows.

## Finding resolved

The stage-2.2 finding (carve-out vs unified pool mis-measurement) is **fixed and
live-verified** above; the receipts stand as its evidence.

## Receipts (stage 2.3 — live production-path generation)

- Driver: `scripts/qualify-sprite-live.cjs` — headless Electron (real `nativeImage`),
  disposable qualification root (`INFERINT_SPRITE_LIVE_DIR`, seeded with hard links
  from the verified production install; production state never written). The host
  stub records this box's truth: no app-managed inference runners exist (loom-serve
  :8084 is a system service, untouched), so a shortfall must refuse honestly.
- Live run (receipt `resources/parity/linux-klein-live-2026-12-22/live-receipt.json`):
  - Setup: assets installed (5,460,438,518 B; 41 runtime pins); `ROCm0` available,
    `totalBytes 85899345920` (80 GiB GTT), `freeBytes 24504840192` (~22.8 GiB free
    **with the 53 GB chat model resident** — residency honestly counts against GTT).
  - Handoff preview: RAM 8 GiB / VRAM 5 GiB requirement cleared by measurement →
    `needsRelease:false`, `targets:[]` (no eviction needed on this box).
  - Success path: **12/12 frames, 86,604 ms** through the real product code
    (verify → normalize → quiesce → fits → forked supervisor → sd-cli ROCm0 →
    pack → import). Handoff `completed`, `released:[]`, worker `cleaned:true`,
    host calls `quiesce → finished` exactly once. Artifact: `sheet.png` 1024×768,
    valid `inferint.sprite-sheet/1` manifest, library 1 → 2, vision-inspected
    (consistent character, no blank/corrupt frames, full expression coverage).
  - Cancellation probe (30 s): rejected (`Avatar generation cancelled`), worker
    `cancelled` + `cleaned:true` (supervisor confirmed native exit before marker),
    handoff `restored` with error recorded, generation receipt `cancelled`, library
    unchanged — cancellation checked before dispatch and after return; no partial
    artifact imported.
- Native log confirms the **installed production runtime** ran the job:
  `load_backend: loaded ROCm backend from …/runtime-gpu/libggml-hip.so`,
  `ggml_cuda_init: found 1 ROCm devices (Total VRAM: 81920 MiB)` (exact match to the
  stage-2.2 measured domain), gfx1151, flash-attn/conv-direct auto-on, weights
  2346.40/2375.91/160.43 MiB, euler/4-step/seed-271828 sampling 4.0–6.1 s per frame.
- Driver bugs found and fixed during qualification (receipts kept honest): Electron
  `require.main !== module` (entry guard never fired) and Electron argv pollution
  (`argv[2]` = `--disable-gpu` became a bogus qual root); root now comes from
  `INFERINT_SPRITE_LIVE_DIR`.
- Platform gate re-run on the touched tree: see CI receipt below.

## CI receipt (stage 2.3 tree)

- Run `51211106155` on `2479b50`: **success** (linux + windows jobs).
- Note: the local watcher loop timed out on a pattern-order bug (it matched
  `<sha> … completed` while `gh run list` emits `<id> <status> <conclusion> <sha>`);
  the run itself completed green and was confirmed directly.

## Stage 2.4 receipt — chat-exposed image generation (live, 2026-12-23)

The chat delivery half is implemented and live-verified through real product
code. Design note: `docs/plans/2026-12-23-stage24-chat-image-design.md`
(sprite service stays the authority; no new provider abstractions).

What shipped:

- `src/sprite/desktop.cjs`: `generateFromChat(style)` — the chat entry on the
  real desktop composition (saved reference + available backend, honest
  actionable refusals, no silent substitution).
- `src/sprite/chat-tool.cjs`: `cap_image_generate` tool — validation, abort →
  `service.cancel()` wiring, artifact registry record (kind `output`,
  chat-associated), bounded result descriptor.
- `src/main.cjs`: tool wiring (`nativeTool` chain, `tools()` assembly,
  late-bound instantiation) + `artifact-bytes` handler (registry-confined
  bounded byte read for inline presentation).
- `src/chat/executor.cjs`: `toolName` persisted for `cap_image_generate`
  tool results (same mechanism as `cap_web_*`).
- Renderer: `src/renderer/sprite-result.js` inline image card (UMD,
  textContent-only, data-URL from registry bytes), wired into `buildMessage`.
- Tests: `test/sprite-chat-tool.test.cjs` (7), `test/sprite-result.test.cjs`
  (5) — validation, honest refusals, registry indexing, cancellation wiring,
  DOM rendering. Platform gate after: 2029 tests, 2011 pass, 0 fail, 18 skip.

Live acceptance (`scripts/qualify-chat-image.cjs`, real `registerSpriteDesktop`
composition, disposable seeded root — production state never written):

- Oversize style refused with `Style must be 1-500 characters`, zero work.
- Generation: 98.2 s, avatar `90fbae7a`, sheet 1024×768 (743,905 bytes),
  handoff `completed` (released `[]`, quiesce → finished), artifact registry
  entry resolves to the real sheet; served bytes decode for inline display.
- Cancellation at 30 s: tool rejected, worker `cleaned: true`, handoff
  `restored`, generation receipt `cancelled`, library unchanged.
- Evidence: `resources/parity/linux-chat-image-live-2026-12-23/`
  (REPORT.md, receipt, sheet sha256 `9e019384…adabd`, cancelled worker state).
- Vision inspection: coherent 12-frame character sheet, no artifacts.
- CI run `51219216146` on `9bf55b7`: **success**.

## Stage 2.5 receipt — handoff durability (live, 2026-12-23)

The live forced model swap is recorded **unverified** — deliberately. The evidence scan
(`scripts/qualify-handoff-25-scan.cjs` → `resources/parity/linux-handoff-25-2026-12-23/forced-swap-scan.json`)
shows the box cannot produce the scenario honestly within frozen scope: no larger pinned image
recipe exists (Klein Q4 is the only installed recipe; integrating another model would be a
contract-forbidden scope expansion); no eligible app-managed runner exists (`profiles: []`,
`runnerControls: {}`; loom-serve is a system service, never touched); and forcing eviction
artificially would risk starving the lifeline 53 GB chat model. Admission currently clears
without eviction (MemAvailable 28 GiB ≥ 8 GiB; GTT free ~21 GiB ≥ 5 GiB). Per the plan's
fallback, the swap is unverified and the durability contract was verified live instead.

Verified live (real `registerSpriteDesktop` composition, disposable seeded root, production
untouched):

- **Phase A** (pre-admission integrity failure): removing a pinned file's qual directory entry
  (hard link; production intact) → honest refusal `Set up the optional local generator first`
  before admission; generation receipt `failed`; no handoff state; no artifact; pin relinked
  and verified. (Honesty note: the phase log's handoff receipt was stale from stage 2.4 —
  phase A proves pre-admission refusal, not handoff restore.)
- **Phase B** (crash, uncertain exit): SIGKILL of the worker supervisor mid-generation → the
  product's own spawner + handoff paused restoration (`recovery-required`, "Restore is paused
  until recovery verifies it has exited"); a fresh instance honored the durable pending receipt
  (generation blocked: "Recover the previous avatar resource handoff"); the orphaned native
  process exited on its own before the alive-probe (recorded as-is; the refuse-while-alive
  gate is unit-covered); recovery then confirmed cleanup with real evidence ("No supervisor PID
  or native process with this unique job directory"), restored, unblocked; library unchanged.
- **Phase C** (failure, cleanup confirmed): caught the live per-frame sd-cli (tight-loop scan +
  SIGTERM; an earlier attempt raced and the driver's own assertions caught it) → worker
  `failed`+`cleaned:true` → admitted handoff run restored and recorded the failure ("Local
  generation exited with SIGTERM; inspect its log"); generation receipt `failed`; no partial
  artifact.
- Evidence: `resources/parity/linux-handoff-25-2026-12-23/` (REPORT.md with the durability
  matrix, scan + phase receipts, interrupted/failed worker states, memory samples).

Remaining for a true live forced swap (future, out of current scope): a larger pinned image
model whose requirement exceeds ROCm0 free memory with a representative chat model resident,
plus an authorized Inferint-managed chat runner to release — then verify durable release
intent, actual unload, remeasured memory, generation, restoration and follow-up continuity.

## Next

UA-I01 stage 2 is complete as far as this box honestly allows. Candidate directions: stage 2.5
forced swap once an eligible larger recipe + managed runner exist; or move to the next ledger
ticket.

### Stage 2.5 — Live forced model handoff (UA-I01, planned after 2.4)

Stage 2.3 had enough free memory to keep the chat model resident. The six
handoff tests cover simulated releases and recovery. A live swap remains unverified.

On the Evo X2, integrate and verify a larger image model through SpriteService.
Choose one whose measured memory requirement exceeds available ROCm0 memory
with the representative 53 GB chat model resident and fits after release.
Use an authorized, Inferint-managed chat runner. Leave the external loom-serve
service untouched. If no eligible runner can free enough memory, verify safe
refusal and record the swap as unverified.

1. Establish a distinctive fact in a normal chat and request generation there.
   Capture the model identities, memory readings and a real needsRelease=true decision.
2. Verify durable release intent, actual chat runner unload and sufficient
   remeasured memory before the larger generator starts.
3. Confirm one persisted image appears inline. Verify worker exit and GPU
   memory release before reloading the original chat model. Ask a follow-up
   that requires the earlier fact and check that no tool actions replayed.
4. Repeat with cancellation during generation and a controlled generation
   failure. Verify cleanup, restoration and chat continuity in both cases,
   with no partial artifact. If worker exit is uncertain, verify restoration
   pauses until recovery confirms cleanup.

Save handoff receipts, worker logs, memory readings at each transition,
timings, artifact IDs and follow-up results for each run. Count the live swap
as passed only with evidence of actual eviction, generation and restoration.

## Desktop chat acceptance follow-up (2026-12-23 UTC, base 445201d)

The earlier desktop composition test called the tool directly. It missed the chat
catalog, the renderer's message filter, the preload allowlist, and the real host's
background pause and idle checks. The first full Electron run refused generation
with `disabled_by_user` because the memory pause required an enabled profile.
The host now pauses the configured embedding profile when applicable and excludes
only the chat waiting for its tool from the idle check. Capture and release still
refuse an active conversation. Other chats and checkpoint conflicts remain blockers.

Run `INFERINT_TEST_IMAGE_ROOT=/path/to/qualification-root node test/first-answer-app.cjs`
with the existing Linux desktop test environment and a trusted local Klein
qualification root. The opt-in test copies the pinned generator, backend selection
and reference into a disposable profile. It requires several GB of temporary
space and a compatible GPU. The loopback fixture scripts the tool request, so
this checks delivery independently of a language model's tool selection.

The Linux Wayland run passed streaming, stop, resend, and a fourth turn requesting
an ink sprite sheet. Real Klein generation on ROCm0 required no runner release.
Electron decoded the 1024×768 inline PNG for artifact
`f189937a-0443-4337-b683-beced1c407f8` both before and after relaunch. The parent
removed the disposable profile. Forced model swaps, installed builds and Windows
remain unverified by this test.

## Memory-aware chat handoff (2026-12-23 UTC)

The requesting chat can now release its own authorized model at a verified,
durable tool checkpoint. Other active conversations still block release.
The host checks the checkpoint again before unloading and rebuilds the turn
from history after model verification. A request-only tuning grant cannot
authorize lifecycle operations. Desktop chat and Servers flag missing access.
The waiting chat is considered after other idle models. Unknown measurements
and impossible budgets fail before release. For each released model the
receipt records free memory on both sides of release. Before a cold reload
the host checks the observed difference against fresh available memory.
This is an estimate, since system memory can change for unrelated reasons.

- Electron on Linux Wayland with INFERINT_TEST_HANDOFF=1 and
  INFERINT_TEST_IMAGE_ROOT set ran the first-answer desktop fixture. The
  initial warning appeared. The real runtime checkpoint recorded revision 4
  and the pending tool call. Synthetic RAM pressure triggered one simulated
  native unload and reload. Klein ran on ROCm0. The same inline artifact
  (2e0f2f10-fa02-4dab-9684-2d2a3ca1fc68) decoded before and after relaunch.
- A separate test ran a real disposable llama.cpp CPU server with the local
  Qwen3VL 2B Q4 GGUF. The host verified OS ownership, stopped the process,
  restarted it with a new PID, and the model recalled the word orange from
  the resubmitted history. Run with node test/qualify-chat-runner-reload.cjs
  followed by absolute paths to the executable and model. This test supplies
  its own checkpoint and launch callbacks.
- The ComfyUI adapter and desktop import path used a local protocol fixture.
  The 96 GiB RAM and 80 GiB VRAM budget test used synthetic hardware.
  These tests do not establish a combined large-model swap under real
  system memory exhaustion, or installed Windows qualification.
- Linux gate passed 2023 with 18 platform skips and zero failures. The
  subsequent focused suite passed 68 including the CPU-only exclusion.
