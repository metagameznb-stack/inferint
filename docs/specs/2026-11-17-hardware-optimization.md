# InferInt hardware-aware optimization v1.0: implementation tracking

The owner's complete engineering specification supplied on 2026-11-17 is the design contract. Delivery follows its P0 → P1 → P2 order. This record describes the current implementation, rather than marking the entire specification complete.

## P0 source increment

| Module | Responsibility |
| --- | --- |
| `src/optimization/constraints.cjs` | Pure dependency closure, version-aware typed configuration checks, physical memory budgets, architecture-aware analytical KV, quality/slot gates and eligibility |
| `src/optimization/capabilities.cjs` | Versioned adapter mapping with separate observed/advertised/unknown support and lifecycle semantics |
| `src/optimization/service.cjs` | Live probes, artifact/build fingerprints, snapshots, profile/control evaluation and durable staged/observed state |
| Existing control/settings/context services | Shared feasibility checks before staging/application and existing managed lifecycle verification/recovery |
| `src/renderer/resource-panel.js` | Dependent ranges, reasons, live budgets, reserve policy and explicit Unknown state |

Identity and feasibility are rechecked before mutation. Default headroom is 20%; hard application floors cannot be lowered. Quantized KV counts block padding per head. Total-context llama.cpp semantics differ from per-slot adapters. Unmeasured recurrent, workspace and shared residency costs remain Unknown. No automatic apply is enabled by a successful analytical fit alone: qualification must match both environment and complete configuration and contain every mandatory gate.

## Acceptance coverage at this increment

| Case | Evidence and remaining scope |
| --- | --- |
| C-01 context | Unit, desktop draft/evaluation and real local analytical preflight; allocation/stability qualification pending |
| C-02 concurrency | Unit and real two-slot staged preflight; concurrent full-context soak pending |
| C-03 KV dtype | Unit block-cost/kernel/quality-policy gate; no real FP8 qualification |
| C-04 unsupported lever | Unit candidate/evaluation rejection; no automated candidate search yet |
| C-05 UMA | Unit alias deduplication/incomplete-residency Unknown; real UMA provider/HIL pending |
| C-06 competing job | Controlled service probe changes invalidate/reject before mutation; no extra GPU workload launched |
| C-07 OOM | P1 watchdog/trial recovery pending; deliberately no real OOM induced |
| C-08 no gain | P1 statistical comparison pending |
| C-09 token counting | P1 benchmark controller pending |
| C-10 quality | Automatic qualification eligibility requires quality gates; actual gate runner pending |
| C-11 truncation | P1 near-full-context needle runner pending |
| C-12 unmanaged | Controlled remote/inference-only inventory stays advisory; no local resource/lifecycle authority inferred |
| C-13 restart failure | Existing control regression covers managed rollback; optimizer candidate crash/recovery pending |
| C-14 drift | Existing engine readback/drift retained; separate resource desired/observed/effective records; optimizer monitoring pending |
| C-15 saved slots | Unit invalidation gate; no saved user slot mutated |
| C-16 version change | Unit unknown-version mapping and controlled driver/model fingerprint changes |
| C-17 cancel | P1 durable job queue/graceful candidate cancellation pending |
| C-18 safety floor | Unit hard floors/pressure, controlled fresh preflight and real oversized-proposal rejection |

The 539-test native regression and focused checks include existing application behavior. They are not 18 end-to-end optimizer acceptance tests. The desktop integration uses the actual main/preload/renderer with a controlled adapter. The real-model check uses an isolated local llama.cpp server and real NVIDIA telemetry, without applying its staged proposal.

## P1 / P2 remaining

P1 must implement a persistent serialized coordinator, bounded workload/quality policies, allocation calibration/watchdog, actual tokenizer/server usage counting, cold/warm baseline panels, at least six decode samples, neighboring A–B–A controls, uncertainty-aware selection, full-context/concurrency/quality gates and final apply reproduction. Missing measurements must not become inferred proof. Rollback recovery must be qualified under candidate startup/OOM failure before advertising one-click optimization.

P2 adds thorough statistical qualification, version-scoped lever/contraindication recipes, portable provider-authored adapters, wider topology/offload/draft/multimodal support and native cross-platform hardware qualification. Model, quantization and context-extrapolation alternatives require a separate authorized policy.

## Upstream lineage and review

Reference commit: [`fda968e7fc1996aa23c67139c755fe541c9d4be0`](https://github.com/sybil-solutions/inference-optimisation-skill/tree/fda968e7fc1996aa23c67139c755fe541c9d4be0), Sybil Solutions `inference-optimisation-skill`. Reviewed as engineering reference: README, the skill procedure, `references/methodology.md`, `references/ceilings.md` and `scripts/ceiling.py`. The pinned [LICENSE](https://github.com/sybil-solutions/inference-optimisation-skill/blob/fda968e7fc1996aa23c67139c755fe541c9d4be0/LICENSE) is MIT, copyright 2026 Sybil Solutions contributors. No upstream executable code was vendored, installed or executed. Future copied code must retain its license and attribution and record modifications.

The [methodology](https://github.com/sybil-solutions/inference-optimisation-skill/blob/fda968e7fc1996aa23c67139c755fe541c9d4be0/skills/inference-optimisation/references/methodology.md) informs P1: genuine token counts, seeded prompts, surrounding controls, medians, thermal/load reporting, memory peaks, output sanity and long-context validation. Upstream measured machine-specific speedups are not InferInt promises. Agent procedure text is advisory; executable safety and permissions remain InferInt-owned.

Independent formula review found that the pinned `decode_ceiling` expression multiplies concurrency twice when converting step bytes to aggregate tokens/s. With zero draft and KV traffic on a dense model, its modeled traffic is constant while the returned result scales as N². InferInt should derive aggregate throughput as bandwidth × accepted tokens per sequence × concurrent sequences ÷ total step traffic, and unit-test the limiting cases before adopting a ceiling estimator. This is a source-review finding, not a rerun or a general rejection of upstream benchmark results. No ceiling estimate is shipped in P0.
