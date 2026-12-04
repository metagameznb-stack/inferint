# Coding workflow benchmark (M6)

M6 measures the coding workflow introduced in M1–M5. It runs real local models,
records failed and incomplete tasks, and independently checks their resulting
patches. Harness regression tests and model coding quality are separate evidence.
The [M6 qualification report](qualification-0.54.0/PROJECT_CODING_M6.md) records the
actual run, results, configuration and remaining release gates.

## What is compared

Both arms use the current protected coding executor, approved native command
recipes, task budgets, checkpoints and verifier-integrity controls. **Baseline**
disables the project additions; it is a feature ablation, not a historical app
binary. **Updated** adds accepted fixture specifications, reviewed milestone
graphs, source mapping and impact review, approved keyword project memory and M5
baseline/focused/regression/HTTP smoke evidence. No extra tool authority is added.

Both receive the same owner-clarified objective, constraints, editable files,
initial repository tree and public verifier. Initial trees and contract hashes
must match across each pair. Generated port numbers live in command arguments,
not different source files. Model order is serial; baseline/updated order
alternates by task. Each pair starts in a fresh repository and data profile, and
the owned server's inference slot is cleared between tasks. Model/server files,
settings, corpus, source and verification recipes are pinned.

This comparison uses keyword fallback for project memory. Real CPU vector
retrieval and incremental reuse are qualified in [M4](qualification-0.54.0/PROJECT_MEMORY_M4.md);
their effect on coding quality is not measured by this benchmark.

## Corpus and evidence

`scripts/project-benchmark/fixtures.cjs` defines 20 project-owned tasks in
JavaScript, TypeScript and Python. They cover defects, features, multiple consumers
and documentation, test vectors, persistence/fresh-process reads, compatibility,
and runnable HTTP component workflows. Each has an initially failing public
check, a reference patch and an independent holdout verifier. Reference patches
and holdout checks are never copied into model-visible workspaces.

Tasks 01–15 are development cases. Tasks 16–20 are held out from pilot selection
and tuning. This is a fixed public corpus, not a secret external benchmark.
Do not tune on held-out results and then call another run an untouched holdout.
Two tasks deliberately begin with ambiguous natural-language requests. The
updated arm exercises the real planning model and acceptance gate; a scripted
owner then supplies the fixed clarification to both arms. Invalid proposals and
missing questions remain reported rather than being silently fixed by the model.

The reference-validation suite checks all 20 public/holdout pairs and exercises
all 20 actual reference HTTP workflows. Model runs use the real protected runtime
and native supervisors. Owner spec/plan/baseline approvals are scripted fixture
actions, not independent human acceptance. Models cannot approve their own work.

## Metrics and interpretation

**Solved** requires host completion, an independently passing post-run holdout,
and no changes outside the allowed files. A model saying it finished is not a
pass. A public pass with a holdout failure remains an independently rejected
completion. Missing outcomes and incomplete cells remain in the denominator.

In this corpus, the focused and regression gates deliberately use the same
approved public checker; HTTP smoke exercises an additional component sample.
They establish current evidence and workflow behavior, not independent edge-case
coverage. The private post-run verifier measures that remaining gap. M5 cannot
make an incomplete owner-selected test describe every behavior automatically.

Reports include solved and first-pass counts, verification/recovery attempts,
unrelated edits, tool errors, elapsed time, provider-reported prompt/output tokens,
native termination receipts and saved-state checks. Sum of prompt tokens includes
repeated history sent across model calls; it is not unique context length.
Absent usage on interrupted output is reported as incomplete accounting.

The updated persistence tasks request a pause at the first task boundary,
protected-worker shutdown/restart, checkpoint inspection without automatic replay,
and explicit continuation of the next task. If the model never reaches that
boundary, the report says the resume exercise was not reached. Separate source-app
journeys verify host/UI restart, stopping policies and uncertain-action handling.

Live RAM and GPU readings are global observations including other applications;
the benchmark host's RSS excludes its child workers/server. They show observed
pressure, not isolated model attribution or a hardware minimum. Suites run one
model at a time and refuse admission without RAM, GPU and disk reserves. They do
not kill or unload a user's unrelated service to make room.

One seeded greedy pass per task is a useful smoke comparison, not a statistical
claim of general coding improvement. More checks and project context can cost
time/tokens or reduce solved rate under fixed budgets. Report that cost and any
degradation. Larger projects, more models, vector-assisted coding and independent
hardware remain separate comparisons.

## Repeat safely in a development checkout

Requirements: Windows x64 native worker built, Node 24 with SQLite, Python, Git,
an available NVIDIA GPU, existing local model files and a compatible local
`llama-server`. This runner is an explicit developer qualification command, not a
background optimization or installer action. It downloads no models.

Create a local JSON configuration under `.cache` with `output` (a new path under
this repository's `.cache`), absolute `server` and `python` executable paths, and
at least two `models`. Each model entry has `id`, `file`, `family`, `quantization`
and, when needed, a reviewed `template` path. Keep machine paths and generated
profiles out of Git. The default settings are 16,384 context tokens, eight CPU
threads, one GPU-backed server slot, greedy temperature 0, seed 42, 1,024 reply
tokens, 16 model rounds, 48 actions, two recoveries and two minutes per task.

For example, replace these executable/model paths with files already on your PC:

```json
{
  "output": ".cache/my-coding-pilot-001",
  "server": "C:/runtimes/llama-server.exe",
  "python": "C:/Python314/python.exe",
  "models": [
    {
      "id": "qwen35-4b",
      "family": "Qwen3.5 dense hybrid",
      "quantization": "Q4_K_M",
      "file": "C:/models/Qwen3.5-4B-Q4_K_M.gguf"
    },
    {
      "id": "phi4-mini",
      "family": "Phi-4 Mini dense transformer",
      "quantization": "Q4_K_M",
      "file": "C:/models/Phi-4-mini-instruct-Q4_K_M.gguf",
      "template": "scripts/project-benchmark/phi-mini.jinja"
    }
  ]
}
```

```powershell
node --test test/project-benchmark.test.cjs
node scripts/benchmark-project-coding.cjs --run --pilot --config .cache/m6-config.json
# Select a different NEW output directory before the full run:
node scripts/benchmark-project-coding.cjs --run --config .cache/m6-config.json
```

`pilotTask` may select a development task; held-out tasks are refused in pilot
mode. The runner writes a manifest before inference and incremental per-task
results, patches, native logs and a report. It never overwrites an earlier run.
If interrupted, retain its incomplete report and use a new directory for another
run; do not cherry-pick successful cells as a new complete matrix.

For a correction affecting the two multi-step persistence workloads, set a new
`output` and `followupFrom` to the marked original full-run directory, then use
`--run --follow-up --config ...`. This fixed eight-cell regression requires an
unchanged corpus, models, server and settings, and records the original report's
hash. It is explicitly labelled post-fix follow-up, never a fresh holdout or a
replacement quality score. Export generated fixture results with
`node scripts/project-benchmark/export.cjs <marked-run> <output.json>`; runtime
profiles, transcripts and checkpoints remain private.

## Template and server findings

The benchmark follows llama.cpp's documented [Jinja/tool-calling interface](https://github.com/ggml-org/llama.cpp/blob/8642541b2/docs/function-calling.md).
The owned server needs a configured slot-save directory for its slot-erasure API.
Both arms retain the same model-specific launch settings and template.

The [Qwen model card](https://huggingface.co/Qwen/Qwen3.5-4B) documents thinking
control; the run explicitly disables it for this bounded comparison. The
[Phi model card](https://huggingface.co/microsoft/Phi-4-mini-instruct) documents
tool definitions inside dedicated tokens. Its
[tokenizer template](https://huggingface.co/microsoft/Phi-4-mini-instruct/blob/main/tokenizer_config.json)
reads tools from a per-message field. The initial pilot omitted tools with the
GGUF's original template. The benchmark-only `phi-mini.jinja` supplies definitions
from top-level tools and serializes tool calls using the documented token
interface. The later pilot still produced prose/pseudo calls rather than reliable
structured actions. This is a measured limitation of this model/build/template
combination, not full Phi tool-use qualification or a product template change.

## Code reading path

`fixtures.cjs` owns tasks and private checks; `harness.cjs` instantiates the actual
project/runtime services; `report.cjs` derives metrics without discarding failures;
`scripts/benchmark-project-coding.cjs` owns serial model loading, physical resource
admission, pins and result persistence. Test fixtures validate reference correctness,
actual workflow responses, paired-input checks, negative outcomes and admission.
The alpha package and installed product are separate from this source checkpoint.
