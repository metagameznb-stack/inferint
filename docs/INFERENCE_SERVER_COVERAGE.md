# Inference-server coverage and staged relaunch

Research date: **2026-11-30**. Source candidate **0.47.0**; deployed release remains
0.40.0. This completes the next catalog/validation increment, with a shared owned
launch fallback. It does not certify every server, model or setting on real hardware.

## What changed

- Twelve registered families: the previous seven plus TabbyAPI, KoboldCpp, TGI,
  MLX-LM and LMDeploy. Ten have passive identity detection; MLX-LM and LMDeploy are
  explicitly declared launch adapters because a reliable passive native fingerprint
  was not established. Generic OpenAI-compatible connections remain available.
- Twenty-six artifacts can be rebuilt offline from the pinned inputs in
  [the source manifest](../schemas/upstream/catalog-sources.json). Existing
  llama.cpp, Strata, Ollama model and legacy Halogen catalogs are retained too.
- Setting declarations retain explicit CLI aliases, argument shapes, primitive and
  nested constraints. Thin reviewed rules cover selected cross-field conflicts.
  Custom parsers and unsupported constraints remain unresolved.
- A full `$argv` proposal can stage otherwise unmapped startup syntax for a running
  Inferint-owned profile. The executable, working directory and guarded identity
  arguments stay fixed. Review shows the concrete launch before confirmation.
- Process ownership and termination use a shared Windows/Linux/macOS provider.
  Windows is exercised with real model-free processes here; Linux/macOS behavior is
  covered by simulated OS responses, not native qualification.

Definitions, detection, staging, control and effect verification are distinct.
Catalog size is not a count of verified controls. Installed versions must be checked
separately from the upstream revisions used to generate these definitions.

## Covered families: findings and implementation

### llama.cpp

The current upstream router describes `/models`, explicit model load/unload and
model-specific `/props?model=...`. Listing offline models need not load them.
Idle sleep can release state; a later request can reload the model. This offers a
future model-aware controller rather than assuming one process equals one model.
Source: [current server reference](https://github.com/ggml-org/llama.cpp/blob/c2d2fc6a1066f773b57ff63d4aaec32132240186/tools/server/README.md).

Implemented: retain the qualified b11960 catalog and existing native controls,
private state-file gates and restart transactions. Add full launch-array staging.
The new router protocol is research, not an automatic expansion of those gates.
Its model/configured/active context meanings must be mapped independently.

### Strata

The source exposes a curated configuration view and POST update path. Configuration
values carry choices and next-start semantics; deleting an override differs from
setting a value. Lazy loading conflicts with vision. These endpoints can reduce
manual knowledge, but writing next-start configuration is not proof of a live
setting change. Source: [run configuration](https://github.com/Niko1221/Strata/blob/8db8753d55850a1e36cf61db19faf8f08fa90f30/terminal/serve/runconfig.py).

Implemented: conditional passive GET `/config`, retained 83 flag/config definitions,
private JSON handling and sampling constraints. An owned restart can edit individual
mapped values or the engine `args` array using `$argv`. Unrelated private JSON keys
survive apply/rollback. No new POST `/config` control is inferred.

### Ollama

The daemon's source declares environment settings separately from per-request
`options` and Modelfile parameters. A service-managed daemon requires its service
controller; a `serve` child owned by Inferint can use the shared restart path.
Source: [environment declarations](https://github.com/ollama/ollama/blob/d0e848237e61ea0b4c2a66f825752103abb12b63/envconfig/config.go),
[OpenAPI](https://github.com/ollama/ollama/blob/d0e848237e61ea0b4c2a66f825752103abb12b63/docs/openapi.yaml).

Implemented: 35 environment definitions join the existing eight request and eleven
model parameter definitions. Retain native `/api/chat` options and distinct
create/load model-profile operations. A successful HTTP response alone cannot prove
that every option took effect; reviewed option names remain required.

### LM Studio / llmster

`lms` exposes server and daemon commands, while the SDK publishes model-load schemas.
The load command also supports engine configuration input. A short-lived CLI client
may start or talk to a long-lived daemon; owning that client does not establish
ownership of the daemon. Sources: [CLI server commands](https://github.com/lmstudio-ai/lms/blob/cdf919fc5c3b9728cf841e8b0adedc64d0221279/src/subcommands/server.ts),
[load command](https://github.com/lmstudio-ai/lms/blob/cdf919fc5c3b9728cf841e8b0adedc64d0221279/src/subcommands/load.ts),
[SDK load schema](https://github.com/lmstudio-ai/lmstudio-js/blob/b4c6e98fd0de673e391d19db1083ddb02852bc10/packages/lms-shared-types/src/llm/LLMLoadModelConfig.ts).

Implemented: 36 model-load definitions and 21 CLI load flags, with nested GPU-ratio,
automatic-fit and speculative-token ordering checks. Existing dedicated SDK controls
remain separate. Importing a model field does not dispatch it to the SDK or make
`lms load` a suitable persistent server profile.

### Halogen

The current public flag reference documents 132 environment settings read at startup.
This is a useful restart-oriented surface, including drafter/cache behavior. The
repository is public documentation/tooling rather than the engine implementation;
documented claims need running-build evidence. Source: [FLAGS](https://github.com/peonist-ai/halogen-flash-server/blob/11cb6e9d93cc7cae186a5b070283c7b0ebd13364/docs/FLAGS.md).

Implemented: those names replace overlapping legacy definitions in the merged
catalog. Cataloged environment updates and full launch arrays use owned restart.
Request-only authorization remains separate from lifecycle ownership. This does
not imply a Halogen installer/deployment provider or verified numerical behavior.

### vLLM

CLI, YAML, environment declarations and typed request classes expose different
surfaces. Nested JSON argument syntax is richer than simple repeated flags.
Optional `/server_info?config_format=json` is development-mode gated; discovery must
not enable that mode. Sources: [CLI declarations](https://github.com/vllm-project/vllm/blob/09cfb1a6033f453bbb666fe01eb94127b5965b32/vllm/engine/arg_utils.py),
[request classes](https://github.com/vllm-project/vllm/blob/09cfb1a6033f453bbb666fe01eb94127b5965b32/vllm/entrypoints/openai/chat_completion/protocol.py),
[CLI documentation](https://docs.vllm.ai/en/stable/cli/serve/).

Implemented: 269 startup, 329 environment and 69 request definitions. Add the
conditional JSON metadata query, CLI boolean/list shapes, nested request validation
and strict positive GPU-memory fraction. Native sleep/wake, LoRA, cache reset and
other administration endpoints still require explicit operation mappings; their
existence does not confer control permission.

### SGLang

Typed argument records include aliases, explicit CLI names, derived/no-CLI fields
and custom parsers. Resolved server settings and model facts are separate metadata.
Health requests can perform inference, so they are not used as passive discovery.
Sources: [argument helpers](https://github.com/sgl-project/sglang/blob/21ef22b439ad573d7c0ead8cd38dc6b8bfdcb179/python/sglang/srt/arg_groups/arg_utils.py),
[field groups](https://github.com/sgl-project/sglang/tree/21ef22b439ad573d7c0ead8cd38dc6b8bfdcb179/python/sglang/srt/arg_groups/fields),
[sampling rules](https://github.com/sgl-project/sglang/blob/21ef22b439ad573d7c0ead8cd38dc6b8bfdcb179/python/sglang/srt/sampling/sampling_params.py).

Implemented: 557 startup and 954 environment declarations, plus six reviewed request
definitions. No-CLI fields are excluded, custom parsers are unresolved, and selected
sampling/grammar conflicts are checked. The existing metadata probe remains passive.
Large configuration capacity or a model maximum is not labeled active request context.

## Added families

### TabbyAPI

`/.well-known/serviceinfo` identifies the software/repository and declares its API.
Its version is a discovery-protocol version, not an engine build. `/v1/model` reports
the loaded model; admin `/v1/model/load_options` exposes grouped controls, defaults
and bounds. Sources: [core routes](https://github.com/theroyallab/tabbyAPI/blob/220bcaaa04cd3ac13a4fc06eff0e99016e5ecb38/endpoints/core/router.py),
[load request](https://github.com/theroyallab/tabbyAPI/blob/220bcaaa04cd3ac13a4fc06eff0e99016e5ecb38/endpoints/core/types/model.py).

Implemented: passive native identity, exact loaded-model/context projection, bounded
load-option evidence, 48 model definitions and loaded-model token encode/decode.
Admin denial stays unavailable. No auto-load, admin escalation or template-inclusive
token-measurement claim. Model-load/SSE execution needs a separate verified mapping.

### KoboldCpp

KoboldCpp emulates other APIs, including Ollama. Native version/model routes identify
it more reliably than the emulated surface. Configured maximum context is distinct
from active context. Token counting can wake a sleeping model in this source.
Source: [server implementation and argument declarations](https://github.com/LostRuins/koboldcpp/blob/69dedbeb1de423945b7f5f9a8330008bcf330aac/koboldcpp.py).

Implemented: higher-priority native detection, configured-context evidence and 185
startup declarations. No passive token-count call or model-load action is added.
Custom parser syntax can use the reviewed full launch-array fallback on an owned
profile; JSON/config-file rewrites are not guessed.

### Hugging Face TGI

`/info` supplies router identity, model and admission/token ceilings. The chat schema
describes `model` as unused, so it cannot establish model switching. Treat maintenance
status and installed-version compatibility separately from API availability.
Sources: [OpenAPI](https://github.com/huggingface/text-generation-inference/blob/b4adbf2f6e2e721280bd0ea5f91d70f7d033f5ed/docs/openapi.json),
[launcher](https://github.com/huggingface/text-generation-inference/blob/b4adbf2f6e2e721280bd0ea5f91d70f7d033f5ed/launcher/src/main.rs).

Implemented: strict router fingerprint, 19 request declarations and native model-list
fallback when the compatible model route is absent. Authentication failure on model
listing still aborts discovery. Request ceilings stay configured facts; loaded state
and KV allocation remain unknown. Owned startup can use `$argv`.

### MLX-LM

The server documents per-request model/draft/adapters and startup cache/prefill
settings. Quantized KV can have backend/batching and prefill-memory tradeoffs; it is
not automatically a lower peak-memory setting. Legacy and v2 entry points differ.
Sources: [server guide](https://github.com/ml-explore/mlx-lm/blob/bf0446b2820054c4f760439919691738f959928b/mlx_lm/SERVER.md),
[legacy server](https://github.com/ml-explore/mlx-lm/blob/bf0446b2820054c4f760439919691738f959928b/mlx_lm/server.py).

Implemented: an explicitly declared managed-launch adapter with 26 startup settings.
It does not auto-identify a compatible service as MLX. Native identity remains
generic until a reliable fingerprint is implemented. Host model identity cannot be
silently replaced by raw request fields. Apple hardware was not used in qualification.

### LMDeploy

CLI arguments select distinct PyTorch/TurboMind backends and configuration paths.
Backend dataclasses expose additional settings beyond a single CLI. Sources:
[serve CLI](https://github.com/InternLM/lmdeploy/blob/3d6f0bbfceda3095d7959c72d534f9bb385f15ae/lmdeploy/cli/serve.py),
[configuration types](https://github.com/InternLM/lmdeploy/blob/3d6f0bbfceda3095d7959c72d534f9bb385f15ae/lmdeploy/messages.py).

Implemented: explicit managed-launch declaration and 19 CLI definitions. No guessed
native version/fingerprint or automatic backend/config conversion. Full launch
arrays allow owned server syntax beyond imported simple flags.

## Researched families without dedicated native adapters

These are future native controller opportunities. Today they can use compatible
chat, generic request staging and an already-owned local launch recipe where their
deployment permits it. They do not gain automatic detection or native API mutation.

| Family | Useful native surface found | What a dedicated controller must establish |
| --- | --- | --- |
| LocalAI | Runtime settings API distinguishes immediate and restart-needed values; backend monitor/load/shutdown are per-model/backend operations | Admin authority, partial update/precedence, effect readback and backend identity; shutting down a backend is not stopping the whole server |
| Xinference | Asynchronous model reload, supported reload configuration, polling operation IDs, drain timeout and launch-ID stale guards | Correct model/engine instance, 202 polling, ready/error/restored and partial per-replica rollout outcomes; no blind retry of uncertain reload |
| OpenVINO Model Server | Config-file polling and explicit `/v1/config/reload` | Config ownership, per-model outcomes and readiness; schema-wide failure and individual-model failure have different effects |
| TensorRT-LLM | CLI plus YAML extra LLM API options, engine/runtime-specific controls | Exact-version precedence, engine artifacts and worker/process ownership; distributed or managed deployments need their orchestrator |

Primary evidence:
[LocalAI runtime settings](https://localai.io/docs/administration/runtime-settings/),
[LocalAI routes](https://github.com/mudler/LocalAI/blob/cd087078284be57eab60b2fe5c7901d6ea2c133d/core/http/routes/localai.go),
[LocalAI backend monitor](https://github.com/mudler/LocalAI/blob/cd087078284be57eab60b2fe5c7901d6ea2c133d/core/http/endpoints/localai/backend_monitor.go),
[Xinference launch/reload guide](https://github.com/xorbitsai/inference/blob/0265c791f57e12a1b5ddf214876eaa779a547a5e/doc/source/user_guide/launch.rst),
[OpenVINO online configuration](https://github.com/openvinotoolkit/model_server/blob/78bf4b2226a26543f5abbe9ccf319a00947374c4/docs/online_config_changes.md),
[TensorRT-LLM serve command](https://github.com/NVIDIA/TensorRT-LLM/blob/f214e39c99c0e37fe4841eedde7a269619fc4eba/tensorrt_llm/commands/serve.py).

## Can every server be stopped and relaunched?

For a local persistent process Inferint launched, the mechanism can be independent
of the inference server: retain executable/cwd/arguments/environment, verify listener
ownership, archive configuration, stop that process tree, launch the candidate and
verify the same endpoint/model. Failure attempts the archived launch again. This
is the implemented fallback, including generic compatible servers.

An API connection is insufficient for a server started externally. A container,
Windows service, systemd unit, remote host or cluster belongs to another controller.
Killing a visible worker may trigger an immediate supervisor restart with the old
settings. A daemon-starting CLI may exit before the server is ready. Permissions,
the complete recipe, dependencies and persistent model/config paths are also
required. Therefore "possible everywhere" is an architectural target through
controller adapters, not a claim that any connected endpoint can be killed.

| Deployment | Current shared fallback | Additional work |
| --- | --- | --- |
| Running Inferint-owned persistent loopback child | Reviewed argument/environment restart with ownership, resource preflight and rollback | Setting-specific effect readback where available |
| External foreground process | Attach/read supported API; no takeover by port | Explicit import/adoption and re-established ownership |
| Self-daemonizing launcher / desktop daemon | Existing dedicated native controls where mapped | Verified daemon/service controller and reversible launch recipe |
| Docker / systemd / Windows service | No generic lifecycle takeover | Container/service identity, config persistence, permissions and orchestrator API |
| Remote or distributed server | Compatible API and mapped remote operations only | Authorized host agent/SSH/orchestrator with worker/replica reconciliation |

Prefer an implemented native operation when it preserves more state and has reliable
verification. Prefer a persistent direct launch for generic lifecycle control. CLI
is not intrinsically more authoritative than an API; controller ownership and
observable outcomes determine which path is valid.

## Shared validation and verification boundaries

Catalog generation parses inert source declarations; it does not run upstream code.
Python is used only by the developer importer in isolated, no-site mode to parse an
AST. It is not imported into the application or required for shipped runtime use.
The source manifest pins input bytes and full revisions. Runtime never downloads
new schemas or executes arbitrary source-defined validators.

The validator handles supported nested JSON constraints, aliases and reviewed
cross-field rules. Custom Python/Zod validators, hardware/backend-dependent rules,
file existence, vocabulary limits, actual memory demand and quality/performance
remain outside that declarative subset. Unknown constraints remain unresolved;
unknown settings can be staged without acquiring an apply mapping.

Full launch arrays preserve the interpreter/module prefix and known endpoint,
model/config and credential flags. They cannot replace the executable or cwd.
Known resource flags require explicit bounded replacements and feed the existing
resource preflight. Resource feasibility can still be unknown for an unmapped
option; relaunch is not a guarantee against OOM. Native values stay in private
draft/transaction data; activity logs contain names/provenance.

Non-llama/Strata restart verification uses owned endpoint and model metadata rather
than assuming a harmless health endpoint. It does not label unobserved individual
settings as verified. Changing the actual server family/version fails verification.
Prior-state rollback can also fail; recovery-required outcomes remain explicit.

See [apply instructions](NATIVE_SETTINGS_APPLY.md), [catalog maintenance](ADAPTER_MAINTENANCE.md)
and [qualification scope](qualification-0.47.0/REPORT.md).
