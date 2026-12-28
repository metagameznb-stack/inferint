# Inference-source adapters — full harness-side control (detect → stage → safe reload)

Owner direction 2026-12-28: every inference source must be fully controllable from the
harness — **detect the flags a source is using, stage new settings from the harness, and
execute a safe reload of the server with the new settings.** This plan consolidates the
deep-research fact-sheets (server-manager patterns + per-server control surfaces), the
existing control-plane code, and the actual sources present on the field boxes.

## 1. The research verdict (why the design looks like this)

Two independent research passes agree on the canonical pattern:

- **No major server live-reloads launch flags.** llama.cpp (`POST /props` exists but its
  documented options are literally "None yet"), vLLM, TGI, Ollama server env, and
  LocalAI env-controlled settings all require a **process restart** with staged config.
  The only true live-reload is **LM Studio** (unload + reload with new per-load params) and,
  at model level, Ollama `keep_alive`, TabbyAPI `/v1/model/load`, and llama.cpp router mode.
- **Managers of no-reload-API servers use a three-layer pattern:**
  1. **DETECT** — fingerprint the running process via its public introspection endpoint
     (`/props` build_info on llama.cpp/Strata, `/api/version`+`/api/ps` on Ollama,
     `/server_info` on vLLM/SGLang, `/info` on TGI, `/v1/models` everywhere) **plus**
     process/cmdline inspection (`/proc/<pid>/cmdline` is the ground-truth current-flags source).
  2. **STAGE** — write desired settings to a config artifact (regenerated argv / config file),
     **validate before applying** (dry-run / estimate-only / `echo_load_config` / `-validate`).
  3. **RELOAD SAFELY** — drain in-flight, stop old process gracefully (SIGTERM → timeout →
     SIGKILL; Windows `taskkill /T /F`), start new, **health-gate** (liveness `/health` vs
     readiness `/health_generate` / `/slots` idle), **roll back** to last-known-good on failure.
- **No server exposes a drain endpoint.** Drain must be composed: llama.cpp from `/health` +
  `/slots` `is_processing`; vLLM from `/health_generate` + `/metrics vllm:num_requests_running==0`;
  Ollama by waiting `/api/ps` to empty or forcing `keep_alive:0`.
- **Flag drift is real across llama.cpp builds** (`--ctx-checkpoints` PR #15293, `--cache-ram`
  PR #16391, router mode, `/v1/messages` landed at different times). Adapters must
  **feature-probe** (`/props` + `build_info`), never assume a fixed flag list.
- **Rollback precedent:** GPUStack keeps configuration revisions and offers "Restart on
  rollback"; systemd/docker restart policies are the supervisor floor.

## 2. What already exists (the proven pattern, four families)

`src/control/service.cjs` (`ControlService`) + `src/control/native-drivers.cjs` already
implement detect→stage→safe-reload for **llama.cpp (`cpp`), LM Studio (`lm`), Ollama (`oll`),
Strata (`strata`)**:

- `enable()` authorizes scoped controls (loopback-only, busy-gated); `sync()` fingerprints
  runtime state and detects external changes; `preview()` validates a patch + context-fit.
- `apply(token)` is the safe-reload orchestrator: re-sync + identity re-check → busy gate →
  context-fit → **disk checkpoint** → phases `checkpointed → applying (execute) → verifying
  (verify) → committed`; on failure `restore()` + verify, and if rollback fails the binding
  goes to **`recovery-required`** (no unverified auto-restart). `reconcile()` on boot marks
  interrupted transactions `recovery-required`.
- `managed-runner-process.cjs` owns/terminates the process cross-platform (pid+startedAt+args
  identity; SIGTERM/taskkill; endpoint-release poll).

Each driver implements `authorize / read / execute / verify / restore` (+ optional
`targetContext / validateChanges / temporaryUnload`). **This is the contract every new
source adapter must follow.**

## 3. Gap analysis (what "all the different inference servers" still needs)

| Gap | Current state | Needed |
| --- | --- | --- |
| **vLLM / SGLang are request-only** | `control: request-driver` — staging specs exist (startup flags) but no process takeover, no drain, no restart-with-new-flags | Full owned-process control: detect `/server_info`·`/version`·`/health(_generate)`, drain via `/metrics`, restart with staged argv, health-gate, rollback |
| **llama.cpp driver rejects non-`llama-server` binaries** | `processRecipe` requires basename `/^llama-server(\.exe)?$/i` → **loom-serve** (the lifeline wrapper) can't be process-managed | Generalize the family check with the same identity safety; add loom-serve's flag vocabulary for detect/stage |
| **Drain is "refuse-if-busy", not "wait-for-drain"** | `preview`/`apply` throw if `busy>0` | Explicit drain: stop new work, poll `/slots` idle (timeout), then reload; rollback if drain times out |
| **No generic owned-process control plane** | Only the four named families | A reusable owned-source driver for TGI / generic OpenAI-compatible servers |

## 4. Box reality (grounds what is verifiable where)

- **tessera (this box):** `:8084` = **loom-serve** lifeline (custom Python wrapper, own flags,
  `--model=model.json --preset --device=amdgpu:// --memory_bytes --listen`; **never touch**);
  llama-server **b11960** at `~/.cache/vision-linux/llama-b11960/` (the harness-managed runner
  used by soak/proofs — the safe live-test target on scratch ports). **vLLM / SGLang / Ollama /
  TGI are NOT installed here** (python imports fail, no binaries, qual server inactive).
- **TheComputer (Windows/WSL2):** candidate for LM Studio / Strata live verification.

**Consequence:** llama.cpp-family work is live-verifiable here; vLLM/SGLang/TGI adapters are
built + **fixture-unit-tested** (recorded API responses, the repo's convention) with live
verification deferred to a box that has them — stated honestly in each receipt's scope.

## 5. Adapter contract (every source implements this)

A source adapter is shipped application code under `src/control/native-drivers.cjs` (or a
`src/runner-adapters/<id>.cjs` descriptor wiring a control driver). It must provide:

- `authorize(c, model)` — capture process identity (pid+startedAt+command+args) or native
  model identity; refuse if credentials are redacted or paths are relative without a profile.
- `read(c, b)` — **detect**: current flags/settings from runtime introspection (`/props`,
  `/server_info`, `/api/ps`, `/info`) + launch args; report `loaded/busy/context/values`.
- `execute(b, before, changes, action)` — **stage + reload**: rewrite the launch argv (or call
  the native load/unload), **drain** first, stop gracefully, launch, health-gate.
- `verify(c, b, before, changes, action)` — confirm the new settings are actually live
  (runtime readback), not just requested.
- `restore(b, before)` — **rollback** to the prior recipe/state.
- Safety invariants (inherited from `ControlService`): loopback-only lifecycle, busy gate,
  context-fit check, disk checkpoint, `recovery-required` on unrecoverable failure.

## 6. Build order (each phase independently verifiable)

1. **Phase 1 — airtight the safe reload (llama.cpp family; live-verifiable here).**
   Explicit drain (poll `/slots` idle with timeout) before stop; feature-probe flag drift via
   `/props` build_info; generalize the family check so loom-serve-style wrappers are detectable
   (process control of the lifeline stays off-limits — test on scratch ports only).
2. **Phase 2 — vLLM + SGLang owned-process drivers.** Detect (`/server_info`, `/version`,
   `/health_generate`), drain (`/metrics num_requests_running==0`), restart with staged argv,
   health-gate, rollback. Fixture-unit-tested here; live proof deferred (not installed).
3. **Phase 3 — loom-serve adapter.** Its own flag vocabulary (model.json/preset/device/memory)
   for detect + stage; safe reload = restart with a regenerated loom-serve command. Unit-tested
   against recorded `/props`/config; live proof on a scratch loom-serve instance only if safe.
4. **Phase 4 — generic owned-source driver** (TGI / generic OpenAI-compatible): detect `/info`·
   `/health`, drain, restart, health-gate, rollback. TGI treated as frozen (archived 2026).

## 7. Safety model (non-negotiable)

- **Never process-control the resident lifeline `:8084`** (loom-serve). Live tests use scratch
  ports + isolated data roots; the harness's own dedicated runners only.
- Every reload is checkpointed to disk first; failure rolls back to the last-known-good recipe;
  unrecoverable → `recovery-required` (human review, no silent auto-restart).
- Drain before stop; health-gate after launch; verify runtime readback, not just the request.
- Receipts are evidence: asserted fields come from live runs; scope states what is NOT covered
  (e.g. "vLLM/SGLang live reload not verified — source not installed on this box").

## 8. Verification per phase

- Unit: recorded-fixture tests for detect/stage/rewrite logic (`test/`), gated by
  `TMPDIR=/tmp node --test test/*.test.cjs` (0 fail) + CI.
- Live: scratch-port proof runs writing receipts under `.cache/`, pinned to
  `resources/parity/<slug>-<shortrev>.json` on a clean tree (the item-14 precedent).