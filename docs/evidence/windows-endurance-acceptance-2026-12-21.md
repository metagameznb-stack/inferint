# Windows stage-2 live-inference endurance acceptance (W3)

**Date:** 2026-12-21
**Machine:** W3 (`thecomputer`, Tailscale `100.102.17.65`), Windows Home build 26300 (UBR 10251), RTX 5070 Ti 16GB — physical hardware (assurance tier W3).
**Purpose:** functional endurance acceptance for live-inference coding qualification (the T05 endurance item), using Qwen3-8B as a test fixture (not an architectural dependency).
**Source revision:** `4ab411f` (pinned and unchanged for the whole run).
**Isolation:** qualification-only `isolation=none` override (`INFERINT_QUALIFICATION_ISOLATION=none`). Production `src/execution/policy.cjs` and the default AppContainer mode are untouched. AppContainer **security** qualification is environmentally blocked on this machine — see `windows-appcontainer-blocker-2026-12-21.md`. This receipt is **functional** qualification only and is reported separately from security qualification; the blocked security portion is not claimed here.

## Run configuration
- **Server:** llama.cpp Vulkan b13368, `Qwen3-8B-Q4_K_M` (8.19B params, n_ctx 16384, `--jinja`), bound `127.0.0.1:18089`; scheduled task `llama-server-win`, running as restricted standard user `inferint-qa` (non-elevated).
- **Harness:** `test/qualify-endurance.cjs`, tiers 15m → 1h → 4h, fail-fast; a tier passes only on child exit 0 AND `report.passed===true` AND `elapsedMs >= minutes*60000`. Executed via scheduled task `inferint-qa-endurance`, running as `inferint-qa`.
- **Workspaces:** disposable, non-sensitive, fresh per tier under `E:\hermes\qual-win\endurance-noac`.
- **Window:** 2026-12-21T12:55:48Z → 2026-12-21T18:10:55Z (5h15m).

## Results — all tiers PASSED

| Tier | Elapsed | Tasks | Verified (holdout) | toolErrors | cleanupFailures | unconfirmedWorkers | requiredInterventions | Peak client RSS |
|------|---------|-------|--------------------|-----------|-----------------|--------------------|-----------------------|-----------------|
| 15m  | 15 min  | 213   | 213                | 0         | 0               | 0                  | 0                     | 209.6 MB        |
| 1h   | 60 min  | 870   | 870                | 0         | 0               | 0                  | 0                     | 209.3 MB        |
| 4h   | 240 min | 3484  | 3484               | 0         | 0               | 0                  | 0                     | 209.4 MB        |

**Totals:** 4567 tasks → 4567 independently verified (holdout), **100% completion**. Zero tool errors, zero worker-lifecycle failures (unconfirmed/cleanup), zero required interventions/recoveries, zero cleanup failures across the entire run. Peak client RSS held ~209 MB across all three tiers (no growth / no leak); checkpoint store grew 112,568 → 458,925 → 1,837,810 bytes as expected.

**Effective isolation mode (recorded per tier):** `isolationMode=none`, `networkMode=inherit-user`, `isolationOverride=true`.

## Raw artifacts (QA host W3; raw json/log kept off-repo per policy)
- `E:\hermes\qual-win\endurance-noac\tiers.json` — top-level `passed=true`, started/ended, `isolationOverride`.
- `E:\hermes\qual-win\endurance-noac\{15m,1h,4h}\report.json` — per-tier metrics + isolation/network mode.
- `E:\hermes\qual-win\endurance-noac\{15m,1h,4h}.log` — per-tier event logs.
- `E:\hermes\qual-win\endurance-noac.log` — wrapper console.

## Reproduce
Per the `inferint-qa` skill endurance recipe: `INFERINT_ENDURANCE_DIR=<fresh> INFERINT_QUALIFICATION_BASE=http://127.0.0.1:18089 INFERINT_QUALIFICATION_ISOLATION=none node test/qualify-endurance.cjs`, run as a restricted standard user via a batch scheduled task on W3.

## Acceptance level
**Integrated** (real inference server) on W3 physical hardware. Functional endurance qualification only. AppContainer security qualification remains environmentally blocked on this machine and is reported separately — not claimed, not marked passed.