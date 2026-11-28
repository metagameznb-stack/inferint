# Optimization portfolio qualification

The seven-step source extension is implemented: context sizing, batch/microbatch,
Ollama, LM Studio, q8 KV, GPU/CPU placement and verified local speculation controls.
The adapters preserve their complete starting configuration, change one setting
per candidate and restore between phases. Only a repeated, quality-checked result
can be staged; Apply has a separate reproduction gate and rollback.

The live scope is Windows, Ryzen 7 5800X, 128 GB RAM, RTX 5070 Ti 16 GB, NVIDIA
driver 595.79, one concurrent request and dense Qwen3.5 GGUF. Runtime assets were
existing local files. The qualified products are llama.cpp b11960/CUDA 13.4,
Ollama 0.40.12 and LM Studio llmster 0.0.25-1 with its CUDA 12 backend 2.71.0 and
SDK 2.1.0. They share llama.cpp lineage; this is not independent-engine coverage.

## Live outcomes

The selected independent lab runs and their exact hashes, measurements and resource
minima are in [SUMMARY.json](SUMMARY.json). They are separate experiments across
November 24–27, not a pooled statistical comparison.
The app derives its own context floor from actual conversation/system/tool inputs
and the output reservation; the lab's 2K result is specific to its small workload.

| Step | Live result |
|---|---|
| Context sizing | Qwen4B on llama.cpp: 4096→2048 qualified in two controlled comparisons and passed a separate Apply reproduction. This is a capacity reduction with protected performance, not a claim of faster decode. |
| Batch/microbatch | Qwen4B: batch 512→256/1024 showed no proven gain. Microbatch 256→128/512 changed greedy outputs; changes were declined and restored. |
| Ollama | Native tokenizer/usage, private-alias context changes, readback and exact restoration exercised. The final live cancellation stopped after seven measured requests and restored the baseline. The original service on 11434 retained its PID/start identity. |
| LM Studio | Text-only Qwen0.8B: complete SDK configuration preserved across context, q8 KV, layer and KV-placement trials, with independent native argument cross-checks. No tested candidate qualified for permanent adoption. |
| KV precision | F16→q8 K/V measured on llama.cpp and LM Studio; quality/capacity checks ran, but no repeatable protected performance gain was established. |
| Placement | llama.cpp 33→29 GPU layers and LM Studio 25→22 layers were substantially slower. CPU KV placement also regressed. All were restored. |
| Speculation | llama.cpp n-gram, Qwen4B with Qwen0.8B simple draft, and Qwen0.8B MTP sidecar executed with native drafting evidence. These short workloads did not qualify a winner. One MTP check reported 7 accepted/9 generated draft tokens, yet throughput was lower and greedy outputs disagreed. |

Greedy disagreement is a failed qualification criterion, not proof that a model's
general answer quality worsened. KV precision candidates use structured synthetic
quality checks because precision is intentionally lossy. No candidate is certified
for arbitrary future prompts or coding-agent behavior.

The benchmark uses a warm-up plus six native-counted requests per phase. Winning
A–B–A comparisons must repeat with independent prompts. Decode is the first
objective; TTFT, context headroom and prefill follow. Regressions in protected
metrics prevent staging. Capacity checks use half and near-full usable context
at three identifier depths. Request text and token arrays are excluded from the
diagnostic ledger; hashes and metric provenance are retained.

## Findings that changed the implementation

- Ollama stores GGUF content under extensionless hash names. Metadata discovery
  now checks the actual GGUF header through the bounded reader.
- Trial alias deletion requires DELETE and may return an empty successful body.
- Fresh native sessions and independent repeat prompts prevent previous-session
  cache reuse from masquerading as a gain. Apply reuses the exact final-round
  prompt identity and saves failed comparisons too.
- The SDK's Qwen template leaves reasoning open. The non-reasoning benchmark
  explicitly closes the known prefix; unknown templates remain unsupported.
- LM Studio accepts and echoes speculative SDK settings on this runtime but
  starts without native draft flags and reports no draft counters. Optimize
  blocks these controls instead of claiming support. SDK 2.1 also rejects using
  its bundled-MTP switch as a separate MTP-sidecar control.
- LM Studio's Qwen4B profile loads a vision projector. That profile is excluded
  from this text-only resource provider; its earlier exploratory measurements
  are not treated as qualified coverage.
- MTP sidecars contain an extra attention/prediction block. Static checks now
  validate matching dimensions and the extended layer layout without treating
  the sidecar as a complete standalone main-model KV allocation.
- Saved raw KV checkpoints block incompatible context/precision trials. CPU,
  microbatch and minimum Ollama GPU-placement limits are checked before mutation.
  An empty SDK-backend recovery also requires a fresh memory envelope.

## Evidence and limits

Validation finished with **892/892 Node regression checks passing**, plus the
hidden Electron main/preload/renderer integration check with no renderer errors.
The six selected runs contain 337 measured requests, excluding warm-ups and the
additional quality/capacity requests. Across those runs, at least 81.9 GiB RAM
and 9.87 GiB VRAM remained available; peak observed GPU temperature was 65°C.
The final Apply reproduced about 182.8 decode tokens/s, 83.1 ms TTFT and 8,186
prefill tokens/s while reducing allocated context from 4K to 2K.

The JSON summary records final regression and hidden main/preload/renderer results,
original-service identity preservation and scans of the retained llama.cpp lab
logs for allocation/OOM errors. Physical RAM/VRAM observations and temperature
minima/maxima are recorded per run. No OOM was observed in these runs. Resource
envelopes remain estimates, not mathematical guarantees.

Private artifacts stay under the `.cache` paths listed in the summary, including
immutable diagnostic events, full run checkpoints and native logs. Successful
Apply writes workload-scoped known-good state; merely staged, cancelled, rejected
or rolled-back runs do not. Proofs expire after 24 hours and changes to workload,
source implementation, model, runtime, driver, hardware or policy invalidate reuse.
These records are execution evidence, not reusable deployment-wide approval.

Automatic scope excludes projectors, LoRA/RPC/opaque overrides, MoE, Linux, UMA,
multi-GPU, context/YaRN growth and SSD KV tiering. Tool or multimodal inputs with
unknown native template sizing disable context shrinking. Conservative admission
can decline an otherwise working configuration. The trials do not establish a
global optimum or long-conversation speculation performance; the earlier
[three-model, three-product pilot](../optimization-pilot-2026-11-23/REPORT.md)
contains separate MoE and longer-context research, without qualifying those for
this automatic provider. Installer packaging has not been rebuilt.

Reproduction commands and server control coverage are in the
[portfolio plan](../../plans/2026-11-24-optimization-portfolio.md).
