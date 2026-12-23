# Item 2 — provider lifecycle receipts (durable verifiable operation history)

Date: 2026-12-23. Governing document: `docs/MASTER_DOCUMENT.md` v1.0, item 2 (full source lifecycle). Follows the registry wiring (`3294e1b`), live crash-recovery acceptance (`493b216`) and desired/observed reconciliation (`cfae2b7`).

## User outcome

Every lifecycle decision Inferint makes about an owned provider — adoption at spawn, recovery allowed, recovery refused (tampered bytes / exhausted budget), recorded restart — lands in a durable, digest-verified receipt history bound to the exact reviewed executable bytes. The guided install/upgrade surface and owners can then answer "what happened to this service, provably?" with evidence instead of flat log lines.

## Concrete failing use case

Before this slice the owned-service lifecycle had no verifiable history: `services.json` holds only current state (no operation history), main.cjs audit lines are flat and unbound (not tied to the bytes an operation acted on), and the deployment subsystem's transaction journal covers package installs only — not runner lifecycle. A tampered receipt/history would be indistinguishable from a real one.

## Implementation

1. **New** `src/lifecycle/receipts.cjs`: `ReceiptStore` — bounded (500 entries), atomic, beside the service registry (`lifecycle/receipts.json`). Every entry: schema, uuid, timestamp, operation, serviceId, provider, executableHash + descriptorHash (both validated 64-hex, else null), outcome, bounded reason, and a sha256 `digest` over the entry. Load verifies every digest; entries that fail are counted (`corrupt`) and never trusted. Receipts never carry arguments, environment or secrets.
2. **Wired** `src/lifecycle/runner-services.cjs`: best-effort receipts at every decision point — `adopt` (owned), `recovery` allowed/refused (executable-changed, restart-budget-exhausted), `restart` recorded. A receipts failure degrades to `receipts = null` and never blocks a lifecycle operation (same posture as the registry itself).
3. **New** `test/provider-receipts.test.cjs` — 9 tests: round-trip verification, tamper detection (entry counted, never trusted), bound persistence across restarts, adoption bound to the exact reviewed bytes, refusal/restart receipts, no secrets/args in receipts, receipts-failure degradation, invalid identity refusal.

## Deliberate non-changes

- Reconciliation drift stays a journal audit event (`runner.reconciliation`), not a receipt: drift is observation, receipts are operations.
- No main.cjs changes: the adapter sits at the existing wiring points.
- Deployment package-install receipts (transaction journal, `receipt-<id>.json`) untouched — different subsystem, own receipts.

## Verification

- Focused: `test/provider-receipts.test.cjs` 9/9; adjacent `runner-services` + `reconcile` + `service-registry` suites pass (41 tests total, 0 fail).
- Live: `scripts/qualify-runner-recovery-live.cjs --run` regression (receipts are additive to the real app path).
- Full pinned gate (node v24.14.0, pinned SDK 10.0.404, TMPDIR=/tmp): see receipt below.

## Receipts

- Focused: `test/provider-receipts.test.cjs` **9/9 pass**; adjacent `runner-services` + `reconcile` + `service-registry` suites: 41 tests total, 0 fail.
- Live: `scripts/qualify-runner-recovery-live.cjs --run` → `QUALIFY_RUNNER_RECOVERY_OK` (run root `.cache/qual-runner-recovery/2026-12-23T14-23-29-114Z`); the real app wrote `lifecycle/receipts.json` beside `services.json` with adopt/recovery-allowed/recovery-refused(executable-changed) entries — receipts fire on the production path.
- Full pinned gate (node v24.14.0, pinned SDK 10.0.404, TMPDIR=/tmp): **2063 pass / 0 fail / 18 skip, exit 0** — exactly +9/+9 over the 2054-pass baseline at `6fd26ac`; no other delta.
- Commits: `b09c6fe` (slice), `62b4d8e` (cross-platform test fix — the Windows CI failure was the symlink injection pointing at a path that does not exist on Windows; replaced with a directory, same degradation path on both platforms). CI run `51359770729` (`62b4d8e`): success linux + windows.