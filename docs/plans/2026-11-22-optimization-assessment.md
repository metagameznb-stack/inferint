# Optimization assessment and experiment delivery plan

Assessment date: 2026-11-22. Status: proposed implementation plan. Scope: the existing hardware assessment, evidence review and validated staging feature in source version 0.35.0.

Immediate increment implemented on 2026-11-22: stricter experiment evidence validation, dynamic staging gates, baseline drift rejection and an explicitly started current-configuration baseline report. See [behavior and verification](../HARDWARE_OPTIMIZATION.md#current-configuration-baseline). The controlled candidate coordinator, memory calibration/watchdog and full qualification workers below remain proposed work.

The Sybil Solutions inference optimisation repository is useful for completing Inferint's controlled experiment worker. Its methodology already informs the existing specification. Preserve the current resource solver, evidence ledger, control adapters and staging checks; implement the missing measurements and experiment lifecycle around them. Port selected ideas into application-owned code rather than installing the upstream shell harness as the optimizer.

## Existing implementation and overlap

The [November 17 specification](../specs/2026-11-17-hardware-optimization.md#upstream-lineage-and-review) already cites the same upstream commit returned by the repository's main tree during this assessment: [`fda968e7fc1996aa23c67139c755fe541c9d4be0`](https://github.com/sybil-solutions/inference-optimisation-skill/tree/fda968e7fc1996aa23c67139c755fe541c9d4be0). This assessment refines that P1 delivery boundary.

| Area | Source behavior today | Proposed treatment |
| --- | --- | --- |
| Resource assessment | Versioned capabilities, dependency checks, physical pool budgets, reserve floors, architecture-aware KV estimates and explicit Unknown results | Retain as the common preflight authority |
| Allocation calibration | `ResourceService` accepts an injected calibration provider; production construction supplies none | Implement durable calibration with configuration and workload applicability |
| Evidence and recommendations | Durable metadata ledger; measurement-needed and inferred suggestions; controlled experiment evidence can validate a candidate | Add application-owned producers for real experiment samples and gates |
| Candidate comparison | Six samples per A–B–A phase, medians, both neighboring controls, a noise floor and median TTFT regression check | Extend to versioned workload objectives, repeatability and protected metrics |
| Staging | Re-derives evidence; checks fresh resources, model/build/hardware and configuration; creates an existing control preview | Preserve; require all applicable new gates |
| Recurring reviews | Refresh evidence and resources; optionally obtain local model corroboration; may stage validated results | Keep separate from benchmark scheduling |
| Performance search | Optimize button is disabled; no production search or quality worker | Deliver a bounded experiment coordinator |
| Final configuration | Existing lifecycle verifies settings and supports recovery; optimizer last-known-good remains unset | Qualify reproduction before recording an optimizer last-known-good |

Source anchors: [constraints](../../src/optimization/constraints.cjs), [resource service](../../src/optimization/service.cjs), [suggestions](../../src/optimization/suggestions.cjs), [review work](../../src/optimization/review-work.cjs), [main wiring](../../src/main.cjs), [resource panel](../../src/renderer/resource-panel.js). The [observability](../OBSERVABILITY.md), [scheduled review](../SCHEDULED_REVIEWS.md) and [model corroboration](../MODEL_CORROBORATION.md) records distinguish evidence review from performance qualification.

## Useful upstream ideas

Adopt the fixed prompt panel, real token counts, surrounding controls, negative-result history, context retrieval tests, concurrent soak and reproduction of the final configuration. Use workload-specific evidence to rank levers. These are strong continuations of the current design. The [measurement methodology](https://github.com/sybil-solutions/inference-optimisation-skill/blob/fda968e7fc1996aa23c67139c755fe541c9d4be0/skills/inference-optimisation/references/methodology.md) is more valuable here than the installation instructions.

Use the [lever reference](https://github.com/sybil-solutions/inference-optimisation-skill/blob/fda968e7fc1996aa23c67139c755fe541c9d4be0/skills/inference-optimisation/references/levers.md) as a source of hypotheses and contraindications. Its stack-specific gains do not establish gains on Inferint's Windows, llama.cpp and Qwen configuration. Start with mapped settings whose effects can be verified: generation/prompt threads and batch/micro-batch sizes. Hold context and concurrency at the workload's required values by default. Consider placement or Flash Attention only after their runtime effects and allocation envelopes can be established.

Speculative decoding, graph controls, vocabulary pruning, alternate kernels and new engines need separate adapter and correctness work. Names in the dependency graph are not proof that an adapter can control them. Model, quantization and context-extrapolation alternatives remain governed by the existing separate policy.

## Upstream implementation findings

The reviewed scripts are useful prototypes, but do not enforce every rule in the procedure. These findings come from source inspection; the upstream scripts were not executed.

| Finding | Consequence for Inferint |
| --- | --- |
| `ceiling.py` multiplies concurrency twice in aggregate decode throughput | Reimplement the model and test limiting cases; the existing spec already identifies this error |
| `MemWatch` ignores probe exceptions and treats empty output as zero; its trip handler only runs a configured stop command | Missing telemetry must invalidate qualification; implement owned request cancellation and recovery |
| `document()` estimates prompt length from word count | Tokenize the complete templated request before running it; verify accepted input length and truncation afterward |
| Looping output is flagged without necessarily making `ok` false; missing usage can reduce the sample set; retrieval is a substring score without a failing verdict | Require valid sample counts, output checks and explicit gate outcomes |
| `queue.sh` supplies a Linux lock and sequential runs, without Inferint lifecycle recovery or durable claims | Reuse Inferint ownership and recovery patterns in a native coordinator |
| The script does not implement the documented concurrent full-context soak or greedy equivalence gate | Build real gate workers before enabling validated optimization |

Sources: [benchmark script](https://github.com/sybil-solutions/inference-optimisation-skill/blob/fda968e7fc1996aa23c67139c755fe541c9d4be0/skills/inference-optimisation/scripts/bench.py), [queue](https://github.com/sybil-solutions/inference-optimisation-skill/blob/fda968e7fc1996aa23c67139c755fe541c9d4be0/skills/inference-optimisation/scripts/queue.sh), [ceiling calculator](https://github.com/sybil-solutions/inference-optimisation-skill/blob/fda968e7fc1996aa23c67139c755fe541c9d4be0/skills/inference-optimisation/scripts/ceiling.py).

For a dense model with constant 2 GB step traffic, 100 GB/s bandwidth, no drafts and no KV traffic, the upstream expression returns 50, 200 and 800 aggregate tokens/s at concurrency 1, 2 and 4. The corresponding bandwidth model gives 50, 100 and 200. This arithmetic isolates the extra factor of concurrency; it is not a prediction of actual hardware throughput.

## Proposed delivery sequence

### 1 Define workload and evidence contracts

Add `src/optimization/workloads.cjs` and a versioned experiment schema. Define the primary objective and protected metrics, prompt panel and seed, tokenizer/template identity, sampling and thinking modes, cold/warm cache policy, required input/output capacity, concurrency, time budget and quality policy. Hash this contract into every sample, gate and recommendation.

Offer interactive chat first, with single-user decode as the initial objective. Follow with long-document and concurrent-serving policies once their measurements and comparators are implemented. Even the initial policy must protect its required context, concurrency, quality and memory envelope. A faster configuration that quietly reduces required capacity must fail.

Expand evidence identities to cover the measurement implementation, workload/policy revision, relevant runtime dependencies and effective configuration. Record each phase's actual configuration hash, request identity, prompt class, repetition and cache condition. The existing baseline/candidate pair identifies the experiment; it should not substitute for evidence of what configuration each phase actually ran.

Keep prompt and output content out of the activity ledger. Use versioned synthetic fixtures, hashes, counts and structured verdicts. Let closed experiment records reference bounded batches of evidence so longer trials fit the journal's record and evidence limits. Model and web corroboration may propose a test or hold staging; they cannot create a passed measurement gate.

### 2 Establish memory measurement and bounded calibration

Add `src/optimization/calibration.cjs` and `src/optimization/watchdog.cjs`, backed by platform providers. Record host and each device pool separately, including weights, attention KV, recurrent/checkpoint state, allocator/graph/workspace residency and overlapping transient phases. Avoid counting the same allocation both analytically and as a measured residual.

Bind every calibration to the environment, complete configuration, context/concurrency envelope and measurement method. Do not reuse a baseline's workspace or state bound for a changed candidate without an explicit conservative model or a matching measurement. A measured peak alone cannot set `allocationBoundsComplete`; completeness requires accounted terms, uncertainty allowance and workload coverage.

Use the existing explicit manual-review path for a bounded calibration session where applicable. Reject known violations. Missing essential pool visibility blocks the session; incomplete allocation models remain Unknown during measurement and cannot authorize automatic search. Unlock candidate trials only when the affected resource envelope has defensible bounds. Unsupported configurations can remain measurement-needed.

Monitor reserve floors, cap pressure, telemetry freshness and competing workload changes throughout trials. Stale or failed probes abort qualification. On pressure, cancel owned requests, drain within a deadline and recover through the owned lifecycle; define a final termination policy for a wedged owned trial process. Never stop an unrelated process. Inject failures for watchdog tests instead of deliberately exhausting the user's desktop.

Windows requires explicit provider qualification. NVIDIA documents that per-process GPU memory usage is unavailable under WDDM. Whole-device readings can protect a pool but cannot independently establish model residency credit or exact attribution. Preserve Unknown until another qualified provider or conservative bound covers the gap. Prefer stable provider interfaces when available. See [NVIDIA monitoring documentation](https://docs.nvidia.com/deploy/nvidia-smi/index.html).

### 3 Implement the serialized experiment lifecycle

Add `src/optimization/experiments.cjs`. Persist an exclusive claim and states such as queued, preflight, baseline-before, candidate, baseline-after, qualifying, restoring, completed, interrupted and failed. Fence claims so an expired worker cannot mutate a replacement worker's run. Recover ownership before resuming after a crash; recheck identities rather than blindly repeating a candidate.

Start experiments through a dedicated user action with a visible target, candidate set, maximum duration and resource budget. Recurring evidence reviews keep their existing behavior. Experimental configuration changes need their own scoped authority; ordinary evidence-review or auto-stage preferences do not grant it.

Use the common solver and existing control/checkpoint/restore machinery for every lifecycle operation. Prefer an isolated, owned trial endpoint and private state directory. Schedule it serially with the source engine on the physical device rather than keeping two model copies resident. If safe isolation or restoration is unavailable, leave the target advisory.

Capture the complete baseline before trials, apply and verify a single lever, measure A–B–A and restore the baseline on success, failure or cancellation. Suppress review inference while timing experiments. Foreground work must wait for safe restoration when the target is temporarily unavailable. Report recovery failure explicitly and stop further search.

The current reviewer allows exactly one raw patch key. Retain that restriction initially: skip candidates that require multiple unknown dependent settings. A later schema may describe one semantic lever with an atomic dependent patch, but must verify that no second independent lever changed.

### 4 Produce trustworthy benchmark samples

Add `src/optimization/benchmark.cjs`. Use a fixed panel with matched repetitions, declared warm-ups and at least six valid samples in each control-before, candidate and control-after phase. Keep genuine errors in the verdict rather than silently dropping them. Invalidate trials when power source, performance profile, host load or thermal conditions change outside the declared tolerance.

Generate cold prompts with unique prefixes and size them using the exact tokenizer and template, including output reservation. Record requested, tokenized and server-accepted lengths. An engine that silently truncates or shifts context fails that capacity test. Measure warm/cache-hit behavior separately.

Keep server decode timings, client first-visible-delta latency and client wall throughput as distinct metrics. Prompt tokens divided by TTFT includes scheduling and transport; label it as effective input throughput unless native prompt timing is available. A speculative stream may place multiple tokens in its first visible chunk, so server token totals plus SSE timestamps do not establish exact token-level timing. Never infer token count or per-token tail latency from chunk count.

For concurrent tests, use a common request barrier and total completed tokens divided by first-start to last-finish wall time. Verify actual overlapping engine execution, not just N HTTP clients. Reject missing usage, malformed streams, request failure, unexpected finish conditions or degenerate output. Tokenizer fallback requires its own exact matching contract; initially retain the server-usage requirement.

The pinned [llama.cpp b11960 server documentation](https://github.com/ggml-org/llama.cpp/blob/b11960/tools/server/README.md) provides tokenizer, slot monitoring, cache counters and native timing interfaces. Map them by version and fail explicitly when an expected measurement is unavailable.

### 5 Extend comparison and run the required gates

Refactor `Suggestions.review` behind `src/optimization/comparison.cjs`. Preserve the existing two-control comparison and conservative noise floor. Reject excessive baseline drift even when a candidate beats both controls. Compare matched prompt classes; add confidence estimates over repeated blocks and independently repeat a prospective winner before calling it validated. Do not present six samples or a dispersion heuristic as a 95 percent confidence interval.

Evaluate all protected metrics in the selected policy: TTFT, client-visible latency/stalls, effective prefill throughput, aggregate throughput and capacity where applicable. Use a default 3 percent regression tolerance only where declared and measurement resolution permits it; unresolved uncertainty remains inconclusive.

Add `src/optimization/gates.cjs` with executable checks for health, effective configuration, chat, workload quality, memory, reproducibility and full-context behavior. Derive the required gate set from the common base gates, solver `requiredGates` and workload policy. The current suggestions reviewer checks a fixed gate list; it must consume the additional applicable gates before search expands to quality or saved-state changes.

Use exact parsed random-code retrieval at several depths and near half/full usable context, with generation reserved and truncation checked. Run repeated simultaneous near-full requests with independent documents and prove overlap for advertised concurrency. Include reasoning, tools and multimodal checks when the target workload requires those capabilities. A c1-only policy can record a bounded concurrency-one gate with that explicit scope.

For changes described as lossless, test greedy agreement and workload behavior. Investigate numerical divergence under a declared tolerance; do not assume token equality alone proves quality or that any difference is acceptable. A failed mandatory gate cannot be overridden by later passing records or a supportive model opinion.

### 6 Connect results to staging and final verification

Expose baseline, candidate, dispersion, protected metrics, resource margin, gate coverage and rejection reasons in the existing panel. Keep a durable history of failed hypotheses. Retry a rejected setting only when its identity or a recorded reason changes. Stop a bounded search on its budget or plateau; report no demonstrated gain when appropriate.

After restoration, offer the exact validated patch through `Suggestions.stage`. Extend its checks to the workload/policy and calibration identities. Preserve fresh preflight, authority checks, model corroboration policy and the existing reviewed apply transaction.

After the user applies the staged patch, verify effective configuration and reproduce the relevant measurements. Set optimizer `last_known_good` only for the exact configuration and environment after all mandatory gates pass. On failure, use the verified recovery path and mark the attempted result unqualified. Updating executable/dependency, model, driver, relevant policy or workload invalidates the applicable qualification.

### 7 Add ceiling estimates and broader adapters

Implement `src/optimization/ceilings.cjs` as optional explanatory guidance after dependable measurement exists. Use measured bandwidth/compute where available, component tensor sizes, KV traffic, hybrid recurrent state and speculation cost. Derive aggregate decode as bandwidth times accepted tokens per sequence times concurrent sequences divided by total step traffic.

Test dense, MoE, zero-draft, KV-dominated and concurrency limiting cases. Label architecture assumptions and sensitivity ranges. A bandwidth estimate or assumed 50 percent compute utilization is a modeled reference, not a universal physical bound or feasibility certificate. An unavailable ceiling must not prevent an otherwise valid comparison. Keep broader statistics, UMA/multi-GPU qualification, speculative methods and additional engine adapters behind separate acceptance work.

## Acceptance and release gates

| Delivery | Required evidence |
| --- | --- |
| Workload and comparison contract | Changed template, sampling, thinking, cache state, policy, prompt class or effective configuration cannot mix into one validated experiment |
| Memory calibration | No stale/probe-failure pass; no double-counted physical pool; candidate bounds cover affected terms; WDDM attribution gaps remain explicit |
| Coordinator | Single owner/device lease, no overlap with foreground or corroboration, safe cancel/drain, crash recovery and exact baseline restoration |
| Measurements | Multi-token SSE, missing usage, cold-cache contamination, truncation, non-overlapping concurrent requests and loops are handled correctly |
| Qualification | Failed or missing dynamic gates block staging; near-full retrieval and repeated concurrent capacity are actually exercised |
| Desktop integration | Actual main/preload/renderer path starts, cancels, reports and stages an owned controlled trial; no benchmark starts from a review tick |
| Real hardware pilot | Pinned local llama.cpp b11960 and GGUF, fresh Windows telemetry, full-context gates, A–B–A evidence and restoration of settings/state |
| Release | A measurable repeated win or an honest no-gain result; post-apply reproduction and rollback; relevant regression checks and package validation |

Use the original C-01 through C-18 acceptance map, especially token counting, no gain, quality, truncation, cancel, OOM and recovery. Windows/NVIDIA acceptance does not certify UMA, Linux, macOS or multi-GPU behavior.

The first releasable experiment slice is one owned local llama.cpp target, one workload, mapped single-setting candidates and complete gates for that scope. Keep Optimize disabled for targets lacking those capabilities. Establish the missing contracts and bounded calibration before enabling automated candidate mutation.

## Assessment validation and provenance

The current focused baseline passed 79 of 79 tests across optimization constraints/service/suggestions, review scheduler, model review, review sources and resource panel. These tests exercise the existing boundary, including controlled fixtures; they do not demonstrate a production tuning gain. Only this plan was added during the assessment. No upstream executable, benchmark, engine mutation, installation or profile promotion was performed.

The upstream [MIT license](https://github.com/sybil-solutions/inference-optimisation-skill/blob/fda968e7fc1996aa23c67139c755fe541c9d4be0/LICENSE) permits reuse with its required notice. Any future copied implementation should retain the notice, pin its source and record modifications. This plan vendors no upstream code.
