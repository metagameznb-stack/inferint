# Item 2 — drift action (reconciliation acts on its own)

Date: 2026-12-23. Governing document: `docs/MASTER_DOCUMENT.md` v1.0, item 2 (full source lifecycle). Follows the reconciliation (report-only) and install-receipt slices. Owner ruling (2026-12-23): "fix on its own" — reconciliation may act on drift unattended within the existing safety nets.

## User outcome

When Inferint boots and finds a runner it owns has drifted from persisted intent (a desired-running service is missing, or an owned service is running that should not be), it repairs the drift on its own — restarting the missing service and stopping the unwanted one — without waiting for manual intervention, while never bypassing the registry grant gate, restart budget, tamper refusal, or resource admission.

## Implementation

1. **`src/main.cjs` boot reconciliation path** (was report-only) now acts on the bounded action plans:
   - `recover` (owned, desired-running, missing, grant valid, not tampered, budget holds): runs the same gated recovery as a crash — `recoveryVerdict` (registry gate) → `preflightAutomaticRunner` (resource admission) → `spawnRunner` → `recordRecovery`. Audits `runner.reconciliation.recovered` / `.hold` / `.recover-failed`.
   - `stop` (owned, running, not desired): `stopRunner`. Audits `runner.reconciliation.stopped` / `.stop-failed`.
   - `review` / `hold` verdicts (tamper, budget-exhausted, unhealthy, stale-grant, recover=false) are never acted on — left for a human.
   - Discovered/foreign services are never touched.
2. Safety re-checks mirror the crash-recovery path exactly (quitting, restarting, profile still present, not already running).

## Deliberate non-changes

- The reconcile module (`src/lifecycle/reconcile.cjs`) stays pure (report + action plans); the acting lives in the main.cjs wiring.
- No new authority: recovery reuses the registry grant gate + restart budget + tamper refusal + preflight resource admission. Model adoption remains a user choice.
- The live crash→respawn proof with a real runner is a separate acceptance (#3); this slice is source-verified.

## Verification

- `node --check src/main.cjs` OK.
- `test/reconcile.test.cjs` 14/14 (module purity + action plans unchanged).
- Full pinned gate: **2067 pass / 0 fail / 18 skip, exit 0** — no regressions (the wiring reuses already-tested authorities; the reconcile module is already covered by its suite).
- Live drift-recovery proof rides with the real-runner acceptance (#3).

## Receipts

- Gate: 2067/0/18 exit 0.