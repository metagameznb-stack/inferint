# Owned-server Optimize qualification

Implemented in source; the installer was not rebuilt. See the
[workflow and scope](../../plans/2026-11-24-owned-optimizer.md).

## Live results

RTX 5070 Ti, Ryzen 5800X, 128 GiB RAM; llama.cpp b11960-8642541b2,
Qwen3.5 4B Q4_K_M, full GPU placement, 4K context, one slot, F16 KV,
batch 512 / microbatch 256 and eight prompt threads. Tests used a private
supervised server on port 19083 and isolated app data. The server was stopped
after each run; external services were not adopted or changed.

The Chat run completed 42 measured requests, plus warm-ups and context/quality
checks. These are representative synthetic prompts with a fixed system
instruction, cold prefill, deterministic sampling and 256-token output budgets.

| Generation threads | Candidate decode | Neighboring controls | Outcome |
| --- | ---: | ---: | --- |
| 6 | 182.1 tokens/s | 182.7 / 183.6 tokens/s | No proven gain |
| 4 | 181.9 tokens/s | 183.5 / 183.7 tokens/s | No proven gain |

Neither change was offered for Apply. The original eight-thread launch profile
was restored and independently read back. The coordinator released its durable
claim. Raw metadata: [Chat result](chat-result.json).

The Coding cancellation run passed arithmetic, exact identifier, strict JSON and
simple function checks, together with the calibration context probes. It was
cancelled after the first measured request on the six-thread candidate (13 total
measurements including calibration and control). The starting arguments and eight
threads were restored, no suggestion was staged and the claim was released.

Its 61 resource observations showed minimum free RAM of 86,466,879,488 bytes
(80.5 GiB), minimum free VRAM of 11,300,503,552 bytes (10.5 GiB) and maximum GPU
temperature of 62°C. No OOM/CUDA-allocation failures matched either successful
qualification log. [Cancellation metadata](coding-cancellation.json),
[estimated allocation envelope](calibration-summary.json).

## Integration checks

- 132 targeted optimization/control/staging/composer-resource tests passed.
- The final lifecycle/renderer subset passed 36 checks, including the additional
  test that disables both a saved profile and its supervised trial on recovery.
- Full sandbox regression: 840 of 852 passed. The 12 failures involved restricted
  Windows process visibility, file/link isolation, AppContainer or TLS facilities;
  all passed in the 69-check unrestricted rerun of their test files.
- Five Windows settings-runtime checks passed again after adding mutation fences.
- The isolated actual Electron main/preload/renderer test passed with no render
  errors, preserving baseline, staging, resource and scheduled-review behavior.
  [Desktop result](desktop-check.json).

Fixtures exercise repeated winning A–B–A trials, all staging gates, separate Apply,
post-apply reproduction, rollback on lost gains, cancellation, failed restoration,
cross-coordinator fencing, interrupted-run recovery, workload/calibration
invalidation and the review/run/cancel/apply UI. A fixture gain is not a measured
hardware improvement. No live winner was produced by this narrow thread search.

## Findings and limits

Initial native quality probes without a system instruction produced incorrect
arithmetic, and the workflow correctly refused to continue and restored the
baseline. Native completion and chat agreed. Adding a fixed neutral system
instruction to the versioned workload made the model pass the unchanged exact
checks; the instruction is also used for benchmark and context requests.

Native logs exposed a default of 32 context checkpoints. The provider now requires
an explicit zero checkpoint budget and finite prompt-cache budget. Missing native
allocation terms, unaccounted recurrent state, stale telemetry or changed runtime
dependencies cannot turn peak observations into complete bounds.

Calibration remains a conservative estimate for this pinned, fixed-shape envelope.
The evidence does not qualify other models, operating systems, engines, multi-GPU,
MoE, arbitrary context/precision/offload settings or general coding correctness.
It does not demonstrate live winning Apply or crash injection; those paths have
fixture coverage and remain candidates for broader qualification.

Private raw logs and checkpoints are under `.cache/owned-optimizer/`:

- `2026-11-24T12-09-23-513Z`: completed Chat trial.
- `2026-11-24T12-35-08-766Z`: Coding cancellation with per-mutation fences.
- Earlier dated directories: failed quality probes and diagnostic comparisons.

Regression output is in `.cache/optimization-final-targeted.log`,
`.cache/optimization-final-lifecycle.log`, `.cache/optimization-app-regression.log`
and `.cache/optimization-permission-regression.log`. No automatic log cleanup was
performed.
