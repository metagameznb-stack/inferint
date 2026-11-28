# Durable activity evidence and incremental suggestions

Implemented in the source application following the owner's 2026-11-17 instruction to retain model and harness activity as evidence for configuration inference. The evidence ledger connects activity, resource observations and incremental suggestions. It does not turn ordinary usage logs into controlled performance qualification.

## Coverage

| Activity | Durable evidence |
| --- | --- |
| Desktop operations | Start, completion/failure, elapsed time, method and correlation identifiers for every allowed IPC operation |
| Existing audit actions | Sanitized copies from the common Store audit boundary, including control lifecycle, failures, tools, sessions, compression and task events |
| Runtime capabilities | Committed runtime events, including memory/index/retrieval, web, queue/delivery, permissions and execution transitions; replayed with persistent cursors |
| Runtime operations | Authenticated RPC start/completion/failure and elapsed time |
| Chat, coding, compression and model-assisted analysis | Model request start/completion/failure, effective request configuration hash, available model/build/hardware identity, client elapsed time/first visible delta, server token counts, server timings and tool-call counts |
| Embedding model | Existing provider transport observed through an application-owned subclass: identity/tokenization/embedding calls, duration, batch/token/vector counts and failures; identical requests and validation behavior |
| Hardware | Host/device telemetry retained at approximately one second during active execution and five seconds while idle, with missing/stale observations retained explicitly |
| Inventory/configuration | Deduplicated immutable model/build/hardware/capability facts, current settings, linked inventory evidence IDs, every resource evaluation and existing staged/apply/verify/rollback audit |
| Managed engine streams | Typed allocation reports and byte/error metadata for other output; partial UTF-8 lines are assembled locally |
| Detached managed engine logs | Bounded incremental local reads, durable offsets committed with observations, idempotent replay and truncation/replacement detection |

Observability is limited to what the engine, host and harness actually expose. An external endpoint cannot supply local process/kernel details by implication. A sampling interval is not a guaranteed peak-memory measurement. Tool-only responses without a visible delta have an unknown client first-delta time. Token counts come from server usage, never SSE chunk counts. First-delta time is measured from the harness request span; it is not a tokenizer-based prefill benchmark. Runtime transitions are copied only after they exist in the committed runtime ledger.

## Durability, privacy and storage

`<user-data>/diagnostics/activity.sqlite` uses SQLite WAL, FULL synchronous commits, bounded records, stable event identifiers and a hash-linked event sequence. Runtime replay offsets and copied events commit together. Connections close during graceful shutdown. Committed records survive process restart; a request with a start but no completion record cannot count as a successful sample. Hash linkage detects damaged recorded evidence; it is not a signature against someone with write access to the application data directory.

The new diagnostic ledger is metadata only. It omits prompts, replies, reasoning text, tool arguments/results, retrieval queries, token arrays, vectors, credentials and free-form remote exception text. It retains operational identifiers, model/build/hardware fingerprints, typed configuration values and measurements. Conversation/checkpoint storage and pre-existing audit/engine files retain their existing storage policies. In particular, detached-engine process files are produced by the lifecycle adapter according to engine logging settings; the collector copies sanitized metadata rather than those files' arbitrary text.

The diagnostic database has an initial 512 MiB capacity and protects 256 MiB of free disk. There is no automatic deletion. Capacity, corruption or write failure creates a persistent unhealthy/gap marker and blocks data-backed staging. Ordinary model use is not failed just because the diagnostic sink failed. Dashboard surfaces the gap. Repair or archival is an owner-managed operation in this increment; no silent cleanup or reset erases the evidence gap. A write failure can also prevent the health marker reaching disk, so the running process retains and surfaces that failure in memory.

The ledger stays local. It uses the existing user-data access boundary and is not separately encrypted. No external upload, hidden model download, quantization change or engine logging-flag change is made for ordinary user instances. Detailed verbosity was enabled only for the isolated qualification instance.

## Inference and staging

Suggestions keep their evidence IDs, exact patch when applicable, environment/workload/configuration fingerprints and state:

| State | Meaning |
| --- | --- |
| `measurement-needed` | A missing resource observation needs a measurement; no configuration patch is authorized |
| `inferred` | Scoped engine reports support an explanation or next measurement; not a calibrated safety bound |
| `inconclusive` | Candidate/control data is insufficient, noisy, regressed, unreliable or missing validation |
| `validated` | A single-lever controlled comparison and all required gate records pass the conservative acceptance checks |
| `staged` | Fresh resource/identity checks passed and the existing control transaction holds a preview; the running engine is unchanged |

For the initial decode-oriented comparison, validation requires at least six successful server-usage samples in each control-before → candidate → control-after group, consistent immutable identities, a gain against both neighboring controls above the larger of a 5% floor or the control dispersion estimate, and no greater than 3% median first-token regression. Every required health, effective-config, chat, full-context, concurrent-full-context, memory-peak, workload-quality and reproducibility gate must pass for the candidate configuration. A failed gate cannot be hidden by another passing record. This is a conservative acceptance rule, not a confidence interval or proof of global optimality; broader workload metrics/statistics remain P1 work.

The 2026-11-22 increment rejects invalid/expired/future evidence timestamps, non-integer or unsafe completion counts, unexpected sample phases and inconsistent sample patches/targets. Median decode rate and first-visible-output latency must each differ by no more than 5% between the two controls; larger changes remain inconclusive even if the candidate beats both. Staging also requires the additional gates declared by fresh resource preflight and by the control preview. Both new and reused preview tokens must match the fresh configuration and environment, and are removed when their applicable gate or identity checks fail.

Only local application-owned benchmark/validation code can produce experiment evidence; there is no public API to upload a claimed win or mark a suggestion validated. Ordinary request traces are not automatically reclassified as experiments. Closed experiments are reviewed; qualified single-setting improvements can stage automatically. Temporarily blocked validated suggestions retry with a delay. Staging re-derives its evidence qualification, re-probes resources, requires complete feasible/manageable state and matches current model/build/hardware/baseline/candidate identities. It preserves the common safety and quality-changing policy. Concurrent stage requests are fenced. Expired or restarted preview tokens require a fresh preflight; the durable proposed patch remains available.

This feature never automatically applies a staged configuration. Existing managed apply/verification/rollback remains a separate reviewed lifecycle action. The full P1 benchmark/search and quality/stability workers are still pending; this increment implements their evidence and staging boundary. Real production data with missing allocation bounds therefore remains non-stageable even when a fast response or an allocation log looks promising.

An explicitly started [current-configuration baseline](HARDWARE_OPTIMIZATION.md#current-configuration-baseline) now provides a separate read-only performance report. Its sample events use `optimization.baseline.sample`, never `experiment.sample`, and cannot qualify a suggestion or prove a gain.

## Use and interfaces

In Dashboard, open **Durable activity evidence and suggestions** under Live hardware constraints. It shows ledger health, record count, evidence-linked suggestions and exact proposed patches. A validated suggestion can be staged there. Restarted/expired staged proposals show that they need re-evaluation. The active settings draft is not rewritten.

The [recurring review job](SCHEDULED_REVIEWS.md) owns periodic evidence analysis. It defaults to 15-minute idle reviews, keeps durable due times/history, coalesces missed intervals after restart and can be paused or changed in that panel. Telemetry collection remains continuous while the application is running. The review schedule does not run while InferInt is closed or start benchmark workloads; optional local-model corroboration adds bounded inference as described below.

[Local model corroboration](MODEL_CORROBORATION.md) subsequently extends that metadata-only job with optional bounded local inference. It joins authorized operational, selected memory/history and optional public-page evidence, including challenges and source gaps. Structured model signals remain separate from empirical validation; they cannot complete missing tests or override safety gates.

Private desktop IPC adds `diagnostics-status`, paginated `diagnostics-events`, `optimization-suggestions` and `optimization-suggestion-stage`. Existing sender authentication and preload allowlisting apply. There is no new public HTTP listener or diagnostic write endpoint.

## Qualification and remaining work

[Qualification](qualification-observability/verification.json) includes the 553-test native full regression, 112 affected native checks, final 33 refinement checks, real desktop main/preload/renderer integration and an isolated real Qwen3.5-4B run on RTX 5070 Ti. The full regression preceded the final collector/inventory/privacy/staging refinements; the affected/final checks cover those changes. Staging a qualified improvement is exercised through the actual control service/shared solver with controlled adapter/benchmark/gate fixtures, not claimed as a real-model optimization win. A fresh engine read and the preview's own preflight must both match the validated baseline; intervening drift invalidates the token.

The live run captured server usage, client request timing and 14 typed engine allocation reports. The running engine reported **50.25 MiB recurrent state**, **1024 MiB attention KV**, and **106.02 MiB CUDA compute buffers** for its tested one-slot launch. Some startup logs also describe dry-run/zero allocations; records are ordered observations and must not be summed blindly. An inferred recurrent-allocation suggestion links the reported allocation and matching resource evaluation. Feasibility correctly remains Unknown pending session/checkpoint scaling, transient-peak/residency calibration and workload gates. Original engine settings were unchanged and the isolated server stopped.

The accepted embedding/retrieval files and artifact pins remain unchanged. The observer wraps the existing provider without changing request parameters, tokenization, pooling, vectors or retrieval policy. Historical answer-benchmark implementation freezes/results are not rewritten; changed harness sources need a new implementation freeze for future runs. No installer or installed-profile promotion is part of this source increment.

Remaining P1 work includes a real controlled benchmark/quality worker, higher-fidelity process/driver peak sampling, explicit calibrated memory terms, broader statistical/workload objectives and crash/OOM qualification of candidate experiments. Missing platform probes and engine internals stay Unknown.
