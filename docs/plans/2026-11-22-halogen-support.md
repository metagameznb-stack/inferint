# Halogen integration assessment and delivery plan

Assessment date: 2026-11-22. Scope: supporting Halogen Flash Server in Inferint alongside the existing Strata integration. Status: researched proposal; no Halogen adapter, engine installation or live inference qualification was performed.

Halogen is a feasible additional inference backend. Chat, tools and native observations are the first delivery target. Strata-style load/unload parity requires a separate container-management design because Halogen's published API does not document equivalent model lifecycle routes. Automatic hardware optimization additionally needs shared-pool accounting and real AMD hardware qualification.

## Reviewed project and deployment

The project is [peonist-ai/halogen-flash-server](https://github.com/peonist-ai/halogen-flash-server). The reviewed repository revision is [`8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c`](https://github.com/peonist-ai/halogen-flash-server/tree/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c). Its [release metadata](https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/website/release.json) identifies 0.20.7, dated 2026-11-18. Pin implementation fixtures and deployment references to a reviewed version; the running server's reported capabilities remain authoritative.

The documented GPU engine targets AMD Strix Halo gfx1151 and the Qwen3.8-Flash-Next family. Its deployment uses Linux devices and Podman/Docker; a separate Flint preview and optional NPU models have their own limits. This is a different execution target from Inferint's Windows/NVIDIA qualification setup. A Windows Inferint client can be integrated with a server on an appropriate AMD host, subject to transport and execution-location handling. See [limits](https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/limits.md) and [deployment](https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/getting-started.md).

The [license](https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/LICENSE.md) is a custom EULA covering the engine and packaging, rather than an open-source license. It expressly permits commercial use and benchmarking and provides terms for unmodified redistribution. Integrate through independently implemented API adapters; do not copy or bundle its engine as part of this increment.

## Capability comparison

| Capability | Inferint Strata integration today | Halogen integration assessment |
| --- | --- | --- |
| Identity | `/v1/status.service=strata` and engine/model observations | Probe `/health` and validate Halogen-specific identity/capability evidence before compatibility fallbacks; capture both API and engine versions |
| Chat and tools | OpenAI chat completions, streaming and tool round trips | Public chat route supplies conventional messages, tool calls, reasoning content, usage and timings; likely compatible with the existing transport, pending tests |
| Model list | Strata status plus `/v1/models` | `/v1/models`; optional NPU sidecar can expose additional model kinds, so filter by generation capability |
| Tokenizer | No mapped public token-ID interface in the current Strata adapter | Public `/tokenize` and `/detokenize`; full chat-template measurement needs a separately verified contract |
| Context and concurrency | Native context and serving/requested concurrency from status | Per-request context ceiling, slot count and shared KV-pool capacity are independent quantities |
| Native observability | Status, activity and exposed host/model evidence | `/health`, `/props`, `/slots`, `/cache` and Prometheus `/metrics` |
| Model lifecycle | Approved `/v1/unload` and `/v1/load`, verified through status; API stays available | No equivalent public routes documented; container stop/start or engine restart is a different operation |
| Baseline measurement | New baseline worker remains llama.cpp-only | Token usage and native timings are promising; requires a Halogen benchmark adapter, rather than enabling llama.cpp paths |
| Saved inference state | Existing Strata integration rebuilds from durable history | Optional named keep/fork/join handles; treat as cache acceleration, with history still authoritative |
| Optimization qualification | Shared solver and staging boundary; real search workers pending | Same boundary can be reused after native identity, shared-memory/pool calibration and applicable gate workers exist |

API sources: [route reference](https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/api.md), [native timing fields](https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/codex.md#observability), [sessions](https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/sessions.md). Local comparison: [runner probes](../../src/runner-adapters.cjs), [control drivers](../../src/control/drivers.cjs), [transport](../../src/core.cjs), [baseline worker](../../src/optimization/baseline.cjs).

## Integration findings

### Current detection can mistake Halogen for llama.cpp

`runner-adapters.cjs` currently identifies llama.cpp from `/props.default_generation_settings` or `/props.build_info`. Halogen deliberately supplies that shape. Under the documented responses, Inferint would select its llama.cpp branch without establishing llama.cpp engine identity. Its version gate should prevent current b11960 control authorization from transferring, but labels, context interpretation and attempted tokenizer/template paths can still be incorrect.

A read-only controlled probe using the documented `/props` and `/slots` shapes reproduced `kind: llama.cpp` and the fingerprint `/props generation/build fields`. This verifies the detection path in current source; it does not stand in for a live Halogen response fixture.

Add a bounded read-only health probe and prefer positively identified Halogen before the llama.cpp fallback. Do not identify a server by port 8731, a configurable model alias, or any successful `/health` response alone. The exact positive discriminator and field types must be captured from a reviewed live build; the public repository contains documentation/deployment tooling rather than the engine/front-end implementation. If identity remains ambiguous, retain generic compatibility and withhold native control.

Halogen's `/health` remains open when API-key authentication is enabled, while other public routes require the key. Current `core.inspect` requests the model list before native probes, and environment discovery does not supply a newly configured key. Detection should be able to report a protected service without inventing a model list or declaring it ready for inference. Use the existing credential store and Bearer transport after authorization.

### Capacity cannot use the llama.cpp total-context mapping

Halogen's documented `HALOGEN_CTX` bounds one request; `HALOGEN_KV_POOL_POSITIONS` determines resident attention positions across requests; `HALOGEN_KV_SLOTS` controls simultaneous generation. Four slots do not imply four full-length conversations fit. The engine may reduce its requested pool at startup, so display effective observations separately from launch declarations.

Add explicit shared-pool semantics to the resource contract before enabling resource-based optimization. Account for pool storage, per-slot recurrent/auxiliary state, weights, lookup-table/page-cache pressure and transient peaks. Treat KV8, altered attention budget, composable context and context extrapolation as the version-specific quality/model-policy changes documented upstream. Nominal GPU memory and host RAM must not be added together on this unified-memory device.

Upstream descriptions also contain differing historical allocation figures, so do not turn documentation examples into calibrated production constants. See [configuration](https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/configuration.md#context-and-memory-one-kv-pool-several-conversations), [flags](https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/FLAGS.md#context-and-concurrency) and [host memory behavior](https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/host-setup.md).

### Server location must be separate from its connection URL

Current resource collection rejects non-loopback endpoints as local resource authorities, and scoped lifecycle controls require loopback. A loopback tunnel or proxy can still lead to a different machine. Environment capture currently associates the client's process/host inventory with a loopback connection; this cannot establish Halogen's execution host or AMD memory budget.

Introduce an explicit verified execution-location and management scope. Keep client telemetry distinct from server-reported observations. A remote server, including one reached through a local tunnel, remains advisory for hardware fit unless trusted host measurements and an appropriate authority are provided. Existing HTTPS manual connections can supply the transport foundation; remote discovery and management require additional work.

### Benchmarking needs its own adapter

Halogen reports genuine completion usage plus native prompt/decode timing and cache/draft counters, including on final streaming frames. That is enough to investigate a useful server-specific baseline. It does not establish compatibility with the new baseline worker's `/completion` and `/apply-template` routes: those paths are not documented in Halogen's public API.

Use its chat-completions route and recorded capabilities. Specify thinking mode, output budget and sampling explicitly so the small baseline budget is not consumed entirely by reasoning. Treat server-reported prompt counts as observations; raw `/tokenize` does not by itself measure the server's complete templated chat request. The Anthropic count-tokens route requires equivalence checks before its counts can stand in for OpenAI chat-template counts.

Verify cache behavior rather than assuming llama.cpp's `cache_prompt:false` is honored. Keep cold, cached and unknown-cache reports separate, and retain the current strict baseline tier until its conditions are demonstrable. Record the API/engine versions, template digest where exposed, selected checkpoint identity and effective drafter/cache/quality settings. Keep all resulting baseline events separate from controlled optimization evidence.

### Disconnect cancellation has a server-specific grace period

Halogen documents disconnect cancellation, not a response-ID cancellation endpoint. A reply disconnected after generation begins may pause for the configured retry grace, 20 seconds by default, and a matching retry can resume it. Client abort is therefore not independent evidence that all server state has been released.

Handle cancelled or uncertain requests explicitly, avoid automatic replay of partially completed tool turns and verify drain/release before lifecycle mutation. Test disconnects during queued work, prefill and generation. Do not change the user's global retry-grace setting as an implicit integration step. See [release limits and cancellation](https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/limits.md).

## Proposed delivery

### First increment Native connection and observations

Add `schemas/runners/halogen.json` and a dedicated probe/projection in `src/runner-adapters.cjs`. Add port 8731 to the shared discovery configuration after identity checks exist. Adapt `src/core.cjs` model/context projection and expose capability-specific tokenizer access in `src/context/service.cjs`. Update `src/runner-dashboard.cjs` to display API/engine versions, per-request context, slots, shared pool, queue/cache freshness, thinking defaults and optional vision/NPU capabilities with their sources.

Keep model lifecycle actions unavailable for an ordinary API connection. Existing chat, tools and history replay should work through the conventional transport once verified. Add only request parameters the running server advertises. Do not send llama.cpp-only settings or expose its launch editors under a Halogen label.

Acceptance: positive identity versus ordinary llama.cpp/generic health fixtures; 401/authentication behavior; absent/unknown capabilities; multiple model kinds; Unicode chat; fragmented SSE with keepalives and progress-only frames; reasoning and tool round trips; malformed responses; timeout and disconnect behavior. Obtain a live redacted `/health`, `/props`, `/slots`, `/cache` and `/v1/models` fixture set from a pinned 0.20.7 deployment before claiming native compatibility.

### Second increment Baseline and resource observations

Extract engine-specific requests and response normalization from `src/optimization/baseline.cjs` into benchmark adapters. Implement Halogen's usage/timing/cache interpretation and measurement coverage. Extend `src/optimization/capabilities.cjs` with a version-scoped observation manifest, with lifecycle authority kept separate. Extend `src/optimization/service.cjs` for native model identity and execution location; introduce shared-pool inputs only with an independently tested allocation model.

Acceptance: six valid fixed-workload samples after warm-up; declared thinking/cache modes; consistent version/template/configuration identity; correct token counts and timing units; cache-hit labeling; no automatic model load, settings change or experiment qualification. Validate memory and concurrency behavior on actual gfx1151 hardware before upgrading resource feasibility from Unknown.

### Third increment Owned container lifecycle and qualified tuning

Provide an optional management adapter for a specifically approved Linux/container deployment. Bind authority to an exact host, container/service identity, image digest, mounts and configuration. Distinguish restarting the API from restarting the GPU engine; in a two-container deployment both version identities matter. Preserve the upstream graceful-stop allowance and wait for engine health before declaring recovery complete.

Container stop is broader than Strata's model unload: inference/API availability can disappear, and cached state may be flushed or rebuilt. Use the existing checkpoint/preview/verification/recovery transaction design, but give these operations their actual semantics. Keep remote management separate from inference credentials and do not expose a container daemon through the inference port.

Only then add individually mapped optimization levers and A–B–A trials with shared-memory, workload, full-context, concurrency and quality gates. Begin with a bounded per-request lever such as documented drafter selection where supported; treat claimed greedy equivalence as a hypothesis requiring Inferint's own checks. Pool, slot and startup configuration changes need a reviewed container restart and reproduction, while precision or model-behavior changes retain their separate policy.

Acceptance: correct approved host/container only; stale or replaced images reject; cancellation/drain and graceful stop; engine/API version mismatch; failed startup and exact rollback; preservation of chat history and protected settings; repeated full-context concurrency and memory qualification on the real server.

## Recommendation

Implement first-class Halogen detection, connection and native observations first, then a capability-aware baseline adapter. This offers useful support alongside Strata without promising undocumented lifecycle APIs. Container lifecycle and automatic optimization are later increments with their own host authority and hardware acceptance.

This research used public repository documentation, deployment definitions and benchmark clients, compared with the current Inferint source. Halogen's engine/front-end behavior and performance were not tested against a running instance, and published speed figures are not Inferint measurements.
