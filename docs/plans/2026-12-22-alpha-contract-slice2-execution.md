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

Statuses follow contract §3. The install/verify/device-probe path is **live-verified**
against the real pinned archive on real ROCm hardware (receipts below). The chat-to-image
capability as a whole is **implementing** — stage 2 continues the slice.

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

## Finding for stage 2.2 (honest hardware measurement, §5)

`linuxVram()` reads only `mem_info_vram_total` — on this unified-memory APU (Strix Halo,
gfx1151) that is a 2 GiB carve-out while GTT/unified total is 80 GiB. The in-app VRAM
admission gate (5 GiB) therefore marks `ROCm0` unavailable on unified-memory hosts even
though the GPU can draw from unified memory; the M3 headless acceptance bypassed the
gate. §5 requires distinguishing discrete VRAM, unified memory and host RAM — stage 2.2
addresses the measurement with hardware evidence before wiring generation options.

## Next

Stage 2.2: continue the chat-to-image vertical slice — capacity/hardware measurement on
unified memory, then the in-app options → prepare → generate → artifact → chat path
against the now-installed production assets.