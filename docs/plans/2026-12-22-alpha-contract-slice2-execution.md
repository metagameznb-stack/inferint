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

Statuses follow contract §3. The install/verify/device-probe path is **live-verified**
against the real pinned archive on real ROCm hardware (receipts below). The chat-to-image
capability as a whole is **implementing** — stage 2.3 continues the slice.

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

## Next

Stage 2.3: the chat-to-image vertical slice proper — in-app options → prepare →
generate → artifact → chat against the now-installed production assets, with the
handoff/eviction path exercised honestly on unified memory (chat model residency
counts against GTT free; cancellation and provider-failure paths tested).