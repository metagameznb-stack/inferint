# Item 2 — owned-service registry wired into the production runner lifecycle

Date: 2026-12-23. Governing document: `docs/MASTER_DOCUMENT.md` v1.0, item 2 (full source lifecycle), step 5: "Wire the existing service-registry seam into production (it currently has zero consumers) so lifecycle operations go through one authority."

## User outcome

Inferint's automatic crash recovery for owned runners becomes budgeted and tamper-checked across app restarts: a runner whose executable changed since it was reviewed, or one that already burned its persisted restart budget in the current window, is not silently restarted. The owned-service registry (`src/lifecycle/registry.cjs`, built by S01 stage 1 with zero production consumers) gains its first named consumer.

## Concrete failing use case

Crash recovery in `src/main.cjs` `spawnRunner` is gated by an in-memory attempts counter (`entry.attempts < 2`, seeded from `profile._attempts`). Nothing durably records which executables Inferint owns: a crash-looping runner can draw a fresh restart budget on every app restart, and an executable swapped after review is never noticed by the recovery path. The registry already solves the durable half (restart policy + counters persist atomically in `services.json`; grants bind descriptor fingerprint + executable bytes) but had no production wiring.

## Existing seams examined

- `src/lifecycle/registry.cjs` (S01 stage 1): `ServiceRegistry` — owned registration vs visibility-only discovery, grant binding, `verify()` tamper check, windowed `restartAllowed`/`recordRestart`. Test-only consumer.
- `src/lifecycle/service.cjs` `approvedRunner()`: grant check for the boot-runner path only; does not cover ordinary runner recovery.
- `src/main.cjs` `spawnRunner`/`stopRunner` + the `child.on('exit')` recovery block: the production path; ownership facts already live in the `running` Map and the OS (managed-runner-process.cjs).
- `src/lifecycle/desktop.cjs`: Electron join; no registry usage.

Why a thin adapter rather than wiring `registry.cjs` directly into main.cjs: main.cjs is the Electron composition root (not headlessly unit-testable); profile→descriptor mapping and the recovery decision need a named, testable home. The adapter is immediately wired into the production path — no speculative API surface.

## Smallest change

1. **New** `src/lifecycle/runner-services.cjs` (additive):
   - `descriptorForProfile(profile)` — profile → validated registry descriptor. `serviceId` = `runner:<id>`, provider from `runnerKind` (fallback `inference`), args as bounded string array (shell strings never accepted), `credentialRef` always `null` (registry stores references, never secrets; profile environment/keys are never copied), http probe from `base` (process probe fallback), `launchMode: 'manual'`, restart budget `{max: 2, windowMs: 10min}` — mirrors the existing in-memory `attempts < 2` gate but persists across restarts.
   - `RunnerServiceRegistry.adopt(profile)` — owned registration at spawn; grant binds current descriptor + current executable bytes.
   - `RunnerServiceRegistry.recoveryVerdict(profile)` — the recovery gate: not adopted (or registry unavailable) → legacy behaviour preserved (`allowed: true, reason: 'not-adopted'`); adopted → requires owned, valid grant, executable still matching reviewed bytes (`verify()`), and budget remaining.
   - `recordRecovery(profile)` — persists the restart timestamp.
2. **Wired** `src/main.cjs` (3 points):
   - Composition root: construct `RunnerServiceRegistry` at `store.root/lifecycle` (services.json beside the lifecycle config; `atomic()` mkdirs). Registry failures never block startup — recovery falls back to the legacy gate (audited).
   - `spawnRunner`: best-effort `adopt(profile)` after spawn; failures audited, never block a user-initiated start.
   - Recovery path: `recoveryVerdict` gate before the restart attempt (refusals audited `runner.recovery.refused` with a reason); `recordRecovery` after a successful recovery spawn.
3. **New** `test/runner-services.test.cjs` — 8 tests: descriptor mapping (safe args, probes, never secrets, provider fallback), invalid profile refusal, adoption persistence across restart, allowed recovery while intact, legacy fallback when unadopted, tampered executable refusal, persisted budget exhaustion surviving restart + window re-opening, discovered service conferring no authority.

## Deliberate non-changes

- `stopRunner` untouched: user-initiated stop of a tracked owned process already rests on an OS-level ownership fact (the tracked child); registry stop/uninstall authority is reserved for the future guided-install/upgrade surface (item 2 steps 1, 6).
- User-initiated spawns are never blocked by registry failures (interactive behaviour preserved); only automatic recovery is gated.
- No new IPC, no renderer changes, no new store tables.

## Verification plan

- Focused: `node --test test/runner-services.test.cjs` 8/8.
- Adjacent: `test/service-registry.test.cjs`, lifecycle suites, `test/settings-runtime.test.cjs`.
- Full pinned gate (node v24.14.0, pinned SDK, TMPDIR=/tmp): baseline at `33a079f` = 2050/2032/0/18 exit 0; expected after slice 2058/2040/0/18 (+8/+8, no other delta).
- Push, CI watcher, receipt committed.

## Receipts

- Focused: `test/runner-services.test.cjs` 8/8 pass.
- Adjacent: `service-registry` + `settings-runtime` + `lifecycle*` suites 35/35 pass, 0 fail.
- Full pinned gate (node v24.14.0, pinned SDK 10.0.404, TMPDIR=/tmp): **2058/2040/0/18 exit 0** — exactly +8/+8 over the baseline 2050/2032/0/18 measured at `33a079f` on the clean tree; no other delta.
- Commit: `3294e1b` (slice) on top of `e860bde` (plan). CI run `51273697247`: success linux + windows (~12 min).

## Live crash-recovery acceptance (added 2026-12-23)

Harness: `test/runner-recovery-app.cjs` (Electron fixture, real composition root, disposable data root, real owned runner process) driven by `scripts/qualify-runner-recovery-live.cjs` (two phases, receipt to `.cache/qual-runner-recovery/<ts>/result.json`).

**Phase 1 — fresh instance:**
- User start through the production `runner` IPC → adoption recorded in `services.json`: `owned: true`, grant bound, executable hash bound, `credentialRef: null`, budget `{max: 2, windowMs: 600000}`.
- SIGKILL crash → `runner.recovery.scheduled` → registry gate consulted → **no refusal** (bytes intact, budget holds) → recovery proceeds into the pre-existing startup admission, which holds this synthetic fixture honestly: "Automatic runner recovery paused: resource feasibility is unknown. Review resources and start manually." That admission policy predates the registry wiring and is recorded as-is, not worked around.
- User restart after the hold: never blocked (interactive behaviour preserved).
- Tamper the bound executable (append bytes), crash → registry gate **refuses** before any restart: `runner.recovery.refused` reason `executable-changed`, audited; no process respawned.

**Phase 2 — fresh instance, same data root:**
- Registry record survives the app restart (`owned: true`, grant intact).
- User start re-adopts (rebinds the grant to the current bytes by design — user start is the review event), so the crash passes the reloaded gate (no refusal) and reaches the pre-existing admission, recorded as-is.

**Honest scope note:** a full crash→respawn cycle is not exercised on this box because the pre-existing resource-feasibility admission requires real model facts the synthetic fixture lacks; the budget-persistence semantics are unit-proven (`test/runner-services.test.cjs`, `test/service-registry.test.cjs`). A complete crash-to-restart acceptance rides with item 2's guided-install/upgrade surface, where runners carry real observed model facts.

Receipt: `QUALIFY_RUNNER_RECOVERY_OK`, run root `.cache/qual-runner-recovery/2026-12-23T13-35-41-607Z` (2026-12-23T13:36:01Z).