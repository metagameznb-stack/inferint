# Hardware-aware configuration: P0

Implemented in source on 2026-11-17 against the owner's InferInt Hardware-Aware Automatic Optimization specification v1.0. This is the feasibility foundation. Quick Optimize, performance hill climbing and qualification of an optimal configuration remain P1 work. The Optimize control explains that limitation and is disabled.

The subsequent [durable activity evidence increment](OBSERVABILITY.md) records the observations behind resource inference and adds evidence-linked incremental suggestions. It supplies an enforced validated-staging boundary while the real P1 benchmark/quality workers remain pending. Raw allocation logs do not automatically complete the resource model.

## Use and behavior

Open the source application, select a connected model, enable its scoped runner controls, then open Dashboard. **Live hardware constraints** evaluates the complete proposed tuple alongside those controls. Editing context, slots, KV precision/placement, batch or offload recalculates the dependency closure, memory costs and available dependent bounds. The draft is retained; trade-offs are never silently selected. Known infeasible proposals cannot pass staging or application checks.

The panel separates engine support, present resource feasibility and management authority. An observed setting is not proof of memory fit. Unknown geometry, hardware topology, telemetry, native context, recurrent state or peak allocation stays Unknown. Analytical limits are estimates, not demonstrated full-context reliability. In P0 an explicit manual review can proceed with Unknown-resource warnings through the existing managed lifecycle; automatic application is refused. Known violations are blocked in both paths.

The default reserve preference is 20%. It is adjustable, while InferInt's minimum reserve floors of 2 GiB host RAM and 512 MiB dedicated VRAM cannot be reduced. These are initial application policy floors, not claims about every operating system's actual needs. Live competing use, growth allowance and separately reported stricter floors also constrain the budget. Calculated current-model allocations earn no reclaim credit without verified residency. Each physical memory pool has a separate budget; deduplicated aliases are supported by the solver, and nominal unified GPU memory is never added to host capacity.

The solver is shared by scoped runner controls, legacy managed-runner settings, profile save/start/restart and configuration evaluation/staging. Apply re-probes hardware and memory before lifecycle mutation and rejects changed identity or resource violations. Engine writes/restarts and existing rollback still use the approved adapter and conversation checkpoints. No model, quantization, tokenizer, long-context extrapolation or saved raw KV state is silently changed.

## Interfaces and records

These are private desktop IPC operations through the existing preload allowlist, not new public HTTP endpoints:

| Operation | Result |
| --- | --- |
| `resource-inventory` | Timestamped inventory, observation sources and certainty, artifact/build and hardware fingerprints |
| `config-evaluate` | Read-only full-configuration evaluation, reasons, affected settings, pool budgets and ranges |
| `resource-policy` | Read/update validated reserve policy; invalidate old snapshots |
| `config-stage` | Stage through existing control transactions; requires an expected inventory snapshot |
| `config-status` | Desired, staged, preflight, observed, effective-verified and qualification state |

Inventory snapshots expire after 15 seconds by default (policy range 1–30 seconds). Stage checks the snapshot; apply always refreshes resource observations and checks identity. Driver, artifact, engine or policy changes invalidate old plans. Artifact hashes cover the observed file, not independent proof that every byte is currently mapped by the running engine. Runtime dependencies and launch-file identity are not fully certified by an executable hash.

Durable `resource-plans` records distinguish staged and desired state from engine readback. Existing control audit/rollback records remain authoritative for lifecycle recovery. An engine-effective-setting verification does not establish workload qualification. `last_known_good` for the optimizer remains unset until the future context, memory, quality and reproducibility gates actually pass. A file write alone never qualifies the result.

Versioned mappings reuse existing llama.cpp, Strata, LM Studio and Ollama adapters. The llama.cpp resource manifest is scoped to b11960; other versions remain Unknown until mapped. Native-v1 entries for the other adapters describe their current API mapping, not certification of every upstream version. Plain OpenAI compatibility supplies no lifecycle authority. Remote endpoints cannot use local hardware telemetry as their resource budget.

## Validation and limitations

The [qualification record](qualification-hardware-optimization/verification.json) contains the Windows regression, final focused checks, controlled desktop integration and real local Qwen census/preflight run. On an RTX 5070 Ti, staging two 32K slots increased estimated attention KV from 1.10 GiB to 2.20 GiB. The real model still answered `P0_READY`; native-context and protected-memory violations were rejected before mutation. The isolated server stopped normally. No performance tuning or engine configuration change occurred.

Production calibration does not yet bound allocator/graph workspace, hybrid recurrent state, service/container limits or deduplicated UMA driver residency. Therefore the tested hybrid model correctly remains Unknown. Multi-GPU device ownership and non-NVIDIA shared-memory topology are not guessed. UMA and multi-GPU algorithms have controlled unit checks; AMD UMA, Linux, macOS and multi-GPU hardware acceptance has not been run. Bandwidth/compute ceilings, live watchdog trials, quality degradation detection and full-context concurrent soak are P1/P2 work. Current live bounds include context, slots, reply reservation and CPU threads; unsupported or uncalibrated levers do not gain an apparently safe range.

The accepted Qwen embedding and general retrieval pins are unchanged. Context assessment now uses the common solver; the earlier answer-benchmark implementation freeze therefore intentionally rejects this new context-service source. Its historical hashes/results were not rewritten. Original context-service bytes are archived under `.cache/hardware-optimization/baseline`; future answer benchmarks need a new implementation freeze.

No installer, installed profile or running user-managed engine was updated by this source increment.

## Current configuration baseline

The 2026-11-22 source increment adds **Measure current baseline** and **Cancel baseline** under Dashboard → Live hardware constraints. It requires an already loaded local llama.cpp b11960 model with approved scoped controls. The action reserves the endpoint while it runs one warm-up and six fixed short requests, each capped at 128 output tokens, with a cooperative three-minute budget. Native requests abort at the deadline; an existing identity/hardware probe may finish before cancellation is observed. It does not load, restart or reconfigure a server or edit conversation history. Requests may change engine prompt caches. Conflicting desktop inference and configuration actions require cancelling or finishing the benchmark first; recurring evidence reviews defer while the endpoint is reserved.

The worker renders each chat prompt with the server template, tokenizes it, checks input plus output reservation against the active per-slot context, and sends the exact token IDs to the native completion route. Unique prefixes and disabled prompt caching separate this panel from deliberate warm-cache measurements. Reports retain input/output counts, prompt/template/input hashes, native server decode rate, client first-visible-output latency, client wall throughput, per-sample evidence IDs and environment/configuration identity. Medians summarize six valid samples. Multi-token streaming chunks are never counted as tokens.

Missing or inconsistent counts, truncation, cache reuse, looping output, malformed/incomplete streams, changed identity, known resource violations or a failed request prevent completion. Cancel, foreground activity, shutdown and the time budget stop further requests. Completed, partial failed and cancelled reports persist locally as metadata; reopening an unfinished report displays it as interrupted. Prompts, output text, token arrays and credentials do not enter the report or diagnostic ledger.

This is a short baseline measurement with `qualification: false`. Unknown allocation bounds remain Unknown. External clients, background hardware contention, power/thermal stability and full-context quality are not comprehensively qualified. A baseline report does not validate a configuration, demonstrate a speedup or enable Optimize. Controlled candidate trials, calibrated memory/watchdog coverage and full-context/quality workers remain P1 work.

Private authenticated IPC adds `optimization-baseline-start`, `optimization-baseline-status` and `optimization-baseline-cancel`. The existing recurring review job does not start baseline requests automatically.

[Increment verification](qualification-optimization-increment/verification.json): 95 affected checks passed, followed by 11 final baseline/UI checks. Actual desktop main/preload/renderer integration completed six native-protocol samples after one warm-up, cancelled another run and blocked a conflicting settings action with zero engine mutations. The broader 754-test sandbox run had 12 platform-restriction failures; all passed in the corresponding unrestricted reruns. The native server and adapter in the desktop check are controlled fixtures, so their reported rates are synthetic and establish no real-model speedup.

## Remaining experiment work

P1 adds measured allocation calibration and a watchdog, workload policies, baseline/ceiling measurement, serialized A–B–A candidate trials, quality/full-context/concurrency gates and validated apply/verify/rollback. Every trial must use this same resource solver. A missing gate remains provisional; a gain inside measurement uncertainty is not a performance win. See the [delivery and acceptance mapping](specs/2026-11-17-hardware-optimization.md).
