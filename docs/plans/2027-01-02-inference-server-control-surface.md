# Inference-server control surface — deep research (detect / start / stop / settings)

Research date: **2027-01-02**. Method: source-level verification (line-by-line reads of
upstream sources, pinned revisions noted per family), cross-checked against the existing
control plane in this tree (`src/control/`, `src/runner-adapters/`, `src/deployment/`,
`schemas/runners/*.json`). This document is the input to the control-surface build order in
§6; it supersedes nothing but complements `docs/INFERENCE_SERVER_COVERAGE.md` (catalog
coverage) and `docs/plans/2026-12-28-inference-source-adapters.md` (adapter contract).

Standing safety invariants (from the adapter plan, non-negotiable):

- Never process-control a server Inferint did not start; attach/read-only otherwise.
- Owned-process identity = pid + startedAt + command + args; re-verify before every stop.
- Drain (readiness/idle gates + in-flight busy gate) before disruptive operations.
- Verify effects after apply; restore the checkpoint and enter recovery-required on rollback failure.
- **Never process-control the resident lifeline** (e.g. `tessera-ornith` on `:8084` on the
  dev box). Detection may observe it; control must refuse it.

---

## 1. Detection matrix (passive fingerprints)

Detection = prove identity from the running server's own responses, never from a port alone.
Ports below are defaults/conventions, not identity.

| Family | Typical port | Fingerprint probe(s) | Ground truth for identity |
|---|---|---|---|
| llama.cpp (`llama-server`) | 8080 | `GET /props` → `default_generation_settings` + `build_info`; `GET /slots`; `GET /health`; `GET /metrics`; `GET /v1/models`; router mode: `GET /models` | `/props.build_info`, `/props.model_path`; owned: `/proc/<pid>/cmdline` |
| Strata | 8080 | `GET /v1/status` → `service=="strata"`; `GET /config` (when strata); `GET /health` (`loaded`); `GET /props` (`is_sleeping`); `GET /status`, `GET /slots` | `/v1/status.engine`, `/v1/status.model`; owned: process recipe |
| Ollama | 11434 | `GET /api/version` → `version`; `GET /api/tags` → `models[]`; `GET /api/ps` → running models; `POST /api/show` | `/api/version.version`; owned: `ollama serve` process |
| LM Studio | 1234 | `GET /api/v1/models` → typed records (`key`, `type`, `loaded_instances[]`); legacy `GET /api/v0/models` (`state`, `max_context_length`) | `loaded_instances[].config`; owned: `lms` daemon/app process |
| Halogen | 8731 (API), 8730 (engine, unpublished) | `GET /health` (open) → `version.api`+`version.engine`, `checkpoint_format` ∈ {hgn,gguf}, `cache_counters=="/cache"`, `drafters_available` incl. `serial`+`mtp`, `engine.responds` | `/health.model`, `/health.status`; owned: container |
| vLLM | 8000 | `GET /version`, `GET /health`, `GET /health_generate`, `GET /metrics` (`vllm:*` gauges), `GET /v1/models`, `GET /load` (⚠ server **load metrics**, not model loading) | `/version.version`, `/server_info` (dev mode); owned: `vllm serve` process |
| SGLang | 30000 | `GET /ready`, `GET /health`, `GET /health_generate`, `GET /server_info` (version, internal_states), `GET /model_info`, `GET /v1/models` | `/server_info.version`, `/model_info`; owned: `sglang.launch_server` process |
| loom-serve (ROCm/IREE) | configured | `GET /v1/status` + `GET /v1/models` → entries carry a `loom` block (`registration`/device/pool/kind) + `context_length`. **No `/health`** — probing it misjudges the server | `/proc/<pid>/cmdline` argv (source-defined models); `/v1/status` cross-check |
| TGI (frozen) | 80 | `GET /info` → `router=="text-generation-router"`, `version`, `model_id`, `max_total_tokens`, `max_input_tokens` | `/info.model_id` |
| TabbyAPI | 8000 | `GET /.well-known/serviceinfo` → `software.name=="TabbyAPI"`, repository, `api.openai.relative_url` | serviceinfo |
| KoboldCpp | 5001 | `GET /api/extra/version` → `result=="KoboldCpp"`; `GET /api/v1/model`; `GET /api/extra/true_max_context_length` | version result |
| llama-swap (manager) | 8080 | `GET /health` → `"OK"`; `GET /running` → managed model servers | config file + `/running` |

Rules already enforced in this tree: fingerprint precedence (`priority`), `when:` guards so
one probe set never cross-identifies (e.g. the Halogen `/health` probe only fires on
llama-shaped servers without SGLang metadata), and unknown stays unknown.

---

## 2. Per-family deep dive

Legend for settings tables: **LIVE** = applies without restart (per request/instance);
**RESTART** = launch flag, needs verified process restart; **CONFIG** = file/env, needs
restart; **N/A** = server does not expose it.

### 2.1 llama.cpp (`llama-server`)

Sources: `ggml-org/llama.cpp` `tools/server/README.md` @ main (fetched 2027-01-02);
this tree pins build **b11960** (`schemas/generated/`, version check `/^b11960(?:-|$)/`).

**Detect** — see §1. `/props` exposes `default_generation_settings` (incl. `n_ctx`, samplers),
`build_info`, `model_path`, `modalities`, `total_slots`, `n_vocab` per model, `media_marker`,
`voices`. `/slots` exposes per-slot `is_processing`, `n_prompt_tokens`, `n_ctx`.

**Start/stop**

- Single-model mode: owned process. Spawn `llama-server` with staged argv; stop = SIGTERM →
  timeout → SIGKILL (Windows `taskkill /PID /T /F`); endpoint-release poll before relaunch.
  This is the existing `native-drivers.cjs` cpp driver (`actions:['reload']`).
- **Router / service-sock mode (current master)** — `llama-server --service-sock PATH` (no
  model) or `--models-dir`/`--models-preset` (INI)/`--models-autoload`/`--models-max`/
  `--models-memory-margin`:
  - `POST /service/spawn` — start a model **with its own arguments** (per-model flags!), return its name.
  - `GET /service/status` — PID, address, socket path, build, running models.
  - `GET /service/logs?model=NAME[&follow=1][&lease=1]` — recent/streamed output; lease
    unloads the model when the last leased stream disconnects.
  - `POST /service/stop` — stop the router **and all its models**.
  - `POST /models/load` `{model}` — load by name (`?autoload=true|false` per request).
  - `POST /models/unload` `{model}` — by default responds once unload is *requested*;
    **`?wait=1` responds once the process has exited** (needed before a load that would hit
    `--models-max`).
  - `DELETE /models` — cancel a download and drop partial files.
  - `GET /models/sse` — real-time events incl. `model_memory` measurements.
  - `--sleep-idle-seconds N` — server sleeps after idleness; `GET /props` reports sleeping
    (`is_sleeping`); a later request wakes/reloads it.
- ⚠ **Flag drift — probed 2027-01-02**: the pinned b11960 (build 11960, commit
  8642541b2) **does** expose router mode over TCP: `--models-dir`/`--models-preset`/
  `--models-max`/`--models-autoload`/`--sleep-idle-seconds` are in its `--help`, and a
  scratch-port probe (empty models dir, port 18099, killed by PID, no strays) confirmed
  live routes: `GET /props` → `{"role":"router","max_instances":4,"models_autoload":true}`,
  `GET /models` → per-model status/args, `POST /models/load` → proper 404 for unknown
  models, `POST /models/unload` → proper 400 "model is not found". What remains main-only
  on b11960: `--service-sock` (the UNIX-socket service API: `/service/spawn|status|stop|logs`).
  Still feature-probe any router route before relying on it; the single-model b11960 path
  remains the qualified default.

**Settings** (all RESTART unless noted; written by rewriting staged argv, then verified restart)

| Control | Flag | Notes |
|---|---|---|
| Context length | `--ctx-size` / `-c` | per-slot context; total = ctx × slots |
| Concurrency (slots) | `--parallel` / `-np` | `/props.total_slots` verifies |
| KV quantization | `--cache-type-k` / `-ctk`, `--cache-type-v` / `-ctv` | b11960 qualified set: `f16`, `q8_0`, `q4_0` (driver gates formats by build); master adds more llama.cpp cache types |
| Flash attention | `--flash-attn` / `-fa` `on\|off\|auto` | observed flag; runtime activation unverified (stated in readback) |
| KV GPU offload | `--kv-offload` / `-kvo`, `--no-kv-offload` / `-nkvo` | placement not independently verified |
| CPU threads | `--threads` / `-t` | |
| GPU layers / device | `--n-gpu-layers` / `-ngl`, `--device`, `--main-gpu`, `--tensor-split` | |
| Batch | `--batch-size` / `-b`, `--ubatch-size` / `-ub` | |
| Session/KV cache to disk | `--slot-save-path` | inferint caches to a private dir; observed |
| Sleep on idle | `--sleep-idle-seconds` | router mode |
| Models dir/preset | `--models-dir`, `--models-preset`, `--models-autoload`, `--models-max`, `--models-memory-margin` | router mode |
| Live global props | `POST /props` | **exists but "Options: None yet"** upstream (gated by `--props`); no live setting changes on main |

**Model swap** — router mode: `POST /models/load`/`/models/unload?wait=1` (live, no router
restart) or `POST /service/spawn` (per-model args). Single-model mode: stop + relaunch with
new `-m`. Download/cancel: router `DELETE /models`, progress via `/models/sse`.

**Everyday-user controls**: context, slots, threads, KV format, flash attention, KV offload,
model pick (router), stop/start (owned), sleep-idle. Already implemented in this tree for the
b11960 single-model path (see `RUNNER_CONTROL.md`); router mode is the gap/opportunity.

### 2.2 Ollama

Sources: `ollama/ollama` @ main (fetched 2027-01-02): `envconfig/config.go`,
`server/routes.go`, `cmd/cmd.go`, `llm/llama_server.go`.

**Detect** — see §1. `/api/ps` → running models with `name`, `context_length`, `size`,
`size_vram`, `expires_at`. `POST /api/show` → model_info, capabilities, quantization, parameters.

**Start/stop**

- Server: `ollama serve` (alias `ollama start`) foreground; desktop app / systemd unit on
  Linux; tray app on Windows. Inferint owns `ollama serve` where it started it
  (`src/deployment/adapters/ollama.cjs`); otherwise attach-only.
- Model: **`ollama stop MODEL`** (CLI `StopHandler`). HTTP equivalent — there is **no
  `/api/unload` or `/api/load` route**; unloading is `POST /api/generate` with **empty prompt
  + `keep_alive: 0`** → `DoneReason:"unload"` (verified `server/routes.go` GenerateHandler and
  ChatHandler paths). Loading is **implicit on the next request** (or `ollama run`).
  This tree's ollama driver already uses the `keep_alive:0` path.
- Server stop (owned process): SIGTERM/taskkill like other owned processes.

**Settings** — server config is **env-only, read at server start** (`envconfig/config.go`;
full verified list):

| Control | Env | Notes |
|---|---|---|
| Context length | `OLLAMA_CONTEXT_LENGTH` | default 4k/32k/256k by VRAM; per-request `num_ctx` remains LIVE |
| KV quantization | `OLLAMA_KV_CACHE_TYPE` | default `f16`; `q8_0`/`q4_0` passed through to llama-server as `--cache-type-k/-v` (verified `llm/llama_server.go`) |
| Flash attention | `OLLAMA_FLASH_ATTENTION` | bool; passed as `--flash-attn on/off/auto` |
| Concurrency | `OLLAMA_NUM_PARALLEL` | 0 = backend default; passed to runner |
| Max loaded models | `OLLAMA_MAX_LOADED_MODELS` | 0 = default |
| Max queue | `OLLAMA_MAX_QUEUE` | default 512 |
| Keep alive | `OLLAMA_KEEP_ALIVE` | default unload timeout |
| Model dir | `OLLAMA_MODELS` | |
| Host/port | `OLLAMA_HOST` | |
| GPU overhead | `OLLAMA_GPU_OVERHEAD` | bytes reserved per GPU |
| Spread across GPUs | `OLLAMA_SCHED_SPREAD` | bool |
| Vulkan / iGPU | `OLLAMA_VULKAN`, `OLLAMA_IGPU_ENABLE` | discovery toggles |
| Load timeout | `OLLAMA_LOAD_TIMEOUT` | |
| Cloud off | `OLLAMA_NO_CLOUD` | |
| Auth / origins | `OLLAMA_AUTH`, `OLLAMA_ORIGINS` | |
| Runner lib | `OLLAMA_LLM_LIBRARY` | |
| Auto-fit | `LLAMA_ARG_FIT`, `LLAMA_ARG_FIT_TARGET` | llama.cpp fit passthrough |
| MLX KV disk cache | `OLLAMA_KV_CACHE_DIR`, `OLLAMA_KV_CACHE_DISK_SIZE`, `OLLAMA_KV_CACHE_DISK_TTL`, `OLLAMA_KV_CACHE_POLICY` | macOS/MLX conversation cache (new) |

All of the above: **CONFIG/RESTART** — change = rewrite env for the owned `ollama serve`
(systemd drop-in / tray relaunch), verified restart. Per-request `options` (`num_ctx`,
sampling) remain LIVE and are the existing request-override channel.

**Model swap** — implicit: next request names the model (loads it); `ollama stop` /
`keep_alive:0` unloads; `POST /api/pull` downloads, `/api/copy`, `/api/delete`, `/api/create`
(Modelfile). `OLLAMA_MAX_LOADED_MODELS` bounds residency.

**Everyday-user controls**: model pick + pull/delete (live-ish), context (RESTART via env),
KV type (RESTART), parallel (RESTART), keep-alive (RESTART), start/stop server (owned).
Current tree: model unload/load LIVE; server settings **read-only in this slice** — the gap.

### 2.3 LM Studio

Sources: `lmstudio.ai/docs/developer/rest` (+ `/load`, `/unload`, `/list`, `/download`),
`llms-full.txt`; `lmstudio-js` `LLMLoadModelConfig.ts` (schema verified).

**Detect** — see §1. v1 API (≥0.4.0) is the recommended surface; v0 remains for legacy
(`state: loaded|not-loaded`, `max_context_length`, `quantization`).

**Start/stop**

- Daemon/server: `lms server start|stop|status`, `lms daemon` (headless), desktop app.
  Owned-process control where Inferint started it (`src/deployment/adapters/lmstudio.cjs`).
- Model instance: **LIVE** `POST /api/v1/models/unload` `{instance_id}` and
  `POST /api/v1/models/load` `{model, ...loadConfig, echo_load_config:true}` →
  `{instance_id, load_time_seconds, status, load_config}`. This tree's lm driver implements
  exactly this (unload/load actions; daemon stays running).

**Settings — load-time config (LIVE per instance; no server restart)**
from `LLMLoadModelConfig.ts` (verified):

| Control | Field | Notes |
|---|---|---|
| Context length | `context_length` | required before loading an unconfigured instance (driver enforces) |
| Eval batch | `eval_batch_size` | |
| Flash attention | `flash_attention` | bool |
| KV GPU offload | `offload_kv_cache_to_gpu` | bool |
| KV quantization | `kvCacheQuantizationType` | llama.cpp engine: `f32,f16,q8_0,q4_0,q4_1,iq4_nl,q5_0,q5_1`; MLX engine: `bits` 2–8 + `groupSize` 32/64/128 + `quantizedStart` |
| Concurrency | `parallel` | read by this tree's schema from `loaded_instances[].config.parallel` |
| GPU split | `gpu.{ratio, numCpuExpertLayersRatio, mainGpu, splitStrategy(evenly\|favorMainGpu), disabledGpus}` | MoE expert offload |
| Speculative decoding | `speculativeDraftMtp`, `speculativeDraftSimple`, `speculativeDraftModel`, `speculativeDraftMaxTokens`, `speculativeDraftMinTokens`, `speculativeDraftMinContinueProbability` | |
| Auto-load/TTL | `autoLoad`, `ttl`, `identifier` | |
| Expert count | `num_experts` | |

**Model swap** — LIVE: unload current instance, load next (different `model` key). Download:
`POST /api/v1/models/download` + `GET /api/v1/models/download/status`; `lms get`.

**Everyday-user controls**: instance context, eval batch, flash attention, KV offload, KV
quant, parallel, GPU split, spec-decode — all LIVE via load/unload. Current tree exposes
context/eval-batch/flash-attn/KV-offload; **KV quant + parallel + GPU split + spec-decode are
the near-term gap** (schema reads them; drivers don't write them yet).

### 2.4 Strata

Sources: `Niko1221/Strata` `docs/DETAILS.md` @ pinned `8db8753d55850a1e36cf61db19faf8f08fa90f30`.

**Detect** — see §1. `/v1/status` is the rich one: `service`, `loaded`, `auto_load`, `engine`,
`model`, `context.native`, `concurrency.{serving,requested}`, `activity.in_flight`,
`vision.available`, `vram.elastic`. `/props` adds model properties + `is_sleeping`.
`/status`, `/slots` (llama.cpp-shaped: `n_ctx`, `n_prompt_tokens`, one entry per `--batch`
slot). `/config` served when `service=="strata"`.

**Start/stop**

- App: `strata launch` (terminal), desktop app, Windows Task Scheduler autostart.
- Engine vs server: **unloading ends the engine process** (VRAM/RAM return at once); the HTTP
  API server stays running. Loading again takes seconds from the OS file cache.
- Live engine control: `POST /load`, `POST /unload` — `Content-Type: application/json`
  required; **409 while a request is active or queued**; `?wait=1` waits for the running turn
  (up to 300 s), `?wait=<seconds>` explicit. JSON control aliases `POST /v1/load`,
  `/v1/unload` additionally require the API key, JSON, and no foreign browser Origin.
  This tree's strata driver uses `/v1/load` + `/v1/unload` with `/v1/status` verification.
- Lazy start: `--lazy` / `"lazy_load": true` — API up without engine; first request or
  `POST /load` loads it (honors `before_load`, `min_free_vram_mib`).
- Elastic VRAM (opt-in `"vram_elastic": true`): `POST /v1/vram {"reserve_mib": N|null|0}`
  shrinks/regrows the expert cache between requests (freed segments compute on CPU).
- MCP server (`terminal/tools/strata_mcp.py`): tools for status, model list, install, start,
  stop, logs, speed test, connection settings — an assistant-facing control plane; it only
  ends processes it started itself. Inferint should use the HTTP API directly, not shell out.

**Settings** — `strata-<model>.json`: config keys outside `"args"` + engine/server flags in
`"args"`. **All CONFIG/RESTART** ("change a setting by editing the file and restarting");
setup rewrites the file keeping unmanaged keys; `.bak` retained.

| Control | Where | Notes |
|---|---|---|
| Context | `--max-context` (args) | runtime readback `/v1/status.context.native` |
| KV quantization | `--kv int8\|q4_0\|k8v4` (args) | `q4_0` = Hadamard-rotated 4-bit (~4% faster @128K, ppl +8–12%); `k8v4` = keys 8-bit/values rotated 4-bit (−23% KV memory) |
| KV streaming | `--kv-streaming on\|off\|auto` | KV in RAM, hot part in VRAM (`--kv-resident`); never under WSL |
| KV grow | `--kv-grow` (`STRATA_KV_GROW=1`) | VRAM only for reached cells; needs 1 GPU + expert profile |
| Concurrency | `"parallel"` (config key, default 1) | batch slots; `/v1/status.concurrency.{serving,requested}` |
| Batch slots | `--batch` (args) | one `/slots` entry per slot |
| Speculative / MTP | `--spec N`, `--mtp-window`, `--spec-min-p` | |
| Idle unload | `--idle-unload 600` / `"idle_unload_s"` | auto-unload after idleness |
| Min free VRAM | `--min-free-vram-mib` | 503 "GPU in use" instead of OOM |
| Before-load hook | `--before-load "cmd"` | e.g. unload another server's model first |
| Expert profile | `"expert_profile_save": "file.bin"` | keep learned expert order across restarts |
| Sampling defaults | `"sampling": {...}` | per-model defaults for requests that omit fields |
| Reasoning | `"reasoning_effort"`, `"reasoning_budget_tokens"`, loop recovery | |
| Aliases | `"aliases"` | extra `/v1/models` names |
| Network | `"host"`, `"api_key(s)"`, `"cors_origins"`, `"allowed_hosts"` | not editable in About tab |

**Model swap** — one model per `strata-<model>.json`; swap = different config file + restart,
or `before_load` hook to free the other first. Engine unload/load is LIVE for the same model.

**Everyday-user controls**: engine unload/load (LIVE, implemented), context/KV/parallel/
idle-unload (CONFIG/RESTART — currently read-only in this tree; gap), elastic VRAM reserve
(LIVE, opt-in), sampling/reasoning defaults (CONFIG).

### 2.5 Halogen

Sources: `peonist-ai/halogen-flash-server` `docs/configuration.md` + `docs/FLAGS.md` @
pinned `8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c`.

**Detect** — see §1. `/health` is open (no auth) and rich: `version.{api,engine,match}`,
`checkpoint_format`, `cache_counters`, `drafters_available`, `engine.responds`, `status`,
`model`, `slot_ctx`, `kv_pool_positions`, `kv_cache` (`bf16`|`int8`), `composable_context`,
`server_defaults`, `reasoning_effort_default`, `max_tokens_default`, `end_of_turn_guard`,
`chat_template`.

**Start/stop** — **container lifecycle** (docker/podman): `run` with `-e HALOGEN_*` and
`-p 8731:8731` (API only; engine port 8730 unpublished, no auth). Stop = container stop.
No HTTP lifecycle endpoints. This tree: read-only adapter + request-driver control;
**container start/stop is a gap** (declare-managed launch, then owned-process/container control).

**Settings — env-only, read once at startup (all RESTART)**; verified FLAGS.md list:

| Control | Env | Notes |
|---|---|---|
| Context (per-request cap) | `HALOGEN_CTX` (default 262144) | bounds a request, not an allocation |
| KV memory (the real knob) | `HALOGEN_KV_POOL_POSITIONS` (default 2×CTX, cap 1,048,576, ×256 rounding) | ~29.5 KiB/position; server auto-lowers if it won't fit |
| KV precision | `HALOGEN_KV8` (opt-in `1`) | 8-bit KV ≈ halves memory; NUMERIC (answers close, not byte-identical); incompatible with `HALOGEN_COMPOSABLE_CONTEXT=1`; `/health` reports `kv_cache` |
| Concurrency | `HALOGEN_KV_SLOTS` (default 4) | ~115 MB/slot; 8–16 measured +3–29% total throughput |
| Checkpoint / model | `HALOGEN_CHECKPOINT`, `HALOGEN_DOWNLOAD`, `HALOGEN_MTP_HEAD`, `HALOGEN_CK_OVERLAY` | GGUF accepted since 0.7.0 (repacked at startup) |
| Max tokens | `HALOGEN_MAX_TOKENS_CAP` (65536), `HALOGEN_MAX_TOKENS_DEFAULT` | 400 above cap, never silent truncation |
| Sampling defaults | `HALOGEN_TEMPERATURE`, `TOP_P`, `TOP_K`, `MIN_P`, `PRESENCE_PENALTY`, `FREQUENCY_PENALTY`, `REPETITION_PENALTY` | request-sent values always win |
| Reasoning/thinking | `HALOGEN_REASONING_EFFORT`, `HALOGEN_ENABLE_THINKING`, `HALOGEN_MAX_THINKING_TOKENS`, budgets/messages/answer-room | |
| Spec decode | `HALOGEN_MTP_DEPTH`, `HALOGEN_MTP_GATE_P`, `HALOGEN_SAMPLED_DEPTH`, `HALOGEN_SAMPLED_GATE` | output identical (greedy) at any depth |
| API | `HALOGEN_API_PORT`, `HALOGEN_API_KEY(_FILE)`, `HALOGEN_BIND`, `HALOGEN_MODEL_ID` | key on all routes except `/health` |
| Queue/conn | `HALOGEN_QUEUE_TIMEOUT`, `HALOGEN_KEEPALIVE_TIMEOUT`, `HALOGEN_SSE_KEEPALIVE_S`, `HALOGEN_RETRY_GRACE_S` | |

**Model swap** — restart with a different `HALOGEN_CHECKPOINT` (one model per container).

**Everyday-user controls**: context, KV pool, KV8, slots, checkpoint pick, sampling defaults —
all container-env RESTART. Current tree: read-only observation + two staged env keys
(`HALOGEN_CTX`, `HALOGEN_KV_POOL_POSITIONS`); the rest of the env catalog
(`schemas/generated/halogen-environment.json`) is discovery-only.

### 2.6 loom-serve (ROCm/IREE)

Sources: this tree's `src/control/loom-driver.cjs` (research-grounded against
`ROCm/hrx-system`, `ROCm/hrx-loom-library`); resident lifeline on dev box `:8084` —
**observe-only, never control**.

**Detect** — argv is ground truth (`/proc/<pid>/cmdline`); `/v1/status` + `/v1/models`
cross-check runtime identity (model id, `context_length`, `loom.registration` block).
**No `/health`** — do not probe it as a readiness gate; `/v1/status` is the gate.

**Start/stop** — owned process only: `loom-serve --model=<card.json> --preset=<name>
--device=<uri> --pool_backing=fixed|elastic --memory_bytes=<size> --listen=<host:port>
--heartbeat_ms=<n>`. Safe reload = drain → stop → relaunch staged argv → health-gate on
`/v1/status` → verify readback → rollback. No in-flight gauge: drain is readiness-gated and
the ControlService busy gate is the in-flight safety net (stated in scope).

**Settings** — launch flags only (CONFIG/RESTART); no live-reload endpoint exists.

**Model swap** — restart with a different `--model` card. Source-defined models.

### 2.7 vLLM

Sources: `vllm-project/vllm` @ main (fetched 2027-01-02):
`vllm/entrypoints/serve/instrumentator/{basic,health,metrics}.py`,
`serve/dev/{sleep,cache,server_info}/api_router.py`, `vllm/config/cache.py`, `vllm/envs.py`,
`launchers/api_server/routers.py`.

**Detect** — see §1. ⚠ `GET /load` returns **server load metrics** (`server_load`), not model
loading — naming trap. `/metrics` carries `vllm:num_requests_running` etc. (drain gauge).

**Start/stop** — owned process (`vllm serve <model> <flags>`); stop = SIGTERM/taskkill;
drain via `/health_generate` + `/metrics` running-requests gauge. Implemented in
`src/control/vllm-driver.cjs` (fixture-tested pure helpers).

**Settings — launch flags only (RESTART)**; no live config endpoint:

| Control | Flag | Notes |
|---|---|---|
| Context | `--max-model-len` | |
| Concurrency | `--max-num-seqs` | |
| KV quantization | `--kv-cache-dtype` | `auto`, `fp8`, `fp8_e4m3`, `fp8_e5m2`, … (registered handlers, `config/cache.py`) |
| KV bytes | `--kv-cache-memory-bytes` | alternative to utilization |
| Memory fraction | `--gpu-memory-utilization` (0–1, default ~0.9/0.92) | device-neutral alias |
| Batched tokens | `--max-num-batched-tokens` | |
| Prefix cache / chunked prefill | `--enable-prefix-caching`, `--enable-chunked-prefill` | |
| Swap space | `--swap-space` | |
| Model name(s) | `--served-model-name`, `--model`, `--tensor-parallel-size`, `--dtype`, `--quantization` | |

**Dev-mode only (VLLM_SERVER_DEV_MODE=1, upstream prints a SECURITY WARNING — not for
production control)**: `POST /sleep`, `POST /wake_up`, `GET /is_sleeping`,
`POST /release_kv_cache_memory`, `POST /reset_prefix_cache`, `POST /reset_mm_cache`,
`POST /reset_encoder_cache`, `GET /server_info`. Sleep/wake offloads weights (memory relief),
**not** a config-change channel. Treat as debug-only; do not build user controls on it.

**Model swap** — restart with a different `--model`.

**Everyday-user controls**: context, max-num-seqs, KV dtype, memory fraction — RESTART via
staged argv (driver exists; editable-settings surface is the gap).

### 2.8 SGLang

Sources: `sgl-project/sglang` @ main (fetched 2027-01-02):
`python/sglang/srt/managers/http_server.py`, `managers/io_struct.py`, `server_args.py`.

**Detect** — see §1. `/server_info` → version, `internal_states` per DP, `startup_time`;
`/model_info` → model metadata; `/ready`, `/health`, `/health_generate` gates.

**Start/stop** — owned process (`python -m sglang.launch_server` / `sglang serve`); generic
driver in `src/control/generic-driver.cjs` (readiness-gated drain + idle gauge).

**Settings — launch flags (RESTART)**: `--model-path`, `--context-length`,
`--max-running-requests`, `--mem-fraction-static` (0–1), `--kv-cache-dtype`
(`auto`, `fp8_e5m2`, `fp8_e4m3`, `bf16`, `fp4_e2m1`), `--max-total-tokens`, `--tp`,
`--schedule-conservativeness`, `--chunked-prefill-size`, `--cuda-graph-max-bs`,
`--disable-radix-cache`.

**Live control (unique)**: `POST|PUT /set_internal_state` `{server_args:{<numeric knob>: value}}`
— **admin API key required** (`SGLANG_ADMIN_API_KEY`); io_struct comment: "Only numeric
scheduler knobs are accepted; `None` resets a knob that takes it, such as
`max_running_requests_cap`". Verified example: `{"server_args": {"max_running_requests_cap": 32}}`.
This is a **LIVE concurrency-cap knob** — the only one among the restart-config families.
Other LIVE ops: `/flush_cache`, `/pause_generation`, `/continue_generation`,
`/abort_request`, `/load_lora_adapter`, `/unload_lora_adapter`, `/update_weights_from_disk`,
`/begin_weight_update`+`/end_weight_update`, `/checkpoint/{prepare,restore,status}`.

**Model swap** — restart with `--model-path`; LoRA adapters are live-loadable.

**Everyday-user controls**: context/KV/mem/parallel (RESTART), **live concurrency cap**
(set_internal_state, admin key), flush/pause/abort (LIVE ops), LoRA swap (LIVE).

### 2.9 TGI (frozen)

`huggingface/text-generation-inference` is archived/frozen (2026). Detect via `/info`
(`router=="text-generation-router"`). Launch flags only; no live config. Keep as
discover/frozen-family support; no new control work.

### 2.10 llama-swap (manager pattern, reference)

`mostlygeek/llama-swap`: YAML per-model `cmd` with `${PORT}`, `checkEndpoint` health,
SIGTERM→timeout→SIGKILL, staged config via `-validate`, stop-the-world reload, TTL
auto-unload, auto model swap on request (model extracted → right server loaded).
API: `GET /health` (`"OK"`), `/running`, `POST /api/models/unload[/:model_id]`,
`/api/models/pause|resume`, `/api/profiles`, `PUT /api/profiles/active`, `/logs`, `/metrics`,
`/ui`. Inferint's owned-process supervisor already implements this pattern natively;
llama-swap remains useful as (a) a detectable family and (b) a pattern reference for
stop-the-world reload safety.

---

## 3. The everyday-user control matrix (what Mike asked for)

Per server: **C**tx = context length, **KV** = KV quantization, **CON** = concurrency,
**S/S** = start/stop, **SWAP** = model swap. L = live, R = restart, ENV = env/config restart,
F = flag drift (feature-probe first), — = not exposed.

| Server | Ctx | KV quant | Concurrency | Start/Stop | Model swap |
|---|---|---|---|---|---|
| llama.cpp (owned) | R `--ctx-size` | R `--cache-type-k/v` (b11960: f16/q8_0/q4_0) | R `--parallel` | R owned process (SIGTERM→KILL) | R relaunch; **L via router** `/models/load|unload?wait=1`, `/service/spawn|stop` (master, F) |
| Ollama | ENV `OLLAMA_CONTEXT_LENGTH` (per-req `num_ctx` L) | ENV `OLLAMA_KV_CACHE_TYPE` (f16/q8_0/q4_0) | ENV `OLLAMA_NUM_PARALLEL` | owned `ollama serve`; model stop L (`keep_alive:0`) | L implicit on request; `ollama stop`; pull/copy/delete LIVE |
| LM Studio | **L** load `context_length` | **L** load `kvCacheQuantizationType` (llama f32…q5_1; MLX bits/groups) | **L** load `parallel` | `lms server start/stop`; daemon/app | **L** `/api/v1/models/load|unload` (instance_id) |
| Strata | R config `--max-context` | R config `--kv int8\|q4_0\|k8v4` | R config `"parallel"` | app/launch; **engine unload/load L** (`POST /load|/unload`, 409 busy, `?wait=1`) | R config file (+`before_load` hook) |
| Halogen | R env `HALOGEN_CTX` | R env `HALOGEN_KV8` (+ pool `HALOGEN_KV_POOL_POSITIONS`) | R env `HALOGEN_KV_SLOTS` | container run/stop | R `HALOGEN_CHECKPOINT` |
| loom-serve | R `--model` card | — (IREE) | — | owned process (drain→relaunch) | R `--model` |
| vLLM | R `--max-model-len` | R `--kv-cache-dtype` | R `--max-num-seqs` | owned `vllm serve` | R `--model` |
| SGLang | R `--context-length` | R `--kv-cache-dtype` | R `--max-running-requests`; **L `/set_internal_state` cap** (admin key) | owned launch_server | R `--model-path`; LoRA L |
| TGI (frozen) | R flags | R flags | R flags | owned/attach | R flags |

Cross-cutting LIVE channels that are **not** server config (keep separate in UI):
per-request sampling (`temperature`, `top_p`, `max_tokens` — already shipped as request
overrides), per-request `num_ctx` on Ollama, Strata/Halogen per-request reasoning budgets.

---

## 4. Settings-change mechanics taxonomy

1. **LIVE per-request** — sampling, `num_ctx`, reasoning budgets. No server mutation; applies
   to the next request only. (Shipped: `schemas/control-settings.json`.)
2. **LIVE per-instance** — LM Studio load/unload with full config; Strata engine
   unload/load; SGLang `set_internal_state` numeric caps; llama.cpp router load/unload (F).
   Verify by re-reading instance/status; KV is rebuilt (state loss stated).
3. **RESTART (argv)** — rewrite staged argv (identity-safe), drain, stop, relaunch,
   health-gate, verify readback, rollback. (Shipped: cpp/loom/vllm/generic drivers.)
4. **RESTART (env/config file)** — Ollama env (systemd drop-in/tray), Halogen container env,
   Strata JSON keys, vLLM/SGLang launch flags. Checkpoint the file; restore on failure.
   (Shipped for Strata deployment adapter; Ollama/Halogen env-write is the gap.)
5. **Dev/debug only** — vLLM `VLLM_SERVER_DEV_MODE` routes (sleep/wake/cache resets).
   Not a user control surface; detect-and-warn at most.

---

## 5. Gap analysis vs the current tree (0.54.x)

Already shipped (verified in tree):

- Detection: 12+ families with fingerprints, probe guards, priority precedence
  (`src/runner-adapters/`, `schemas/runners/*.json`, `schemas/generated/*`).
- Control transactions: enable/sync/preview/apply/restore/reconcile with disk checkpoints,
  5-minute preview expiry, recovery-required on rollback failure (`src/control/service.cjs`).
- Owned-process safety: pid+startedAt+command+args identity, SIGTERM/taskkill,
  endpoint-release poll, health-gated relaunch (`src/control/owned-process.cjs`).
- Drivers: llama.cpp reload (ctx/slots/threads/KV-format/flash-attn/KV-offload/session-cache),
  LM Studio instance unload/load (+config echo), Ollama model unload/load (`keep_alive:0`),
  Strata engine unload/load (`/v1/load|/v1/unload`), loom owned-process, vLLM owned-process
  (drain-gated), generic SGLang/TGI/OpenAI, Halogen read-only + request driver.
- Deployment/setup adapters: llama.cpp, LM Studio, Ollama, Strata.

Gaps ranked by user value:

1. **Ollama server settings (env)** — context/KV-type/parallel/keep-alive are read-only
   today; users expect to change them. Needs env-write path (owned `ollama serve` restart,
   systemd drop-in awareness) + verification via `/api/ps` + `/api/show` readback.
2. **LM Studio full load-config** — KV quantization, `parallel`, GPU split, spec-decode are
   read by schemas but not writable; the LIVE load/unload path already exists — extend
   `defs` + verify.
3. **Strata config editing** — `--max-context`, `--kv`, `"parallel"`, `idle_unload_s` via the
   existing config-file checkpoint/restore machinery (About-tab subset is the precedent).
4. **llama.cpp router mode** — live model load/unload/spawn/stop + sleep-idle; feature-probe
   gate (b11960 vs main drift), then a model-aware controller instead of 1-process-1-model.
5. **SGLang live concurrency cap** — `set_internal_state` with admin-key handling.
6. **Halogen container lifecycle + env catalog writes** — managed launch, then env-staged
   restarts; KV8/slots/CTX as first-class controls.
7. **vLLM editable settings** — driver exists; expose ctx/max-num-seqs/KV-dtype/mem-fraction
   through the same transaction with argv rewrite + verify.

---

## 6. Recommended build order

Each phase independently verifiable (fixture tests + one live smoke per family on scratch
ports; never the lifeline):

- **P1 — LM Studio load-config completion** (LIVE path exists; lowest risk, highest daily value).
- **P2 — Ollama env settings** (owned-process env rewrite + restart verify; big user-facing win).
- **P3 — Strata config keys** (checkpoint/restore already proven for deployment files).
- **P4 — llama.cpp router controller** (feature-probe first; model swap + sleep-idle UX).
- **P5 — SGLang live cap + vLLM editable settings** (parallel track).
- **P6 — Halogen container/env control** (needs container runtime decisions).

Verification per phase: pure-helper fixtures (no server), live smoke on scratch port with a
model-free or tiny model, kill-by-PID sweep afterwards, gate re-run (pinned node v24.14.0,
`TMPDIR=/tmp`), receipts under `docs/plans/`.

---

## 7. Source pins & verification log (2027-01-02)

- llama.cpp: `tools/server/README.md` @ main (router/service-sock routes, `--props`
  "Options: None yet", sleep-idle, models-dir/preset/max). Tree pins b11960.
- Ollama: `envconfig/config.go`, `server/routes.go` (keep_alive:0 unload, no /api/unload
  route), `cmd/cmd.go` (serve/stop/ps/list/pull/push/cp/rm/show/create/run/runner/
  gpu-discover), `llm/llama_server.go` (KV type → `--cache-type-k/v`, flash-attn passthrough).
- LM Studio: docs `rest/load`, `rest/unload`, `llms-full.txt` (v1 API table);
  `lmstudio-js` `LLMLoadModelConfig.ts` (kvCacheQuantizationType, gpu, speculative fields).
- Strata: `docs/DETAILS.md` @ `8db8753d55850a1e36cf61db19faf8f08fa90f30` (load/unload 409 +
  wait semantics, `/v1/vram`, config-keys table, `--kv` variants, MCP server tools).
- Halogen: `docs/configuration.md` + `docs/FLAGS.md` @ `8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c`
  (full env catalog incl. KV8, KV_POOL_POSITIONS, KV_SLOTS, sampling/thinking defaults).
- vLLM: `entrypoints/serve/instrumentator/{basic,health,metrics}.py`,
  `serve/dev/{sleep,cache,server_info}/api_router.py`, `config/cache.py`, `envs.py`
  (`VLLM_SERVER_DEV_MODE`), `launchers/api_server/routers.py`.
- SGLang: `managers/http_server.py` (route inventory incl. `/set_internal_state`, weight
  update, checkpoint, pause/continue), `managers/io_struct.py` (`SetInternalStateReq`:
  numeric scheduler knobs only, `None` resets, e.g. `max_running_requests_cap`).
- llama-swap: README (manager pattern reference).

Known verification debt (flag drift): llama.cpp router routes verified on main only —
feature-probe before use; b11960 remains the qualified single-model baseline. Ollama env
list verified on main; installed versions may lag (detect via `/api/version`, degrade
gracefully). Halogen/Strata pinned above; re-pin when those projects update.
