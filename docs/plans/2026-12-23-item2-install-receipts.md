# Item 2 — install receipts (runtime install journaled)

Date: 2026-12-23. Governing document: `docs/MASTER_DOCUMENT.md` v1.0, item 2 (full source lifecycle), architecture decision "All installs reversible; all state changes journaled." Follows the provider-receipts slice (`b09c6fe`).

## User outcome

When Inferint installs (or reuses) a verified local inference runtime, that operation lands in the same durable, digest-verified receipt history as every other lifecycle decision — so "what runtimes are on this machine, installed when, from which reviewed bytes?" is answerable with evidence.

## Concrete failing use case

The guided runtime installer (`src/deployment/setup-runtime.cjs`, wired via the `setup-install-runtime` IPC) verifies the download (SHA-256 + size + tree hash) and installs atomically, but the operation left no durable record in the provider-receipt history. The receipts module (`b09c6fe`) covered runner lifecycle operations (adopt/recovery/restart) but not installs.

## Implementation

1. **`src/lifecycle/runner-services.cjs`**: `recordInstall(plan, result)` — records an `install-runtime` receipt (serviceId `runtime:llama.cpp`, provider `llama.cpp`, `executableHash` = the reviewed download SHA-256, outcome `installed`/`reused`, reason carries version + location). Best-effort: a receipts failure never blocks or alters the install. Cancellation is not a state change and is not recorded.
2. **`src/main.cjs`** `setup-install-runtime` handler: after a successful install/reuse, records the receipt via `runnerServices.recordInstall(plan(store.root), result)`. Never alters the returned result.
3. **`test/provider-receipts.test.cjs`**: +4 tests — verified install receipted bound to the reviewed digest; reused install receipted as reused; cancelled install not receipted; receipts failure never blocks an install receipt.

## Deliberate non-changes

- No change to the installer's verify/atomic-rename logic (already tested); receipts are additive history.
- Model downloads (`setup-model.cjs`) not receipted in this slice — runtime installs are the provider-lifecycle unit; model-store journaling rides with item 2 step 3 if needed.
- No main.cjs behavior change: the receipt is recorded after the result is computed and never gates it.

## Verification

- Focused: `test/provider-receipts.test.cjs` 13/13; `test/runner-services.test.cjs` 8/8.
- Full pinned gate (node v24.14.0, pinned SDK 10.0.404, TMPDIR=/tmp): see receipt below.

## Receipts

- Focused: `test/provider-receipts.test.cjs` **13/13 pass**; `test/runner-services.test.cjs` 8/8 pass.
- Full pinned gate (node v24.14.0, pinned SDK 10.0.404, TMPDIR=/tmp): **2067 pass / 0 fail / 18 skip, exit 0** — exactly +4/+4 over the 2063-pass baseline at `62b4d8e`; no other delta.