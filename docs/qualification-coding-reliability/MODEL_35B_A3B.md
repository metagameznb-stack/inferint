# 35B-A3B coding stress replay

2026-12-02 local date; run completed 2026-12-03 UTC. This is one local replay of
planning and the same two persistence workloads used for the 4B context check.
It is not a new held-out benchmark, a throughput-optimized configuration or a
production-model change. [Sanitized measurements and pins](model-35b-a3b.json).

## Model and admission

The model is [Qwen3.5-35B-A3B](https://huggingface.co/Qwen/Qwen3.5-35B-A3B):
35B total parameters and 3B active. The verified
[Unsloth Q4_K_M artifact](https://huggingface.co/unsloth/Qwen3.5-35B-A3B-GGUF/blob/bc014a17be43adabd7066b7a86075ff935c6a4e2/Qwen3.5-35B-A3B-Q4_K_M.gguf)
contains **22,016,023,168 bytes**. Its upstream LFS SHA-256 is
`3b46d1066bc91cc2d613e3bc22ce691dd77e6f0d33c9060690d24ce6de494375`.
The streamed download and the runner independently verified that pin.

The RTX 5070 Ti has 15.92 GiB observed dedicated VRAM. Active parameter count
does not remove the need to store the other expert weights. This run therefore
used the pinned llama.cpp b11960 server's `--cpu-moe` option, which keeps MoE
weights in CPU memory; dense layers and the inference cache still use the GPU.
See the [same server revision's documented options](https://github.com/ggml-org/llama.cpp/blob/8642541b2/tools/server/README.md).

Launch admission separately reserved RAM for the full model and GPU headroom for
dense weights, context and work buffers. Those reservations are conservative
estimates, not allocation measurements. Live sampling retained the existing
protected RAM/VRAM/disk floors. Download admission kept a separate 20 GiB disk
reserve. The model remains in the E: test cache for reuse; it was not added to Git.

## Conditions

- Actual server context: **32,768**, confirmed by the server log and `/props`.
- Same server hash, corpus, explicit temperature 0, seed 42, 1,024-token output
  limit and eight threads as the 4B replay. Planning retains its prior settings.
- F16 K/V cache, flash attention, one inference slot; CPU expert offload is the
  new placement setting. No speculative/MTP mode or vision projector was enabled.
- Workload budget increased from two to **ten minutes** to allow CPU-offloaded
  prefill. This makes the run unsuitable as a controlled speed ranking.
- Compression, RAM prompt caching and context checkpoints remain disabled as in
  the original benchmark. Their effects are not evaluated here.
- New isolated profiles, owned loopback server and the actual protected coding
  runtime, approved command recipes and HTTP smoke driver.

The runner now accepts an explicitly pinned `--model-id`, `--cpu-moe` and a
bounded `--task-minutes` override. An unpinned new model was independently checked
to fail before output-profile creation or server launch. Original model hashes
still come from the frozen manifest; server and corpus pins remain mandatory.

## Results

Planning produced a valid first proposal, still subject to owner review.

| Workload | 4B at 32K | 35B-A3B at 32K | Model rounds: 4B → MoE |
| --- | --- | --- | --- |
| Save-state | Passed, 64.4 s | **Passed, 328.0 s** | 12 → 6 |
| JSON-store | Passed, 51.7 s | **Passed, 332.9 s** | 10 → 6 |

Both MoE workloads passed independent assertions, restarted their protected
worker at the approved task boundary, reread project records and resumed without
automatic replay. There were **zero tool errors, zero recovery attempts, no
pending actions and 26 confirmed native command terminations**. The inference
server's shutdown was confirmed. Source hashes stayed unchanged during the run.

Peak total GPU use was **4.54 GiB**; minimum system-available RAM was **86.7 GiB**.
No OOM or resource-stop occurred. These are whole-system observations, not
model-only allocation accounting. About 57.5 GiB remained free on E: afterward.

| Server timing, median per response | Save-state | JSON-store |
| --- | --- | --- |
| Prefill | 151.2 tokens/s | 153.2 tokens/s |
| Decode | 33.3 tokens/s | 32.4 tokens/s |

Prefill dominated elapsed time. The longest recorded server prefill was **64.3
seconds**, after which a valid response completed through the protected runtime.
Client time-to-first-token was not separately instrumented. Largest observed
prompts were 9,031 and 9,508 tokens: this tested the larger model and configured
32K allocation, not a prompt approaching the 32K limit.

The MoE needed fewer rounds on these two fixtures, but this sample does not
establish a general coding-quality improvement. CPU expert placement and fixed
cache settings explain why these timings are not its performance ceiling. A
separate measured partial-GPU placement/cache experiment would be needed to
optimize that configuration; no placement sweep was performed here.

## Reproduction and production state

```powershell
node scripts/qualify-coding-reliability.cjs --run --config .cache/coding-35b-config.json --output .cache/coding-35b-new-run --context 32768 --model-id qwen35-35b-a3b --cpu-moe --task-minutes 10
```

The local configuration needs the existing server/corpus reference and a model
entry containing the actual model path, ID and SHA-256. It is intentionally not
published with machine-specific paths. The runner downloads nothing.

Production remains 0.54.1. Its state SHA-256 remained
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.
No production model/default, installer, startup policy, external server or GitHub
remote was changed, and Windows was not rebooted. The existing full source-suite
receipt applies to the unchanged product code; this increment changes only the
qualification runner and documentation. Runner validation comprised syntax
checking, rejection of an unpinned variant and this actual native-model run.

A subsequent [multimodal qualification](../qualification-multimodal-35b/REPORT.md)
added the matching projector and tested vision plus separate native speech
services. It passed 10/11 backend checks and retained a spoken-answer completeness
failure; those results are separate from this text-only replay.
