# Optimization portfolio extension

Implement the seven requested steps in order: workload-aware context sizing,
batch/microbatch tuning, Ollama, LM Studio, KV precision, CPU/GPU placement and
speculative decoding. Keep discovery and manual staging available independently
of automatic qualification. An exposed setting is not a verified optimization.

The shared coordinator reviews bounded native candidates, changes one setting at
a time, restores the complete starting configuration between phases and requires
two successful six-sample A–B–A comparisons. Decode is the first objective; TTFT,
context capacity and prefill follow, with regressions in protected metrics blocking
staging. Apply is separate and reproduces the result before writing known-good
state. Synthetic quality checks define a limited text-assistance scope.

The initial automatic scope remains Windows, one dedicated NVIDIA GPU, dense
Qwen3.5 GGUF, one concurrent request and explicit 2K–16K context. llama.cpp must
be app-owned and pinned to the qualified build. Ollama requires an app-owned
daemon with explicit startup settings and one loaded model. LM Studio requires
a single selected loaded instance, a complete SDK load configuration and native
backend identity. No external Ollama service is restarted or adopted.

Each adapter preserves unrelated native configuration, independently reads the
effective result and uses native tokenization, token counts and timing evidence.
Unknown controls stay blocked. Native cache policies and metric sources remain
explicit; effective SDK prefill timing is not labeled kernel-only timing.
SDK context, slots, batch/microbatch, flash attention and KV placement must match
the selected native backend's explicit arguments. Opaque SDK engine configuration
files or custom working directories are excluded from this qualification.

Resource estimates permit bounded measurement only. Exact-shape calibration also
requires live physical memory observations, native allocation/configuration
evidence and six full-context retrieval checks. Proofs expire after 24 hours and
are bound to the workload, configuration, model, runtime dependency closure,
hardware, driver and policy. No WDDM residency credit is taken. Cancellation
waits for restoration; ownership loss or unverified recovery leaves a manual hold.
The app's crash-restart loop is suspended for the active optimization target;
an unexpected engine exit cannot silently reload the trial configuration while
the coordinator is reconciling resource pressure and ownership.

Validation uses isolated lab services and existing local artifacts. Record each
step's live outcome separately from fixture coverage, including inconclusive or
rejected candidates. Installer packaging is outside this source increment.

## Native control coverage

| Automatic candidate | llama.cpp b11960 | Owned Ollama | LM Studio SDK 2.1 |
|---|---|---|---|
| Context reduction with workload/output headroom | Yes | Yes | Yes |
| Batch size | Yes | Yes | Yes |
| Physical microbatch | Yes | Unmapped | Yes |
| Generation-thread reduction | Yes | Yes | Unmapped |
| F16 to q8 K/V precision | Yes | Startup environment only; not automatically changed | Yes |
| Bounded GPU-layer placement | Yes | Yes | Yes; independent native layer readback |
| GPU to CPU KV placement | Yes | Unmapped | Yes |
| N-gram speculation | Yes | Unmapped | Unmapped |
| Local simple draft model | Yes | Unmapped | Blocked on qualified backend: SDK echoes configuration without activating native drafting |
| MTP sidecar | Yes, matching local artifact required | Unmapped | Unmapped in this adapter; SDK bundled-MTP option is not a verified sidecar control |

These are candidate mappings, not promises of improvement or broad model quality.
The automatic Ollama provider retains at least one GPU layer. CPU-thread and
physical-microbatch values must fit the observed CPU/batch budgets before a trial.
Existing speculation must be disabled before taking the comparison baseline.
Drafts are pinned by file hash and architecture; MTP also requires matching
embedding width and an additional prediction block. Static compatibility alone
cannot qualify a draft. Runtime initialization, native drafting evidence, greedy
agreement and the quality/performance gates still apply.
The extra MTP attention block is checked against the target's layer layout; it is
not treated as a complete standalone main-model KV layout. These initial trials
use three draft tokens and short synthetic inputs, so they do not establish the
best draft length or long-conversation performance.

Native inference sessions are reloaded before control phases; repeat rounds use
independent high-entropy prompts. Apply replays the exact final-round prompt
identity and saves its comparison even when reproduction fails. Ollama uses a
private model alias and removes it during restoration with the native DELETE
endpoint. The original model manifest is preserved. SDK formatting explicitly
closes the known Qwen reasoning prefix for the non-reasoning benchmark and
preserves tool definitions when counting actual conversation demand.

Saved raw KV restore points block signature-changing context/precision trials
until their compatibility has been reviewed. Thread/batch candidates remain
available. A fallback reload after an empty SDK backend also requires a fresh
memory envelope and unchanged model/runtime identity before loading.

An attached vision projector, LoRA, RPC or unaccounted model override blocks this
text-only optimizer. A detected server or a stageable setting does not remove that
restriction. In particular, the lab's LM Studio Qwen4B profile auto-loads a vision
projector and is blocked; its text-only Qwen0.8B profile is used for qualification.
Automatic YaRN/context growth, SSD KV tiering, MoE, Linux, UMA and multi-GPU remain
outside this calibration scope. Existing manual adapter staging is preserved.

Live entry points:

- `node scripts/qualify-owned-optimizer.cjs --run --portfolio --categories=context`
- `node scripts/qualify-owned-optimizer.cjs --run --portfolio --draft-simple --categories=kv,offload,speculation`
- `node scripts/qualify-owned-optimizer.cjs --run --portfolio --small --categories=speculation`
- `node scripts/qualify-vendor-optimizer.cjs --run --ollama --categories=context`
- `node scripts/qualify-vendor-optimizer.cjs --run --small --categories=context,kv,offload`

The scripts check test-port ownership and physical memory budgets before loading.
They use isolated app data and existing local assets, and stop only their own lab
services. Their synthetic workload is not the user's saved conversation workload;
the app separately counts scoped conversation history, system/tool definitions and
the reserved output budget before proposing context reductions.

`node scripts/qualify-portfolio-sequence.cjs` executes the remaining qualification
jobs serially, then runs the full Node regression suite and hidden Electron check.
It records each job's private artifact directory, refuses occupied lab ports and
checks that the original Ollama service's PID/start identity remains unchanged.
`--from=<job-id>` and `--until=<job-id>` resume a bounded portion of that sequence.
