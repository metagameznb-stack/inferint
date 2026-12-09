# Adapter Control Matrix — Live Evidence

Date: 2026-12-08 (QA host: Linux, gfx1151). Method: every claim below was exercised
against real inference servers through Inferint's own code (`core.inspect`,
`ControlService`, `NativeSlots`, adapter detection) — not fixtures alone. Probes and
raw outputs live on the QA host (repo policy: only bounded Markdown evidence is
committed). Models used were deliberately sub-8B to keep cost minimal.

## Servers exercised

| Server | Build | Model | Port | Role |
|---|---|---|---|---|
| llama.cpp (Vulkan) | b13032-845648f8a | Qwen3-0.6B-Q4_K_M | 18089 | current-build behavior + gates |
| llama.cpp (Vulkan, pinned) | b11960-8642541b2 (built from tag) | Qwen3-0.6B-Q4_K_M | 18090 | native slot protocol proof |
| Ollama | 0.40.21 | qwen3:0.6b | 11434 | full ControlService loop |
| KoboldCpp (CPU/nocuda) | 1.126.2 | Qwen3-0.6B-Q4_K_M | 5001 | extended-adapter detection |

## Control matrix (verified live on Linux)

| Family | Detect | Read state | Control (load/unload/restart) | KV snapshot | Gate found |
|---|---|---|---|---|---|
| llama.cpp b11960 (pinned) | YES | YES (props/slots) | process takeover: **Windows-validated only** on Linux | **YES — full loop proven** | version pin `/^b11960(?:-|$)/` |
| llama.cpp b13032 (current) | YES | YES | gated (same) | correctly REFUSED | `Native state has not been validated for this llama.cpp build.` |
| Ollama | YES | YES (/api/ps) | **YES — full transaction loop proven on Linux** | n/a (daemon-managed) | none for selected-model unload/load |
| KoboldCpp | YES | YES (/api/extra/*) | not mapped (read-only adapter) | n/a | admin mode exists (`--admin`) but unmapped |
| LM Studio / Strata | — | — | Windows/macOS validated paths only | n/a | platform policy in drivers |
| vLLM / SGLang / TGI / MLX | request-only adapters by design | — | — | n/a | control requires reviewed endpoint mapping |

## Key live results

### 1. Ollama full control loop — `FULL_CONTROL_LOOP_OK`
Through Inferint's real `ControlService.enable → preview → apply → verify`:
- enable: `authorized:true`, scope "Ollama selected-model unload/load; daemon stays running"
- unload transaction: `ok:true`, `/api/ps` → `[]`
- load transaction: `ok:true`, `/api/ps` → `qwen3:0.6b` resident
- readback: `loaded:true, context:4096`
No platform gate on Linux for this family. This is the strongest "full control"
path available cross-platform today.

### 2. llama.cpp native slot snapshot — `NATIVE_SLOT_LOOP_OK` (pinned b11960)
Using Inferint's real `NativeSlots` class against a server built from tag `b11960`
(8642541b2), launched with `--slot-save-path <store>/session-cache`:
- describe: `available:true` (contract, recipe, flag match, `/lora-adapters`, model+binary hashes all pass)
- capture: saved 38 tokens → 4,359,476 bytes, sha256 verified, filename convention enforced
- compatible: fingerprint + integrity gates pass
- restore: `n_restored:38`, `n_read:4359476` verified
- value proof (server log): continuation after restore evaluated **9 tokens in 100.55 ms**
  — the restored prefix KV was reused; full re-evaluation avoided.

### 3. Version pin refusal — correct by design
Same `NativeSlots.describe` against b13032-845648f8a:
`available:false — "Native state has not been validated for this llama.cpp build."`
Conversation-data restoration remains available (safe degradation).

### 4. Process takeover gate (llama.cpp driver)
`ControlService.enable` on Linux throws:
`Local process takeover is currently Windows-validated only`
— a policy gate, not a technical barrier: the underlying HTTP control surface
(props/slots/tokenize/completion) works fine on Linux as results 1–2 show.

### 5. Upstream `--props` endpoint is a stub (b13032 source-verified)
With `--props`, `POST /props` returns `{"success":true}` for ANY body, but the
handler in `tools/server/server-context.cpp` is an empty placeholder
(`// update any props here`) — nothing changes. Readback confirms (temperature and
n_ctx unchanged after "successful" posts). Inferint is NOT fooled: it only GETs
/props for detection and never POSTs to it. Do not build control features on this
endpoint; it is upstream dead code in this build.

### 6. Slot operations require `--slot-save-path`
Without the flag, `/slots/{id}?action=save|restore` → 501
`This server does not support slots action. Start it with --slot-save-path`.
Inferint's describe() correctly detects this via `canConfigure:true` and the
"review its storage setting and restart first" path.

### 7. KoboldCpp detection + surface
- `core.inspect` → `kind:koboldcpp, version:1.126.2`, model listed, capabilities
  chat/modelList/properties/telemetry true.
- Adapter routes verified: `/api/extra/version` (detection fingerprint),
  `/api/v1/model`, `/api/extra/true_max_context_length` → 16384.
- KoboldCpp also emulates the Ollama API (`/api/ps`, `/api/tags` respond); adapter
  priority (kobold 110 > ollama 80) prevents mis-detection.
- Control surface candidates for a future mapped extension: `--admin`
  (`--adminpassword`, `--admindir`, `--adminunloadtimeout`) and the emulated
  Ollama endpoints. Not mapped today; adapter is read-only by design.

### 8. API field caveat (matters for audits)
`/completion` response field `tokens_evaluated` reports the PROMPT length, not the
tokens actually evaluated (server log shows `n_past was set to 4` / `1 tokens`
while the API said 5). Cache-hit verification must use server logs or timing, not
this field alone. Inferint's warm-verification (`tokens_evaluated===tokens.length`)
is unaffected because its A_/Z_ nonce forces fresh full evaluation by design.

## Recommendations toward "full control of the connected server"

1. **Ollama**: already fully controllable on Linux (proven). Treat as the reference
   implementation for the transaction pattern (preview → apply → verify → rollback).
2. **llama.cpp KV snapshots**: work on Linux when the server is the pinned b11960
   build launched with `--slot-save-path` into Inferint's private directory. The
   version pin is conservative, not a Linux barrier. Extending validation to newer
   builds requires re-validating the slot binary format per build (upstream changes
   KV layout); that is a qualification task, not a code task.
3. **llama.cpp process control on Linux**: the gate is policy ("Windows-validated
   only"). Lifting it for Linux is feasible — the driver's HTTP/restart mechanics
   are platform-independent — but should follow the repo's reviewed-restart
   policy (checkpoint, verify readback, rollback) and Windows-parity testing.
4. **Do not** rely on `POST /props` (upstream stub) or `tokens_evaluated` as proof
   of cache behavior (field semantics).
5. **KoboldCpp/LM Studio/vLLM/SGLang**: control extensions must follow
   docs/ADAPTER_MAINTENANCE.md — map endpoints, qualify against the real server,
   keep read-only default until validated.

## Reproduction (cheapest path)

- Ollama loop: `ollama serve` (CPU) + `ollama pull qwen3:0.6b`, then
  `probe-control-ollama.cjs` (ControlService transaction probe; mirrors
  main.cjs requestControl wiring).
- Slot loop: build llama.cpp at tag `b11960` (Vulkan), launch with
  `--slot-save-path <dir>`, run `probe-native-slots-b11960.cjs` (uses the repo's
  real NativeSlots class; production-faithful resolve/request wiring).
- Gates: run the same slot probe against any non-b11960 build to observe the
  refusal; run ControlService.enable against llama.cpp on Linux to observe the
  takeover gate.

Raw probe scripts/outputs on QA host:
`~/.hermes/cache/scratch/inferint-linux/probe-control-ollama.{cjs,out}`,
`probe-native-slots-b11960.{cjs,out}`, `probe-native-slots-b13032-gate.out`,
`probe-control-kobold.{cjs,out}`, `probe-control-llamacpp.{cjs,out}`.