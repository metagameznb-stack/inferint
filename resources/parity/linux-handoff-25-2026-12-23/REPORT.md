# Linux live acceptance — handoff durability (stage 2.5)

Date: 2026-12-23 (UTC) · Host: Ryzen AI MAX+ 395, gfx1151 (ROCm 10.1.0), 96 GB unified RAM
Drivers: `scripts/qualify-handoff-25-scan.cjs` (read-only scan),
`scripts/qualify-handoff-live.cjs` (phases A/B), `scripts/qualify-handoff-failure.cjs` (phase C)
— all under headless Electron with the real `registerSpriteDesktop` composition.
Qualification root: `~/.hermes/cache/scratch/sprite-live-qual` (disposable, hard-linked seed).
Production state was never written (phase A unlinks only the qual directory entry of a hard
link; production keeps its own; the file was relinked and verified afterwards).

## Headline: the forced swap is recorded UNVERIFIED — deliberately

A live forced model handoff requires evicting an authorized app-managed chat runner to make
room for a larger image model. `forced-swap-scan.json` shows this box cannot produce that
scenario honestly within the frozen contract scope:

1. **No larger image model exists.** The pinned Klein Q4 recipe is the only installed image
   generator recipe. Other large model files on the box are chat/vision LLMs or diffusers-format
   media-pipeline models; the HF FLUX.1-schnell cache is an empty placeholder. Integrating any
   of them would need a new pinned archive + generator support — a scope expansion the contract
   (§2) forbids.
2. **No eligible runner to release.** Production store: `profiles: []`, `runnerControls: {}`.
   loom-serve (:8084) is a system service outside app authority and is never touched; the host
   `targets()` only accepts app-managed launch profiles or authorized runner-control bindings.
3. **Forcing eviction artificially is unsafe.** Driving GTT free below the 5 GiB budget would
   require loading ~16 GiB of additional GPU workloads, risking starvation of the lifeline 53 GB
   chat model. Refused.
4. **Admission currently clears without eviction** (representative state): MemAvailable 28 GiB
   ≥ 8 GiB RAM budget; GTT free ~21 GiB ≥ 5 GiB VRAM budget, with the 53 GB chat model resident.

Per the stage 2.5 plan's fallback ("if no eligible runner can free enough memory, verify safe
refusal and record the swap as unverified"), the swap is recorded unverified. What follows is
what WAS verified live: the durable handoff contract's failure and crash paths, through real
product code.

## Phase A — pre-admission failure (asset integrity)

Removed the qual-side directory entry of the hard-linked VAE pin (production intact, verified).
Generation through the real service rejected with `Set up the optional local generator first`
(the product's honest install-integrity refusal) in ~6 ms — **before** handoff admission, since
`prepare` runs outside `handoff.run`. Generation receipt `failed`; avatar library unchanged; no
handoff state written. The VAE pin was relinked from production and size-verified.

Honesty note: the phase A log line shows a handoff receipt (`restored` / "Avatar generation
cancelled") that is **stale — left by the stage 2.4 cancellation probe**, not written by phase
A. Phase A proves the pre-admission refusal contract; it does not exercise handoff restore.

## Phase B — crash mid-generation, uncertain exit, durable recovery

Started a real generation (real child process), confirmed the worker supervisor was running,
then SIGKILLed the supervisor itself (it cannot run cleanup handlers), leaving the native sd-cli
orphaned and the worker-state marker unconfirmed.

- The product's own spawner + handoff paused restoration: receipt stage `recovery-required`,
  child log: *"Generator exit is unconfirmed; model restoration requires recovery review.
  Model restoration needs attention: Generation-process cleanup is unconfirmed. Restore is
  paused until recovery verifies it has exited."*
- A **fresh desktop instance** (new process state, same root) honored the durable receipt:
  `needsRecovery: true`; generation rejected with *"Recover the previous avatar resource
  handoff before generating again"*.
- The orphaned native process exited on its own within seconds (pipe closure after supervisor
  loss) — before the alive-probe ran — so the "recover refuses while a native process is alive"
  branch was NOT exercised live (`nativeStillAlive: []`, recorded as-is). That gate is covered
  by the handoff unit tests (`cleanupConfirmed` PID + job-directory matching).
- Recovery then confirmed cleanup with real evidence
  (`worker-state-interrupted.json`: *"No supervisor PID or native process with this unique job
  directory"*), restored, and unblocked: stage `restored`, error null, `pending() === false`.
- Avatar library unchanged — no partial artifact.

## Phase C — controlled failure inside the admitted run, cleanup confirmed

Completed the matrix: a failure whose cleanup IS confirmable, exercising `handoff.run`'s normal
failure path (not the recovery path). Caught the live per-frame sd-cli process (frames rotate
every few seconds; scan + SIGTERM in one tight loop) and terminated it mid-generation:

- Worker supervisor observed the native exit, recorded `failed` + `cleaned: true`
  (`worker-state-failed.json`, error "Local generation exited with SIGTERM; inspect its log").
- The admitted handoff run failed, confirmed cleanup, performed restoration, and recorded the
  failure: receipt stage `restored`, error *"Local generation exited with SIGTERM; inspect its
  log"* (`phasec-failure-receipt.json`).
- Generation receipt `failed`; avatar library unchanged — no partial artifact.

(Note: an earlier phase C attempt raced — the scanned native pid exited before the delayed
SIGTERM, generation completed normally, and the driver's own assertions caught it and refused
to record success. The retry used the tight-loop catch above.)

## Durability matrix (all through real product code)

| Scenario | Cleanup | Restoration | Artifact | Receipt |
|---|---|---|---|---|
| Pre-admission integrity failure (A) | n/a (no work started) | n/a (none written) | none | generation `failed` |
| Cancellation mid-generation (stage 2.4) | worker `cleaned:true` | `restored` + error | none | `cancelled` |
| Crash, uncertain exit (B) | paused until confirmed; then evidence | `restored` via recover | none | `recovery-required` → `restored` |
| Failure, cleanup confirmed (C) | worker `cleaned:true` | `restored` + error | none | generation `failed` |
| Live forced eviction | — | — | — | **UNVERIFIED** (scan evidence above) |

Memory samples at each transition are in the receipts (MemAvailable + GTT total/free).