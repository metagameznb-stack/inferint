# Server detection and attachment adapters

**0.47.0 source update:** expanded catalogs, nested validation, TabbyAPI/KoboldCpp/TGI
passive detection, explicit MLX-LM/LMDeploy launch adapters and a generic owned launch
fallback are described in [server coverage and research](INFERENCE_SERVER_COVERAGE.md).
Queries use bounded static adapter parameters; raw query strings are not accepted
as probe routes. Catalogs grant no lifecycle ownership. Historical counts below
refer to their dated increments.

**0.46.0 source update:** a separate reviewed native apply operation now consumes
saved drafts where a shipped adapter supplies a mapping. Request-only controls,
managed startup/config/environment transactions and Ollama model profiles are
documented in [Native settings application](NATIVE_SETTINGS_APPLY.md). Historical
stage-only statements below describe drafts themselves; staging still grants no
apply authority or token. Production remains 0.40.0.

**0.45.0 source update:** generated upstream catalogs and shared core consumer
contracts extend this registry. Native control dispatch, tokenizer/context,
generation, aliases, profile/dashboard and selected deployment orchestration now
use descriptors. Protocol algorithms and authorization remain native and explicit.
See [adapter maintenance](ADAPTER_MAINTENANCE.md) and the
[execution plan](plans/2026-11-29-adapter-maintenance.md). Production remains 0.40.0.

Implemented scope: read-only inference-server detection, native metadata projection, model attachment and adapter-owned native settings drafts. The staging extension saves proposals for review through the existing configuration IPC channels and runner control panel. Inference protocols and live lifecycle/application controls retain their existing implementations. Existing default discovery ports are preserved; adapters can add their own. This implements detection/attachment and native draft staging from the broader [adapter proposal](specs/2026-11-22-inference-adapter-platform.md).

## Execution plan and boundary

1. Introduce a local adapter registry while retaining `runner-adapters.cjs` public helpers and existing observation envelopes.
2. Move the four existing detection/projection/model-normalization mappings into one built-in package.
3. Delegate `core.inspect` attachment to the registry and verify unchanged existing behavior plus a new adapter through the same path.

The initial refactor changed four production files: `src/runner-adapters.cjs`, `src/core.cjs`, `src/runner-adapters/builtins.cjs`, and a one-line discovery-port reference in `src/environment-service.cjs`. The first additional adapters are separate modules described below. The existing schemas and control drivers remain authoritative for their existing responsibilities. Registering a detection adapter grants no lifecycle or mutation authority.

## Adding a server

Add a reviewed application module under `src/runner-adapters/`, using a lowercase `.cjs` filename, and restart the source application. Packaged distributions include these modules through the existing `src/**/*` rule. There is no downloaded-plugin installer or hot reload. Modules are trusted application code; servers cannot return executable adapters.

A module exports a descriptor, an array of descriptors, or a factory receiving `{valid, reading, at, standardAttachment}`. The registry loads these files without changes to a central list or shared consumers. A simple example using an existing OpenAI-compatible model list is:

```javascript
module.exports = () => ({
  id: 'example-core',
  ports: [19991],
  priority: 50,
  probes: [{key: 'native.example', route: '/health'}],
  detect: ({native}) => native.example?.service === 'example-core'
    && typeof native.example.version === 'string',
  fingerprint: '/health.service=example-core',
  version: ({native}) => native.example.version,
  versionSource: '/health.version',
  project: native => ({rows: [], models: []})
});
```

This example establishes identity only. Add explicit model/context observations in `project` or an `attach` mapping when the server exposes them. Do not infer loaded status, context or native functionality from a model alias. The generic attachment helper retains unknown values and attaches the standard model list without management authority.

## Descriptor contract

| Field | Purpose |
| --- | --- |
| `id` | Unique stable server kind; `openai-compatible` remains the generic fallback |
| `probes` | Read-only GET routes and observation keys, such as `native.example`; same-route probes are shared, including the initial successful `/v1/models` request |
| `ports` | Optional additional loopback discovery ports, at most 16; omitted by default, and never used as identity evidence |
| `detect(data)` | Synchronous boolean identity predicate over observed responses; errors/non-boolean results cannot claim identity |
| `priority` | Native-wrapper precedence, default 50; equal highest matches retain generic compatibility and report ambiguity |
| `fingerprint`, `version`, `versionSource` | Identity/version evidence in the existing attachment envelope |
| `schema` | Optional existing read-only schema metadata; registration alone does not enable its controls |
| `staging` | Native draft schema, or synchronous function of observed metadata returning a schema; declares scopes and optional typed native setting definitions |
| `project(native, common)` | Return `{rows, models}` using explicit native observations; absent data remains unknown |
| `hydrate(data, optional)` | Optional bounded read-only metadata retrieval after identity matches; existing Ollama `/api/show` remains bounded to eight models |
| `attach(list, found)` | Optional server-specific normalization returning `{models, context}`; otherwise use the standard model-list mapping |
| `nativeModelList: true` | Explicitly permit an adapter to attach from its native observations when the standard list is unavailable; requires an appropriate `attach` mapping |

Probe keys are top-level observation fields or one-level `native.*` fields. Conflicting keys and absolute/traversal routes reject registration. Detection may not infer a native server from a successful generic health response or port alone. Adaptation callbacks must be read-only; no generation, load/unload, restart, configuration write or installation belongs here.

A probe can declare a synchronous `when(data)` predicate. Unconditional probes finish first; conditions evaluate once against that first-stage metadata, then qualifying probes run. Only a strict `true` permits the request; thrown or asynchronous conditions skip it and record diagnostics. Conditions cannot depend on other conditional probes. Skipped fields remain null. Use this for endpoints whose safety depends on previously identified API shapes, rather than probing a potentially generative health endpoint on every service.

The existing `core.inspect(base, key)` remains the attachment entry point, preserving endpoint validation, Bearer credentials, redirects policy and request timeouts. HTTP 401/403 from model listing still fails attachment rather than bypassing authentication through alternate observations. Standard model-list failures retain their original fast failure when no native-list adapter is installed.

The shared inference path still requires its existing OpenAI-compatible chat protocol. Supporting a genuinely different generation protocol is outside this refactor. Likewise, a new detection adapter does not grant tokenizer, native state, media, live settings application or optimization support that still requires a separate established implementation.

## Native settings staging

All seven shipped adapters expose native draft staging, including Strata, llama.cpp, Ollama, LM Studio, Halogen, vLLM and SGLang. The runner controls panel offers a **Native settings draft** JSON editor even without an authorized lifecycle driver. Native names and values are preserved in four scopes:

```json
{
  "request": {"temperature": 0, "custom_sampling": {"enabled": false}},
  "startup": {"--tensor-parallel-size": 2},
  "environment": {"CUDA_VISIBLE_DEVICES": "0,1"},
  "model": {"rope_scaling": {"type": "yarn", "factor": 4}}
}
```

This illustrates the document shape, not a cross-server capability claim. Use the connected server's actual option names. Startup keys can retain native flag spelling, request/model settings can contain nested JSON, arrays and nulls, and environment values are strings. A setting need not be in a central whitelist: unmapped names are retained with `support: unverified`. Known adapter definitions check declared types/ranges and explicitly unavailable fields reject review. Current documented definitions are a small subset, not an exhaustive version-specific catalog. Neither documented names nor a successful draft review prove that the installed server will accept the configuration.

Adapter authors add staging in the same module, without editing consumers:

```javascript
staging: {
  revision: 1,
  scopes: ['request', 'startup', 'environment', 'model'],
  sources: ['https://vendor.example/native-options'],
  settings: [
    {scope: 'startup', key: '--workers', type: 'integer', min: 1,
      source: 'https://vendor.example/native-options'}
  ]
}
```

Types are `integer`, `number`, `boolean`, `string`, `array`, `object` and `json`. Definitions may include `nullable`, `min`, `max`, `options` and `available: false`. A synchronous schema function can select constraints from the observed server/version. Additional settings remain stageable as unverified. Schema generation must be read-only and synchronous. Native documents are inert data: staging never translates them into shell commands, API calls or request overrides.

The shared registry exports `settings(kind, connection)` and `stageSettings(kind, native, connection)`. Inspection includes the catalog at `adapter.staging`; the metadata projection itself remains read-only. The existing configuration IPC supports native proposals separately from ordinary control patches:

- `config-evaluate({base, model, patch: {native}})` refreshes authenticated read-only server metadata and returns a native evaluation with `snapshotId`, catalog and per-setting provenance.
- `config-stage({base, model, config: {native}, expectedSnapshotId})` rechecks the exact proposal, selected endpoint/model, runner kind/version, catalog and five-minute review expiry, then saves an unapplied draft.
- `config-status({base, model})` includes `nativeDraft`. Drafts survive restart; reopened/expired reviews require reevaluation. Values are stored in private application data under `native-settings-drafts`; activity records contain only names/provenance, not native values.

Native proposals cannot be mixed into a lifecycle control patch. They return no control preview token and always declare `applyAvailable: false` and resource `feasibility: unknown`. Saving a draft grants no restart, reload, inference, tokenizer or optimization authority. Live application still requires an appropriate separately reviewed control implementation. JSON documents are bounded to 256 KiB, 16 levels and 20,000 values.

## First additional adapters

| Server/module | Identification and attachment | Discovery port |
| --- | --- | --- |
| Halogen (`halogen.cjs`) | Llama-shaped `/props`, then `/health` with paired API/engine versions, checkpoint format, cache path, drafter list and typed engine response. Exact health-model identity receives engine availability and positive per-slot context; unmatched sidecars remain unknown. | 8731 |
| vLLM (`vllm.cjs`) | `/version` plus `/v1/models` records with `owned_by: vllm` and a model root. Projects reported model limits, retaining unknown loaded state and active context because the listing also exists in render-only frontends. | 8000 (already included) |
| SGLang (`sglang.cjs`) | `/model_info` and `/server_info`, with legacy `/get_model_info` and `/get_server_info` fallbacks. Requires typed model identity/generation fields and versioned scheduler state. Projects configured context, shared token pool and model capabilities separately; loaded state and active context remain unknown. | 30000 |

These adapters expose read-only native observations and separately staged configuration drafts. They have equal native priority, above generic llama.cpp metadata and below existing Strata/Ollama/LM Studio wrapper identities. Conflicting top native identities remain generic. Model aliases, ports and standalone version strings do not identify a server. The standard authenticated model list is still required.

SGLang's `/health` may perform generation when enabled in its environment. Its adapter never probes `/health` or `/health_generate`. Halogen's conditional health probe requires llama-shaped properties and is suppressed when either SGLang model-info endpoint reports a typed generation field. Discovery never calls generation, tokenization, load/unload or configuration endpoints for these adapters.

Research references are embedded in each module's read-only schema: vLLM source commit `b976fff86af82c559b19aa676f52ea193eb0c188`, SGLang source commit `b2ce7f8811bc40fd0d67000030c22edbbe0f2a37`, and [Halogen's API documentation](https://peonist.ai/halogen/docs/api/) plus the [published health response in upstream issue 199](https://github.com/peonist-ai/halogen-flash-server/issues/199). Halogen's engine/API implementation is not available in that public repository; the fixture is response evidence rather than a live qualification of current binaries. A build that changes these identifying shapes retains the existing generic/llama fallback until its metadata is reviewed.

## Deployment lifecycle

The same trusted shipped adapter may now expose a `deployment` facet with
capture, destination planning and native verification hooks. llama.cpp, Ollama,
LM Studio and the installed legacy Strata layout supply it; detection alone never
implies that a backend can be reproduced on another PC. A missing facet leaves
export incomplete. Shared services require an explicit external binding.
See [lifecycle contract and native limits](plans/2026-11-27-backend-deployment-adapters.md)
and [current qualification](qualification-0.38.0/REPORT.md). Existing passive
discovery/staging behavior is unchanged.

## Verification

The original registry refactor retained identical observation results, request sequences and model/context attachment in fixtures for generic, llama.cpp, Strata, Ollama and LM Studio. Tests cover adding a module without editing consumers, native-only model listing, actual authenticated `core.inspect`, generic fallback, wrapper precedence, ambiguous identity and registration failures. The additional adapters add passive metadata routes and conditional Halogen health checking while preserving existing adapter selection precedence and model/context rules.

Validation: 118 affected checks passed across detection, attachment, environment, dashboard, controls, context, sessions, generation and optimization consumers. The final 37 detection/core/environment checks also passed after the default-loader test was tightened. These are controlled fixture checks; no inference server was installed, reconfigured or restarted and no new server's live compatibility is certified.

The first additional adapters have dedicated source-based fixtures and authenticated HTTP attachment tests in `test/runner-native-adapters.test.cjs`, including malformed fields, model aliases, sidecars, shared-pool/context separation, wrapper precedence, ambiguous identities, condition failures and authentication rejection. All 133 affected checks passed across the adapter suite and existing core, environment, dashboard, control, context, session, generation and optimization consumers. The final 15 native-adapter checks also passed after tightening Halogen's version-match validation. No live server qualification was performed.

Native staging adds persistence, exact-proposal/version/catalog/expiry checks, extensible adapter schemas, authenticated metadata-only HTTP integration and editor race/dirty-state tests. All 147 affected checks passed after this extension. The existing Electron hardware/resources qualification also passed with native JSON review/staging added through the actual main/preload/renderer path, persisted draft readback and zero engine mutations. Its server and inference responses were controlled fixtures, not live native-server qualification.

## Upstream verification research — 2026-11-22

Research covered all seven associated upstreams. These are implementation candidates, not additional functions already verified by Inferint. Current-source references are pinned below; installed versions must be matched independently before importing constraints or claiming runtime behavior.

| Adapter | Useful upstream evidence | Verification opportunities and limits |
| --- | --- | --- |
| vLLM | [Sampling validators](https://github.com/vllm-project/vllm/blob/e2052f5c7ad64564f00dd4592e77c27785c9333f/vllm/sampling_params.py), [cache configuration](https://github.com/vllm-project/vllm/blob/e2052f5c7ad64564f00dd4592e77c27785c9333f/vllm/config/cache.py), [chat request model](https://github.com/vllm-project/vllm/blob/e2052f5c7ad64564f00dd4592e77c27785c9333f/vllm/entrypoints/openai/chat_completion/protocol.py) | Map temperature, top-p/top-k/min-p, penalties, token reservations, stop/logit-bias constraints, reasoning, structured outputs and tool request syntax. The source requires GPU memory utilization to be strictly greater than zero and at most one; our current staging definition incorrectly admits zero. Source also permits null for that config field, requiring separate handling from an omitted CLI argument. |
| SGLang | [Argument metadata](https://github.com/sgl-project/sglang/blob/cb337923d576f48a4accba439af9cfbc9b720a2c/python/sglang/srt/arg_groups/arg_utils.py), [sampling validation](https://github.com/sgl-project/sglang/blob/cb337923d576f48a4accba439af9cfbc9b720a2c/python/sglang/srt/sampling/sampling_params.py), [argument documentation coverage tests](https://github.com/sgl-project/sglang/blob/cb337923d576f48a4accba439af9cfbc9b720a2c/test/registered/unit/server_args/test_server_args_docs_coverage.py) | Argument records include aliases, choices, parsers, CLI names, fallback/resolution metadata and fields that deliberately have no CLI surface. Sampling validators cover numeric bounds, vocabulary-dependent token IDs and mutually exclusive JSON-schema/regex/EBNF/structural-tag constraints. `/server_info` reports resolved startup settings and scheduler state; `/model_info` reports model identity and mutable model metadata. These are distinct from active per-request context and shared token-pool capacity. |
| Halogen | [FLAGS reference](https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/FLAGS.md), [token budgets](https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/token-budgets.md), [API reference](https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/api.md) | Enumerate documented environment settings and validate request budget aliases, the `-1` budget sentinel, reasoning-effort aliases, drafter selection and structured-output subsets. `/health` advertises supported fields and effective budgets/indexer values; the documented KV pool can round up and shrink to fit at startup. Compare requested and reported values instead of assuming equality. The public repository supplies documentation and tooling rather than the engine implementation, so these remain documented/advertised claims until tested on a running build. |
| Strata | [Configuration view and validators](https://github.com/Niko1221/Strata/blob/c6f6427d9de9016fd92d13e29740f65625261df7/terminal/serve/runconfig.py), [configuration tests](https://github.com/Niko1221/Strata/blob/c6f6427d9de9016fd92d13e29740f65625261df7/terminal/serve/test_runconfig.py) | The current source has `GET /config` with a curated key list, values, choices and a next-start scope. It includes sampling defaults, reasoning budgets, idle unload, MTP and context-related behavior. Null removes an override; cross-setting checks include lazy loading versus vision. The matching POST writes configuration and is outside passive verification. This newer API must not be assumed present in the previously qualified installed 0.1.45 build. |
| llama.cpp | [Server API](https://github.com/ggml-org/llama.cpp/blob/8d60873dfb8619f2b5ed31adfbab07cccb40db5c/tools/server/README.md), [completion tests](https://github.com/ggml-org/llama.cpp/blob/8d60873dfb8619f2b5ed31adfbab07cccb40db5c/tools/server/tests/unit/test_completion.py) | Extend property/slot readbacks to sampler chains, per-slot parameters and context. Template application is documented as non-generative; completion tests cover streaming parity, token inputs, stop conditions, log probabilities and cache behavior. Optional endpoints and current main differ from the pinned installed build, so absence remains unknown rather than unsupported. |
| Ollama | [Option structures and parser](https://github.com/ollama/ollama/blob/318ee284aa3b5558de57efefff730ea33c4a9bef/api/types.go) | Map native option names/types from `Options`, and use existing show/running observations for metadata and loaded context. Crucially, `Options.FromMap` warns and skips unknown option names: an HTTP success cannot establish that every requested option took effect. Validate names before a future apply and require readback or behavioral evidence for effects. |
| LM Studio | [Load schemas](https://github.com/lmstudio-ai/lmstudio-js/blob/2f8b0782e90bfa3b6760a2f1777a2a30ec7d560d/packages/lms-shared-types/src/llm/LLMLoadModelConfig.ts), [prediction schemas](https://github.com/lmstudio-ai/lmstudio-js/blob/2f8b0782e90bfa3b6760a2f1777a2a30ec7d560d/packages/lms-shared-types/src/llm/LLMPredictionConfig.ts), [readback methods](https://github.com/lmstudio-ai/lmstudio-js/blob/2f8b0782e90bfa3b6760a2f1777a2a30ec7d560d/packages/lms-client/src/llm/LLMDynamicHandle.ts) | Public SDK schemas supply unions, enums, booleans, nested GPU/KV settings and disabled/sentinel values. The SDK exposes loaded context, load config, base prediction config, template application and tokenization. Its high-level `getLoadConfig` conversion fills missing defaults, so those filled values must retain default provenance rather than being labeled observed runtime values. SDK evidence does not automatically establish identical REST fields or backend execution. |

Additional readback caveats: vLLM's [JSON server-info route](https://github.com/vllm-project/vllm/blob/e2052f5c7ad64564f00dd4592e77c27785c9333f/vllm/entrypoints/serve/dev/server_info/api_router.py) uses `GET /server_info?config_format=json`, and its [router registration](https://github.com/vllm-project/vllm/blob/e2052f5c7ad64564f00dd4592e77c27785c9333f/vllm/entrypoints/launchers/api_server/routers.py) is gated by development mode. Treat it as optional and never enable development mode just for discovery. Our current probe route validator does not accept query strings; support would require an explicit bounded query-parameter contract. SGLang's health route can generate a token, as established above, so metadata readbacks remain the passive path.

Recommended next increment, limited to adapters and their staging/verifier contract:

1. Add exclusive numeric bounds, typed unions, string formats, sentinel values and cross-setting validation. Correct the vLLM zero-utilization mismatch first; avoid replacing open bounds with arbitrary small positive constants. Replace permissive `json` escape hatches with exact scalar unions where upstream parsing rules are known.
2. Populate reviewed adapter catalogs from pinned source definitions and upstream tests. Generate/review fixtures offline; shipped adapters remain trusted local modules and never execute source downloaded from a server or repository. Preserve original native values and separately record any upstream normalization/default resolution.
3. Add explicit readback mappings with scope, source path, freshness and version evidence. Distinguish documented input validity, runtime-advertised availability, observed configuration and verified behavior. A startup config readback does not prove a kernel ran or a requested setting affected output.
4. Port upstream positive and negative cases into adapter tests: boundary values, disabled sentinels, alias conflicts, incompatible grammar modes, missing capabilities, ignored settings and configured-versus-effective differences. [SGLang sampling tests](https://github.com/sgl-project/sglang/blob/cb337923d576f48a4accba439af9cfbc9b720a2c/test/registered/unit/sampling/test_sampling_params.py) provide especially useful boundary/normalization examples.
5. Define separately invoked bounded behavioral checks for streaming, JSON-schema output, tool-call formatting, reasoning channels, tokenizer/template agreement and usage accounting. Check results locally; tool-call verification should inspect returned calls without executing tools. Real inference checks are separate from passive discovery and still need a compatible model/build. Source tests alone cannot qualify the user's running server.

This research pass changes documentation only. It does not promote new native settings or functions to verified status, execute upstream tests, install servers, invoke inference, or add mutation/lifecycle authority.
