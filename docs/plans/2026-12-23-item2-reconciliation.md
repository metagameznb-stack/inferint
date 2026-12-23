# Item 2 — desired/observed reconciliation (step 2: process supervisor)

Date: 2026-12-23. Governing document: `docs/MASTER_DOCUMENT.md` v1.0, item 2 (full source lifecycle), step 2: "Process supervisor: start/stop/health-check/bounded-restart with persisted restart budgets." Step 5 (registry wiring) landed earlier the same day (`3294e1b`, live acceptance `493b216`); this slice adds the reconciliation authority the supervisor needs to notice drift.

## User outcome

Inferint notices when reality drifts from what it owns. After an app crash or restart, a runner the user wanted running but which is not running (or a tampered executable, or an exhausted restart budget) is no longer silently missed: the boot pass compares persisted intent against the owned-service registry and what is actually tracked, and journals the drift with a bounded action plan.

## Concrete failing use case

Before this slice, boot-time restoration only considered the *approved endpoint* profile under advanced mode (main.cjs boot loop); in-session crashes were handled by the exit handler. Nothing compared desired state (`profile.desiredRunning`, persisted) against observed state (tracked processes + registry facts) for the whole owned set: a second desired-running profile, a tampered executable, or an exhausted budget produced no signal at all.

## Implementation

1. **New** `src/lifecycle/reconcile.cjs` (pure, no Electron): `reconcile({profiles, runnerServices, observed, now})` → `{at, services[]}`. Per profile: not-adopted → `legacy`; discovered (unowned) → visibility only; stale grant or tampered executable → `review` (never recovery); desired+missing → `recover` plan when the persisted budget holds, else `hold` (budget-exhausted) or `hold` (recovery disabled); desired+running → `in-sync` or `unhealthy` (injected health probe); running without desired state → `stop` plan (owned + valid grant only); cleanly stopped → `none`. The report never carries profile secrets (ids, verdicts, actions, reasons only).
2. **Wired** `src/main.cjs` (boot pass, end of `main()`): runs after the existing boot restoration branches; observed = the `running` map; drift (anything not in-sync/stopped/not-adopted) is audited `runner.reconciliation` for the journal. Failures audit `runner.reconciliation.failed` and never block startup. **No behavior change**: reconciliation reports; acting stays with the existing gated paths (recovery gate, preflight admission, user-initiated control). Acting on drift beyond the approved endpoint is a boot-policy change reserved for the guided install/upgrade surface with owner ruling.

## Deliberate non-changes

- No new automatic starts/stops at boot (policy preserved).
- No health probing at boot (nothing is running pre-boot; health injection is available for the future supervisor loop).
- No snapshot/renderer changes; the journal is the surface for this slice.

## Verification

- Focused: `test/reconcile.test.cjs` 14/14 (drift matrix against the real registry: not-adopted, in-sync, recover plan, hold (disabled/exhausted/window re-open), tampered, stale-grant, unhealthy, unexpected, stopped, discovered, no-secrets, invalid inputs).
- Adjacent: `runner-services` + `service-registry` + `settings-runtime` + `lifecycle*` suites pass.
- Live: `scripts/qualify-runner-recovery-live.cjs --run` still `QUALIFY_RUNNER_RECOVERY_OK`, and the phase-2 boot journal shows the new pass firing on the real app: `runner.reconciliation {drifted: [{id: runner-recovery-qual, verdict: tampered, action: review}]}` — drift detected from the persisted record alone.
- Full pinned gate (node v24.14.0, pinned SDK 10.0.404, TMPDIR=/tmp): see receipt below.

## Receipts

- Focused: `test/reconcile.test.cjs` **14/14 pass**, 0 fail.
- Adjacent: `runner-services` + `service-registry` + `settings-runtime` + `lifecycle*` suites pass, 0 fail.
- Live: `scripts/qualify-runner-recovery-live.cjs --run` → `QUALIFY_RUNNER_RECOVERY_OK` (run root `.cache/qual-runner-recovery/2026-12-23T13-57-29-084Z`); phase-2 boot journal shows the new pass firing on the real app: `runner.reconciliation {drifted: [{id: runner-recovery-qual, verdict: tampered, action: review}]}`.
- Full pinned gate (node v24.14.0, pinned SDK 10.0.404, TMPDIR=/tmp): **2054 pass / 0 fail / 18 skip, exit 0** — exactly +14/+14 over the 2040-pass baseline at `493b216`; no other delta.
- Commit: `cfae2b7`. CI run `51350995575`: success linux + windows.