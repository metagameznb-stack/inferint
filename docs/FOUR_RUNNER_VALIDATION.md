# Four runner schema skeletons — Inferint 0.4.0

Windows-native validation, 2026-10-29. This is a read-only schema/adaptor milestone, not full coverage of every flag, general compatibility certification, or authority to manage external runner processes.

| Runner | Installed/tested build | Model | Real chat + discovery + approval + data | Context observed |
|---|---|---|---|---|
| llama.cpp | b11960 / commit 8642541b2, CUDA 13.4 | Qwen3.5-4B Q4_K_M + F16 projector | Pass | 8192 per slot, two slots; separate launch total 16384 |
| Strata | Existing engine 0.1.45 / installed source server | Existing Qwen3.8-Flash-Next IQ3_S | Pass, sequential GPU test | 4096 in separate one-slot test config |
| LM Studio | Official llmster 0.0.25+1; runtime 2.41.0 | Existing Qwen3.5-4B via hard links | Pass on CPU | Loaded-instance configuration 4096; model metadata 262144 |
| Ollama | 0.40.12, official portable Windows archive | qwen3.5:0.8b | Pass on GPU | Loaded runtime 4096; model metadata 262144 |

All returned INFERINT_ADAPTER_OK through Inferint's shared streaming Chat Completions client. Explicit reasoning_effort=none keeps these short smoke tests bounded. Thinking-enabled tests initially exhausted the small reply budget without final content; this was not treated as successful chat. This suite tests integration, not model quality or long-context performance.

51 automated tests pass, including schema/type checks, missing/false/zero values, loaded versus downloaded state, model metadata versus instance context, identity fingerprints, unsupported optional endpoints and existing rollback protections. Packaged desktop checks identified all four runners and rendered their dashboard cards with no renderer errors. Screenshots and raw structured reports are in docs/evidence/four-runners. CLI-built schemas are packaged in schemas/runners/*.json.

## Schema and probing contract

Each skeleton has a stable ID/revision, sources, a version policy, typed setting IDs, read sources/provenance, default/range (null when not established), restart scope, qualitative resource state and validation rules. All new skeleton settings are read-only. The pre-existing curated owned-runner transaction editor remains separate.

Runtime selection uses response structure, never port number alone. Strata uses /v1/status.service; llama.cpp uses /props; Ollama uses /api/version plus /api/tags and reads /api/ps and POST /api/show; LM Studio uses typed /api/v1/models records. Optional endpoint errors are recorded as unavailable diagnostics. No probe starts a model, edits configuration or grants process control. Ollama POST /api/show is a documented read-only metadata operation. Per-model detail probes are bounded to eight models per inspection.

Downloaded/available models and loaded instances remain separate. Embedding-only LM Studio records are excluded from chat choices. Native versions are shown only where reported; llmster's application version is known from installation evidence but not fabricated from its API. Unknown versions remain structurally probed and read-only. These are protocol fingerprints, not cryptographic binary attestations.

LM Studio loaded-instance configuration can describe KV GPU offload as enabled even in a CPU run. Configuration rows are explicitly labelled configured values; they do not independently verify backend execution. Model context limits are metadata, not active allocation. A Strata unloaded model's active-context projection remains unknown even if its API still advertises the configured size.

## Installation and resource behavior

Existing Strata and llama.cpp were reused, not silently upgraded. LM Studio's official headless llmster distribution was installed instead of the desktop GUI; it is documented as the same core service, but the desktop GUI was not tested. Its SHA512 was verified via the official fallback checksum URL. Ollama's SHA256 matched its GitHub release digest. Downloads, runtimes, models and lab evidence are on E: under E:/agent/runner-lab. LM Studio's existing user-profile home-pointer now points there, with its original content backed up in the lab docs folder. Small vendor user-profile metadata may remain on C:; no global PATH changes, OS service/startup registrations, drivers, WSL or accounts were installed.

LM Studio CUDA initialization was unusually slow. That attempt was cancelled and the CPU backend completed real inference; CUDA support is not marked validated. The first CPU load took about 35 seconds, and a subsequent cached load took about five seconds. Ollama cold start also required warm-up; its GPU path subsequently passed.

For Strata, the other test models were unloaded and the small llama.cpp server was paused while the existing large model ran. Its original configuration file was left unchanged. The separate lab config uses 4096 context and one slot with MCP extensions disabled. Strata logged low VRAM headroom on that short test; no long-run stability claim is made. After testing, its model was unloaded, llama.cpp was restored unchanged, and a guarded lazy Strata API was started. That API requires 12000 MiB free VRAM before loading the large model, so requests can return 503 while smaller models occupy the GPU. It is intentionally not four simultaneously loaded GPU models.

Native Linux, other runner versions, authenticated native APIs, comprehensive flag coverage, native schema mutation, complex tools/vision on all four and long stress tests remain future validation. Existing curated editing supports only its documented owned Strata/llama.cpp profiles.

## Official research sources

- Strata: https://github.com/Niko1221/Strata/blob/main/docs/AI_REFERENCE.md and https://github.com/Niko1221/Strata/blob/main/docs/DETAILS.md . Current online setup differs from the installed 0.1.45 build; local source/native observation was used to check installed behavior.
- llama.cpp: https://github.com/ggml-org/llama.cpp/blob/b11960/tools/server/README.md
- LM Studio: https://lmstudio.ai/docs/developer/rest/list , https://lmstudio.ai/docs/developer/rest/load , https://lmstudio.ai/docs/developer/core/headless
- Ollama: https://docs.ollama.com/api-reference/show-model-details , https://docs.ollama.com/api/ps , https://docs.ollama.com/api/openai-compatibility
