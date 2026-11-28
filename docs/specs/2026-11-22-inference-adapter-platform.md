# Inference feature baseline and modular adapter platform

Status: proposed architecture and capability inventory, 2026-11-22. Scope: model and inference-server integration across Inferint, including text, tools, multimodal services, observation, management and optimization. This specification does not claim that every listed feature is implemented or supported by every server.

## Feasibility and support promise

The target is feasible: a portable protocol baseline, a versioned feature catalog and a registry of adapter packages can replace server-specific branches throughout Inferint. A new server that implements existing feature semantics should need one adapter package plus its fixtures and conformance results. Existing standard protocol implementations should be reusable without writing another HTTP/SSE client.

Define **complete adapter support** as accurate, tested exposure of the features a particular server/model/build can provide, including explicit unsupported and unknown results. An adapter cannot create native functionality the engine lacks. A genuinely new feature requires a catalog/core extension once; later adapters can implement that contract. Equivalent API spelling alone does not establish equivalent model behavior, resource allocation or cancellation semantics.

Treat compatibility and comparability separately. Compatibility lets a workload run. Comparability requires matching workload, model/tokenizer/configuration identities, measurement definitions and relevant environment conditions. The dashboard should expose both a capability comparison and the evidence behind any performance comparison.

## Existing foundation and required refactor

Inferint already separates [provider, controller and capability-service responsibilities](../ARCHITECTURE.md), retains the [desktop service boundary](../decisions/0002-service-boundary.md), and has typed settings, shared resource constraints, durable evidence and reviewed configuration transactions.

Server-specific decisions still appear in `runner-adapters.cjs`, `core.cjs`, `control/*`, `runner-settings.cjs`, `runner-dashboard.cjs`, `context/service.cjs`, `sessions/native-slots.cjs`, `optimization/*`, `vision/resident.cjs`, `speech/resident.cjs` and the embedding provider. Adding a registry without migrating those consumers would not satisfy the adapter-only target.

Retain the current harness services and migrate their provider-facing behavior. Keep authorization, resource floors, conversation durability, tools, transaction fencing and qualification in the shared core. Preserve existing persisted identifiers and compatibility readers; this is not an automatic rename or migration of user profiles, saved states, embeddings or approved authorities.

## Portable baseline and optional profiles

Every connection uses a common envelope for endpoint identity, credentials by reference, transport limits, error categories, cancellation state and provenance. Model selection can come from a verified model list or an explicitly configured identifier, with those sources distinguished. A configured model alias is not proof of loaded weights or capabilities.

Use role-specific profiles rather than requiring an embedding-only or speech-only service to implement chat:

| Profile | Minimum functional contract | Optional extensions |
| --- | --- | --- |
| Text generation | Bounded request, supported messages/text input, text result, completion/error state and client cancellation | Streaming, tools, reasoning, structured output, token usage, native timing |
| Embeddings | Accepted inputs, ordered finite vectors, declared dimension and identity | Token-ID input, exact token budget, batching, pooling/normalization and prefixes |
| Speech recognition | Audio format/size limits, transcript and provenance | Streaming, timing segments, language, speaker separation |
| Speech synthesis | Text limits, audio output format and voice identity | Voice controls, streaming, alignment |
| Image understanding | Image limits, normalized image input and description/result | Multiple images, region grounding, OCR, additional media modalities |
| Observation | Non-mutating service/model facts with freshness and sources | Native metrics, allocation/topology, queue/cache and build evidence |
| Management | Separately authorized target, reviewed plan, execution, verification and recovery | Model load/unload, process or container/service operations |

The first portable text transport is the existing OpenAI-style chat-completions path. Streaming and usage are negotiated independently. A complete buffered reply is not represented as native incremental streaming. Client connection abort is not represented as verified server termination. Other protocol families can be supplied by reusable transports or by a custom adapter.

Absence of native management, tokenizer, timing or cache APIs should not prevent basic text use when a safe bounded request can be formed. It should prevent claiming those stronger capabilities or running operations that require them. Missing measurements do not silently downgrade a strict benchmark into a completed report of the same class.

## Feature catalog

The following is the baseline inventory to maintain. Canonical names are proposed feature identifiers, not replacements for existing persisted capability IDs. Each family will be decomposed into typed entries in the catalog during implementation. A server adapter implements the relevant subset. The current-coverage column describes source foundations and limits, not universal server support or new hardware qualification.

| Family | Features to represent | Current Inferint coverage |
| --- | --- | --- |
| Connection and discovery | Endpoint validation, manual connection, passive discovery, authenticated discovery, credential reference, TLS, proxy/tunnel execution location, service/model readiness, reconnect, version negotiation, protocol selection, timeouts and bounded responses | Manual connections and loopback discovery, protected credentials, HTTP limits and reconnect exist; authenticated discovery and execution-location contracts need expansion |
| Models and identity | Model list, role/task, aliases, loaded instances, weights/revision/digest, quantization, artifact format, architecture, tokenizer/template identity, auxiliary models, adapters/LoRA, supported inputs/outputs, model/native/served context | Read-only projections and selected local/native identity exist; completeness varies by adapter; model labels do not attest loaded artifacts |
| Text and conversation | Text/raw completion, multi-turn messages, system/developer roles, assistant continuation, fill-in-the-middle, batching, streaming, output caps, stop sequences, finish reasons, Unicode and incremental tool/reasoning channels | Shared streamed chat, normalized history and persistence exist; several request styles remain unmapped |
| Sampling and decoding | Temperature, top-p, top-k, min-p, seed, penalties, repetition windows, sampler order, stop-token handling, logit bias, token/log probabilities, greedy mode, beam/search variants and deterministic-mode declarations | Temperature/top-p and curated advanced fields exist; broad decoding controls and log-probability contracts need expansion |
| Reasoning controls | Enable/disable, effort levels, thinking budget, answer reservation, reasoning channel, returned reasoning usage, continuation and model-specific supported values | Returned reasoning and selected effort controls exist; consistent capability-driven mapping is incomplete |
| Tool calling | Tool declarations, choice/none/required/forced selection, strict argument schemas, argument streaming, parallel calls, stable call IDs, results, tool-error state, interrupted/uncertain calls and returned assets | Harness tool execution, streamed calls, schemas, permissions and durable results exist; server feature mappings differ |
| Structured results | Plain text, JSON object, JSON Schema, schema-subset declaration, constrained grammar, typed result validation, refusal and truncation distinction | Some model/native paths use constrained output; uniform discovery and enforcement evidence need work |
| Tokenization and usage | Encode, decode, raw token count, full templated count, template rendering/hash, special-token policy, tokenizer fingerprint, input/cached/new/output/reasoning counts and count source | Exact selected llama.cpp tokenization and template measurement exist; estimates remain separate on unmapped paths |
| Context and model behavior | Trained limit, active limit, per-request limit, total-context semantics, output reservation, sliding window, sparse-attention budget, context shifting, extended-context/RoPE/YaRN policy and truncation detection | Context assessment, reservations, compaction and mapped extension controls exist; shared-pool and other architecture semantics need additions |
| KV and prompt caching | Prefix cache, cache-hit counters, shared pool, per-slot cache, K/V precision, placement, capacity, eviction, TTL, disk tiers, cache reset, save/restore, session handles, fork/join and compatibility signatures | Selected KV controls and llama.cpp native state exist; arbitrary cache/handle APIs remain unmapped |
| Scheduling and concurrency | Concurrent slots, independent pool capacity, active/queued requests, queue wait, admission, continuous batching, priority, preemption, per-request progress, fairness, cancellation/drain and external traffic visibility | Harness queues and mapped slot/activity observations exist; backend scheduling contracts are partial |
| Compute and batching | Generation/prompt threads, CPU affinity/NUMA, logical batch, micro-batch, prefill chunking, Flash Attention, graphs, kernel/backend selection, runtime versions and build targets | Curated thread/batch/offload controls and runtime evidence exist; graphs, broad kernels and NUMA are not generally mapped |
| Placement and resource topology | CPU/GPU/NPU, device identity, dedicated/unified memory, aliases/overlap, weights/KV/state/workspace placement, layer offload, tensor/pipeline split, multi-device ownership, quotas and measured peaks | Shared solver and partial platform observations exist; UMA, multi-GPU and many allocation terms remain unqualified |
| Speculation | Method, draft model/head identity, draft length, prompt lookup, accepted/proposed tokens, step timing, concurrency interaction and quality/equivalence claims | Dependency vocabulary exists; general writers, experiment workers and native verification remain pending |
| Lifecycle | Health/readiness, model load/unload, wake/sleep, drain, model reload, API restart, engine restart, process/container/service start/stop, ownership, effective verification and rollback | Approved native load/unload and owned-process transactions exist for mapped targets; container/remote management requires new host controllers |
| Settings and configuration | Typed schemas, defaults, observed/configured/desired/staged/effective values, bounds and units, sentinel values, dependencies, request/model/server scopes, restart requirements, previews, drift and outside edits | Typed controls, snapshots, provenance and transaction checks exist; many definitions still depend on hardcoded runner names |
| Health and observability | Server/API/engine versions, model readiness, token/rate/latency metrics, clocks, temperature, power, utilization, allocation reports, queue/cache counters, logs, stale/partial observations and storage gaps | Durable diagnostics and selected native/host telemetry exist; normalization and per-feature coverage need consolidation |
| Baseline and qualification | Fixed workloads, warm-up, cold/warm/cache labels, actual counts, client/server timing definitions, medians/dispersion, A–B–A, drift, latency/throughput, full-context/concurrency, quality and reproducibility gates | Read-only llama.cpp baseline and evidence/staging checks exist; production candidate search, calibration/watchdog and full gate workers remain pending |
| Embeddings | Text and token inputs, single/batch, output ordering, dimensions, dense/sparse/multi-vector representation, pooling, normalization, document/query prefixes, tokenizer limits, identity and behavior pins | Pinned local dense embedding provider and retrieval lifecycle exist; arbitrary providers and representations are not automatically compatible |
| Reranking and classification | Ranked document scores, input pairing, label selection, probability/logit meaning, calibration, moderation and multi-label outputs | Existing retrieval includes specialized local work; generic inference-server interfaces need definition and qualification |
| Image understanding | Encoded image input, data/URL policy, image limits, resize/crop, multi-image, OCR, description, region/coordinate grounding, model/projector identity and result provenance | Resident and secondary vision, OCR and input normalization exist; broad provider mapping and specialized outputs remain partial |
| Audio input | File/PCM input, format/rate/channels, transcription, translation, language controls, segments/timestamps, streaming, confidence and speaker separation | Bounded local/resident STT and microphone paths exist; generic streaming, diarization and alignment are not baseline guarantees |
| Audio output | Synthesis, model/voice identity, voice selection, speed/style/language, output formats, chunks, cancellation, playback and alignment | Local/resident TTS and playback exist; generic voice/style/streaming contracts remain partial |
| Realtime interaction | Duplex sessions, audio/text event ordering, VAD, turn detection, interruption, barge-in and synchronized modalities | Push-to-talk conversational voice exists; a native general realtime inference protocol remains future work |
| Video and motion | Native video input, sampled frames, timestamps, temporal reasoning, segmented processing, audio/video alignment, motion observations and coverage/gaps | Harness frame/motion/audio workflows and long-video timelines exist; these must not be advertised as native model video support |
| Image generation and editing | Text-to-image, image editing, mask/inpainting, variation, output dimensions/formats and job cancellation | Reserve catalog entries for future providers; no general current image-generation integration is claimed |
| Conversation and inference state | Durable transcript, summaries, checkpoints, branch/import/export, attachments, history replay, native KV state, server sessions and resumability | Harness durability and portable bundles exist; native state is restricted to qualified mappings |
| Harness capabilities | Retrieval/memory spaces, web evidence, MCP/tools, coding tasks, permissions, capture, citations, activity review and model corroboration | Existing harness services own these behaviors; a server adapter supplies model interfaces and must not reimplement or authorize these services |
| Channels and remote UI | Messaging connectors, authenticated remote interaction, audience/routing identity and delivery receipts | Existing runtime catalog contains implemented and reserved families; catalog presence alone does not mean a connector is implemented |

Use explicit entries for native modalities versus harness-mediated pipelines. A text server can participate in a voice or video workflow through approved auxiliary models without claiming audio/video input. An embedding model may be exposed through a chat-capable server but still requires its own task selection and vector contract.

## Architecture

```mermaid
flowchart TD
  UI[Feature driven UI and capability matrix] --> CORE[Canonical model operations]
  CORE --> POLICY[Authorization resources durability and transactions]
  POLICY --> REG[Adapter registry and capability resolver]
  REG --> GENERIC[Portable protocol adapters]
  REG --> SERVER[Server adapter package]
  SERVER --> TRANSPORT[Reusable bounded protocol transports]
  GENERIC --> TRANSPORT
  SERVER --> HOST[Approved host and lifecycle controllers]
  TRANSPORT --> API[Inference server APIs]
  HOST --> TARGET[Verified local process container or remote host]
  API --> EVENTS[Normalized results events and observations]
  EVENTS --> CORE
```

A server package composes transport, inspection, model/task mappings, request parameters, settings, state, resource observations and optional management hooks. A platform controller supplies OS/process/container operations; reusable controllers prevent every inference adapter from implementing process supervision. A deployment profile supplies host-specific configuration and authority. Supporting a new server should not require a new platform controller when an existing approved controller is sufficient.

The catalog, resolver and host policy own feature meaning. Adapters translate and report evidence. The renderer consumes capabilities and normalized observations; it does not branch on server name, call arbitrary routes or execute adapter code.

Desktop and execution-runtime paths must use the same contract and adapter resolution. Cross-process requests carry the pinned adapter identity/version and canonical target, while existing host/runtime brokers retain their permission and network policies. Avoid leaving a second hardcoded inference client in a worker or making restricted workers load arbitrary third-party adapter code.

### Proposed module structure

```text
src/inference/
  catalog.cjs                 canonical feature descriptors
  contracts.cjs               request, event, observation and capability schemas
  registry.cjs                package registration and deterministic detection
  capabilities.cjs            effective feature resolution
  service.cjs                 model operations used by existing harness services
  transports/                 reusable protocol implementations
  adapters/
    openai-compatible/        conservative portable implementation
    llama-cpp/                existing version-scoped behavior
    strata/
    lmstudio/
    ollama/
    halogen/                  first test of adding a new package only
  conformance/                shared adapter test drivers and case definitions
```

This is a proposed organization. Existing control, sessions, optimization, media and runtime services remain the owners of their current responsibilities. Do not create a second feature-permission system beside `runtime/catalog.cjs` or replace embedding-generation policies with server defaults.

### Adapter package contents

An adapter package includes its manifest and compatibility rules, protocol compositions, optional mapping modules, model/task metadata, supported operations, settings descriptors, redacted response fixtures and conformance configuration. Its manifest records package/API versions, supported server builds/schema fingerprints, origins/routes and required host capabilities. Native extension features use a vendor namespace until their semantics are standardized.

Prefer declarative field/range/parameter mappings. Use a code module for behavior that cannot be safely expressed declaratively, including nonstandard streaming and lifecycle verification. Package boundaries should not require one enormous adapter file or duplicate a whole standard transport.

Conceptual operation groups:

```text
detect.readOnly(context) -> candidate identity and evidence
models.list / describe / resolveInstance
capabilities.inspect(target) -> scoped native feature declarations
inference.generate(request) -> normalized asynchronous events
tokenizer.encode / decode / render / count
embeddings.embed / rerank.score / classify.predict
media.transcribe / synthesize / understand / generate
state.inspect / capture / restore / release
settings.describe / observe / plan
management.execute / verify / recover
resources.observe / describeAllocationModel
benchmark.describeMeasurements / normalizeSample
```

Operations are optional and individually declared; a required operation missing from the package fails conformance. `management.execute` receives a host-approved plan/authority handle, never an adapter-supplied grant. Resource models must operate within declared, tested applicability and retain Unknown for missing terms.

## Capability and observation records

Keep the following dimensions separate:

| Dimension | Meaning |
| --- | --- |
| Support | Supported, unsupported or unknown for the selected server build, model/task and configuration |
| Delivery | Server-native, portable protocol, harness-mediated or approximate; approximation is explicit |
| Evidence | Declared, observed, tested or workload/hardware-qualified, with source references and applicability |
| Availability | Ready, blocked, unavailable or stale under current permissions, dependencies, target state and required resource checks |
| Authority and effect | Read-only, request override, model mutation, process/container/service operation, or separately controlled external effect |

A feature entry defines stable ID, input/result/event schemas, units, limits, dependencies, settings scope, data classification, failure codes, concurrency/cancellation semantics, relevant resource terms, UI description and required checks. A scoped capability observation records adapter/server/model/instance identities, feature values/bounds, source, time/expiry and restrictions. Server defaults, editor policy bounds, configured values and effective readback stay distinguishable.

Effective availability is resolved from server, model, adapter, platform, policy/authority and relevant current resource evidence. A missing condition cannot become supported through a generic fallback. A known constraint violation blocks the operation. Manual operations with explicit uncertainty retain their existing policy; the registry does not waive automatic-qualification requirements.

Supported does not mean permitted, loaded, memory-safe, quality-qualified or verified effective. Do not collapse these into one `fullySupported: true` flag. Build/version/model/configuration changes invalidate the affected evidence and previews.

## Protocol normalization and comparability

Normalize text, returned reasoning, tool starts/deltas/completions, usage, prompt progress, assets, completion, error and cancellation into typed events. Preserve request/call/model/instance identities and event ordering. Empty progress frames and keepalive comments are not tokens or answer content. Refusal, context truncation, output-budget exhaustion, transport failure and uncertain completion remain different outcomes.

Use explicit units and definitions: bytes for memory; milliseconds for elapsed time; integer token counts with source and accounting scope; rates tied to numerator, denominator and timing source. Distinguish total input, cached input and newly processed input, and distinguish returned reasoning tokens from answer tokens where exposed. Raw SSE chunk counts never become token counts. Client first-visible-output and server-native first-token timing remain separate fields.

Cancellation progresses through client requested, transport closed, server acknowledged, resource released or unknown. A server-specific grace/resume policy belongs in its adapter. No automatic replay of an uncertain generation or tool effect follows from a connection error.

Benchmark reports include workload and implementation revisions, model/tokenizer/template identities, settings, thinking mode, context, concurrency, cache condition and hardware location. A different tokenizer's tokens/s or another server's differently defined timing field cannot silently enter the same comparison. When exact equivalence is unavailable, show a labeled descriptive comparison rather than declaring a controlled win. Keep the existing baseline, experiment, quality and corroboration evidence classes separate.

## Settings and extensible user interface

Generate settings and capability views from typed catalog/package descriptors and existing widgets. Each setting declares scope, dependencies, capability/build limits, resource impacts, whether it changes model quality, readback and verification, and any restart/disruption. Preserve native sentinel meanings rather than converting an unknown or unlimited setting into a guessed safe default.

Expose read-only unknown/vendor fields with provenance. A writable vendor extension still needs a typed operation, permissions, bounds, preview and verification. An adapter cannot enable unrestricted JSON passthrough or arbitrary shell/HTTP access as a shortcut to support.

The feature matrix should show availability and its reason per model instance, let users compare server coverage, and link to evidence. Offer task-oriented profiles such as chat, coding/tools, long-document work, embeddings, speech and multimodal use; do not require every user to navigate the entire catalog.

## Security and management boundaries

Keep credentials and grants in the host; manifests refer to credentials without containing them. Network access is origin-bound, bounded, authenticated where configured and controlled for redirects. Read-only detection cannot send generation requests, load models, mutate configuration or install anything. Resolve ambiguous native detection explicitly rather than granting authority to whichever adapter matches first. Compatibility-shaped endpoints must not establish engine identity by themselves.

Keep execution location independent from endpoint URL. Loopback can terminate a proxy or tunnel, and client hardware is not evidence of remote server capacity. Host probes, remote/server observations and physical pool aliasing require distinct provenance.

Start with reviewed built-in/local packages using existing trust boundaries. Arbitrary downloaded executable adapters require a separately designed restricted host/broker or isolation boundary. Catalog registration, a signature or a server's self-description cannot grant process, file, network, capture or tool permissions. Environment installation/upgrades retain the existing manual-recommendation policy.

Durable conversation state, approved tool execution, permission checks, reserve floors, transaction leases/checkpoints, rollback policy and evidence qualification remain application-owned. Adapters supply mechanisms and observations and cannot declare their own measurements or mutations automatically approved.

## Migration sequence

1. Freeze the canonical vocabulary, role profiles, capability/observation/event schemas and legacy mappings. Add a catalog validator and document current coverage without changing request behavior.
2. Introduce registration and a conservative generic transport package. Wrap existing llama.cpp, Strata, LM Studio and Ollama observations behind the registry, preserving current version limits and fixtures.
3. Route generation, model selection, sampling, tokenizer/template and modality inspection through capabilities. Preserve transcript and credential behavior. Add checks against new server-name branches outside adapter packages.
4. Migrate settings, native state, benchmark measurement and resource semantics. Preserve approved lifecycle transactions and keep platform management separate from server transport.
5. Complete capability-driven UI and comparison views. Use Halogen as the acceptance case: add its package and fixtures with no server-specific edits to shared consumers.
6. Qualify supported operating systems, host controllers and hardware independently. Extend embedding/media provider coverage without changing accepted artifact pins or reindexing/reprocessing data automatically.

Migrate by service boundary with compatibility facades and regression checks. Do not replace all working transports, controllers and saved-state formats in one cutover. The generic baseline should remain useful throughout migration.

## Acceptance criteria

| Requirement | Evidence |
| --- | --- |
| Add an existing-semantics server through a package only | Register a test adapter with a different identity/API shape; discovery, generation, settings presentation and measurement use the common consumers without source edits there |
| Portable baseline remains broad | Generic endpoints with missing optional metadata still support their declared minimum role; unavailable features are correctly withheld |
| Native identity stays accurate | Ordinary compatible `/props`, configurable aliases and generic health endpoints cannot impersonate a native engine |
| Complete feature declarations are credible | Every advertised operation has its handler, schemas, limits, cancellation/error policy and required conformance tests; unsupported/unknown are valid explicit outcomes |
| Per-model and runtime gating works | One server with text, vision, embedding and audio models does not assign every capability to every listed model |
| Protocol normalization preserves behavior | Fragmented/Unicode streams, reasoning, tool arguments, errors, usage, progress, truncation and uncertain completion remain correct |
| Core protections survive custom mappings | Malformed, stale or policy-incompatible adapter output cannot bypass permissions, resource floors, checkpointing, gate checks or preview identity |
| Management is separately authorized | API reachability does not permit load/unload or local/remote process/container operations; wrong/replaced targets reject |
| Resource semantics remain honest | Dedicated/unified/shared-pool, quotas and multi-device fixtures preserve physical accounting and Unknown terms |
| State remains durable | Existing transcripts, credentials, checkpoints and native compatibility checks retain behavior through migration |
| Comparisons have matching meanings | Different timing/count/cache definitions cannot enter a common controlled comparison without an explicit validated normalization |
| Adapter updates are reversible | Version pinning, compatibility changes, failed activation and package rollback preserve previous configuration and stored evidence |

The conformance kit should cover each advertised feature with recorded fixtures and deterministic tests, then offer separate live protocol, lifecycle, workload and hardware acceptance profiles. Fixture success does not certify model quality, loaded artifacts, all builds or every operating system. Package conformance and live qualification should both be inspectable in the matrix.

## Definition of completion

The foundation is complete when existing consumers operate on canonical capabilities and events, the current four server families retain their accepted behavior, a generic endpoint retains useful basic functionality, and Halogen can be added through one adapter package for its declared coverage. Features not supplied by a server remain accurately unavailable. New platform authority or genuinely new feature semantics remain explicit core extensions, rather than hidden adapter side effects.

This proposal builds on [the optimization plan](../plans/2026-11-22-optimization-assessment.md), [Halogen research](../plans/2026-11-22-halogen-support.md), [hardware constraints](../HARDWARE_OPTIMIZATION.md), [native state](../SESSION_STATES.md), [runtime capability catalog](../../src/runtime/catalog.cjs), [vision routing](../../src/vision/routing.cjs), [speech routing](../../src/speech/routing.cjs) and [embedding identity/behavior checks](../../src/memory/embedding-provider.cjs). Runtime implementation and qualification remain separate work.
