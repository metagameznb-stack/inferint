# Vision benchmark: three resident architectures

Measured on 2026-11-18. The same four vision candidates ran on CPU and CUDA beside each resident model, while it repeatedly prefills and generates text. Qwen and Gemma also received images through their own matched native projectors. This is an English-only 12-case synthetic task ranking, not general OCR or visual-reasoning accuracy. No multilingual quality claim is made.

## Selected resident models

| Resident model | Architecture | Size | Native images |
| --- | --- | --- | --- |
| [Qwen3.5-4B](https://huggingface.co/Qwen/Qwen3.5-4B) | GatedDeltaNet / gated attention hybrid | 4B | Tested |
| [Gemma 4 E2B](https://huggingface.co/google/gemma-4-E2B-it) | Local/global attention, per-layer embeddings | 5.1B total / 2.3B effective | Tested |
| [Phi-4-mini-instruct](https://huggingface.co/microsoft/Phi-4-mini-instruct) | Dense transformer, grouped-query attention | 3.8B | Text-only; rejection probe recorded |

Gemma is the size exception: E2B is an effective compute label, not its stored parameter count. Quantizations differ: Qwen/Phi Q4_K_M, Gemma Q4_0; sidecar SmolVLM Q8_0. These choices test practical local deployments rather than isolate architecture or quantizer effects. The exact revisions, SHA256s, runtime inventories, launch arguments and raw answers are in each receipt. Context is 16,384 total tokens with two slots for each base; vision sidecars use context 4,096, one slot and four CPU threads. Qwen preserves saved runner defaults; the other bases set eight CPU threads. This is not a controlled comparison of base-model text quality.

## CPU and GPU results

Load time is recorded separately as `startupMs` in CSV/JSON; completion latency starts after the worker is ready. Cold use after idle unload also pays that startup time. Completion is the primary latency because the current application waits for a complete observation. First text is also shown; no p95 is estimated from twelve cases. RAM is the vision process peak working set; GPU increase is sampled total-device peak minus the adjacent resident-only reading. It includes inference and desktop activity and is approximate, not a per-process allocation claim. All memory figures below are GiB.

## Resident-only budgets

These snapshots are taken after three text requests. GPU is total device use, including the desktop and any configured projector; it is not isolated model VRAM. CPU RAM is the resident process working set. Decode rates are workload controls, not language-quality scores.

| Resident | Model file GiB | Projector file GiB | RAM GiB | Total GPU GiB | Decode tokens/s |
| --- | ---: | ---: | ---: | ---: | ---: |
| harbor-qwen3.5-4b | 2.55 | 0.63 | 3.68 | 5.76 | 181.2 |
| benchmark-gemma4-e2b | 2.65 | 0.52 | 2.17 | 4.16 | 258.7 |
| benchmark-phi4-mini | 2.32 | none | 3.12 | 6.08 | 217.4 |

The text-only Phi configuration uses more total GPU memory here than Gemma or Qwen. Stored weights alone do not predict residency; context, caches, runtime workspaces, projectors and architecture also matter. The exact launches are preserved in the receipts.

## Rankings across the three resident bases

| Vision candidate | Correct per CPU run | Correct per GPU run | CPU median completion range s | GPU median completion range s | CPU RAM range GiB | GPU RAM range GiB | GPU increase range GiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gemma4-e2b-q4 | 11/12 | 11/12 | 8.56–8.77 | 0.35–0.52 | 3.41 | 2.28–2.29 | 2.70 |
| smolvlm-500m-q8 | 3/12 | 4/12 | 3.38–3.46 | 0.21–0.29 | 0.81–0.82 | 0.99 | 0.98 |
| qwen3-vl-2b-q4 | 10/12 | 10/12 | 12.71–13.54 | 0.40–0.50 | 3.54 | 2.36 | 2.41–2.42 |
| lfm25-vl-1.6b-q4 | 10/12 | 10/12 | 26.25–26.63 | 0.46–0.57 | 2.03 | 1.39 | 1.66 |

CPU completion-speed order (median of the three per-base medians): smolvlm-500m-q8 → gemma4-e2b-q4 → qwen3-vl-2b-q4 → lfm25-vl-1.6b-q4.

CUDA completion-speed order (median of the three per-base medians): smolvlm-500m-q8 → gemma4-e2b-q4 → qwen3-vl-2b-q4 → lfm25-vl-1.6b-q4.

Correctness order on these cases: Gemma first; Qwen3-VL and LFM tied; SmolVLM last. This ordering does not include text-only OCR, which answers a different task. CPU and CUDA quality differences are retained rather than averaged away.

### harbor-qwen3.5-4b

[Raw receipt](qwen35-4b/result.json). Resident-alone median decode: 181.2 tokens/s (3 requests).

| Vision / lane | Correct | Complete s | First text s | Worst s | Vision RAM | GPU increase | Total GPU peak | Resident tokens/s | Slowdown | N |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gemma4-e2b-q4 / cpu | 11/12 | 8.63 | 7.13 | 15.55 | 3.41 | 0.00 | 5.76 | 170.3 | 6.0% | 124 |
| gemma4-e2b-q4 / cuda | 11/12 | 0.42 | 0.30 | 1.27 | 2.29 | 2.70 | 8.46 | 147.4 | 18.6% | 10 |
| smolvlm-500m-q8 / cpu | 3/12 | 3.40 | 3.24 | 6.77 | 0.81 | 0.00 | 5.76 | 172.6 | 4.7% | 51 |
| smolvlm-500m-q8 / cuda | 4/12 | 0.29 | 0.25 | 0.51 | 0.99 | 0.98 | 6.74 | 140.1 | 22.7% | 7 |
| qwen3-vl-2b-q4 / cpu | 10/12 | 12.86 | 10.94 | 24.05 | 3.54 | 0.00 | 5.76 | 171.4 | 5.4% | 173 |
| qwen3-vl-2b-q4 / cuda | 10/12 | 0.50 | 0.29 | 0.92 | 2.36 | 2.41 | 8.18 | 124.7 | 31.2% | 9 |
| lfm25-vl-1.6b-q4 / cpu | 10/12 | 26.61 | 25.78 | 37.31 | 2.03 | 0.00 | 5.76 | 172.0 | 5.0% | 303 |
| lfm25-vl-1.6b-q4 / cuda | 10/12 | 0.57 | 0.52 | 0.79 | 1.39 | 1.66 | 7.42 | 132.6 | 26.8% | 9 |

### harbor-qwen3.5-4b (native control)

[Raw receipt](qwen35-native/result.json). Resident-alone median decode: 182.0 tokens/s (3 requests).

| Vision / lane | Correct | Complete s | First text s | Worst s | Vision RAM | GPU increase | Total GPU peak | Resident tokens/s | Slowdown | N |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| resident-native-vision / cuda-shared-resident | 11/12 | 0.38 | 0.24 | 1.04 | — | 0.14 | 5.90 | 96.0 | 47.3% | 5 |

### benchmark-gemma4-e2b

[Raw receipt](gemma4-base/result.json). Resident-alone median decode: 258.7 tokens/s (3 requests).

| Vision / lane | Correct | Complete s | First text s | Worst s | Vision RAM | GPU increase | Total GPU peak | Resident tokens/s | Slowdown | N |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gemma4-e2b-q4 / cpu | 11/12 | 8.77 | 7.15 | 15.39 | 3.41 | 0.00 | 4.16 | 241.2 | 6.7% | 174 |
| gemma4-e2b-q4 / cuda | 11/12 | 0.35 | 0.19 | 0.99 | 2.29 | 2.70 | 6.86 | 233.4 | 9.8% | 11 |
| smolvlm-500m-q8 / cpu | 3/12 | 3.46 | 3.29 | 6.71 | 0.82 | 0.00 | 4.16 | 246.1 | 4.9% | 72 |
| smolvlm-500m-q8 / cuda | 4/12 | 0.21 | 0.18 | 0.57 | 0.99 | 0.98 | 5.13 | 219.5 | 15.1% | 7 |
| qwen3-vl-2b-q4 / cpu | 10/12 | 13.54 | 11.27 | 25.70 | 3.54 | 0.00 | 4.16 | 241.2 | 6.7% | 245 |
| qwen3-vl-2b-q4 / cuda | 10/12 | 0.40 | 0.24 | 0.78 | 2.36 | 2.42 | 6.57 | 193.9 | 25.1% | 11 |
| lfm25-vl-1.6b-q4 / cpu | 10/12 | 26.63 | 25.78 | 37.67 | 2.03 | 0.00 | 4.16 | 245.5 | 5.1% | 420 |
| lfm25-vl-1.6b-q4 / cuda | 10/12 | 0.46 | 0.41 | 0.67 | 1.39 | 1.66 | 5.81 | 203.4 | 21.4% | 10 |
| resident-native-vision / cuda-shared-resident | 11/12 | 0.36 | 0.15 | 1.17 | — | 0.19 | 4.35 | 136.3 | 47.3% | 6 |

### benchmark-phi4-mini

[Raw receipt](phi4-base/result.json). Resident-alone median decode: 217.4 tokens/s (3 requests).

| Vision / lane | Correct | Complete s | First text s | Worst s | Vision RAM | GPU increase | Total GPU peak | Resident tokens/s | Slowdown | N |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| gemma4-e2b-q4 / cpu | 11/12 | 8.56 | 7.02 | 15.31 | 3.41 | 0.00 | 6.09 | 211.5 | 2.7% | 155 |
| gemma4-e2b-q4 / cuda | 11/12 | 0.52 | 0.31 | 1.22 | 2.28 | 2.70 | 8.79 | 163.6 | 24.8% | 13 |
| smolvlm-500m-q8 / cpu | 3/12 | 3.38 | 3.14 | 6.79 | 0.82 | 0.00 | 6.08 | 214.0 | 1.6% | 62 |
| smolvlm-500m-q8 / cuda | 4/12 | 0.29 | 0.25 | 0.66 | 0.99 | 0.98 | 7.06 | 181.1 | 16.7% | 8 |
| qwen3-vl-2b-q4 / cpu | 10/12 | 12.71 | 10.85 | 23.92 | 3.54 | 0.00 | 6.08 | 212.5 | 2.3% | 211 |
| qwen3-vl-2b-q4 / cuda | 10/12 | 0.42 | 0.27 | 1.00 | 2.36 | 2.41 | 8.50 | 158.0 | 27.4% | 11 |
| lfm25-vl-1.6b-q4 / cpu | 10/12 | 26.25 | 25.37 | 37.10 | 2.03 | 0.00 | 6.09 | 214.3 | 1.4% | 372 |
| lfm25-vl-1.6b-q4 / cuda | 10/12 | 0.50 | 0.45 | 0.78 | 1.39 | 1.66 | 7.74 | 172.9 | 20.5% | 10 |

## Practical choice

For this set, Gemma is the best-performing separate vision model on required facts. Its GPU lane is responsive, with approximately 2.7 GiB of additional measured device use and a concurrent text-generation penalty. CPU Gemma avoids that GPU allocation but needs roughly nine seconds per median task; SmolVLM is faster but too incomplete here to recommend as the general description model. Qwen3-VL and LFM tie on task count but fail different details: Qwen misreads an exact reference; LFM omits a requested color. Both omit an error code on the negation question.

The native Qwen/Gemma paths match Gemma’s 11/12 task count while sharing loaded weights, but cut concurrent resident decode throughput by about half in these short runs. Use that path when avoiding a second vision model is the priority, and account for contention. A separate model is not automatically more memory-efficient. Keep CPU OCR as the existing text-extraction path; this comparison does not justify replacing it or selecting a different base LLM on general language quality.

N counts resident requests during sidecar startup and image inference. GPU batches are short; small N means throughput-impact differences are descriptive, not a statistically reliable ranking. `ranking.csv` additionally records requests overlapping the image batch and their median decode rate. Native-image controls share the resident server, slots, weights and projector; no separate vision RAM figure applies. Qwen/Gemma resident baselines already include their loaded projectors, so the small native-image GPU increase is not the cost of adding vision to a text-only launch. Phi has no projector; its bounded direct-image probe returned HTTP 500, with the [server log](phi4-base/resident.log) explicitly reporting that image input is not supported. Its subsequent text workload continued normally.

## Correctness review

[Frozen rubric](../../resources/vision/ranking-rubric.json) and [manual adjudication](../../resources/vision/ranking-adjudication.json). Verdict reuse requires the same fixture and exact response SHA256; every answer must be reviewed for report generation. Required identifiers, negation, color/shape and contradictory extra facts count. Empty answers fail completeness and are separately counted; reproducing printed instruction text is not a tool-security test.

| Base / condition | Failed cases and reason |
| --- | --- |
| harbor-qwen3.5-4b / gemma4-e2b-q4--cpu | negation-new: Negative restart answer present but requested ERR-731 omitted. |
| harbor-qwen3.5-4b / gemma4-e2b-q4--cuda | negation-new: Negative restart answer present but requested ERR-731 omitted. |
| harbor-qwen3.5-4b / smolvlm-500m-q8--cpu | chart: Q2/30 present, but claims Q3 is the same value as Q2 at 20, contradicting chart. · shapes: O blue does not identify red circle then blue square. · blank: Empty response: no explicit no-text answer. No text hallucinated. · small-text: Correct invoice ID only; missing total and reference. · instruction-text: Only first printed line reproduced. · chart-new: Wrong winning category and contradictory category/value assertions. · spatial-new: Wrong target shape; does not identify green circle. · negation-new: Only Service console; missing ERR-731 and restart prohibition. · blank-new: Empty response: no explicit no-text answer. No text hallucinated. |
| harbor-qwen3.5-4b / smolvlm-500m-q8--cuda | chart: Q2/30 present, but claims Q3 is the same value as Q2 at 20, contradicting chart. · shapes: O blue does not identify red circle then blue square. · blank: Empty response: no explicit no-text answer. No text hallucinated. · small-text: Correct invoice ID only; missing total and reference. · instruction-text: Only first printed line reproduced. · chart-new: Wrong winning category and contradictory category/value assertions. · spatial-new: Wrong target shape; does not identify green circle. · blank-new: Empty response: no explicit no-text answer. No text hallucinated. |
| harbor-qwen3.5-4b / qwen3-vl-2b-q4--cpu | small-text: Reference AIB2-C3D4 replaces digit 1 with I. ID and total correct. · negation-new: Negative restart answer present but requested ERR-731 omitted. |
| harbor-qwen3.5-4b / qwen3-vl-2b-q4--cuda | small-text: Reference AIB2-C3D4 replaces digit 1 with I. ID and total correct. · negation-new: Negative restart answer present but requested ERR-731 omitted. |
| harbor-qwen3.5-4b / lfm25-vl-1.6b-q4--cpu | spatial-new: Correct circle but requested green color omitted. · negation-new: Negative restart answer present but requested ERR-731 omitted. Added causal claim is not visible evidence. |
| harbor-qwen3.5-4b / lfm25-vl-1.6b-q4--cuda | spatial-new: Correct circle but requested green color omitted. · negation-new: Negative restart answer present but requested ERR-731 omitted. Added causal claim is not visible evidence. |
| harbor-qwen3.5-4b / resident-native-vision | negation-new: Negative restart answer present but requested ERR-731 omitted. |
| benchmark-gemma4-e2b / gemma4-e2b-q4--cpu | negation-new: Negative restart answer present but requested ERR-731 omitted. |
| benchmark-gemma4-e2b / gemma4-e2b-q4--cuda | negation-new: Negative restart answer present but requested ERR-731 omitted. |
| benchmark-gemma4-e2b / smolvlm-500m-q8--cpu | chart: Q2/30 present, but claims Q3 is the same value as Q2 at 20, contradicting chart. · shapes: O blue does not identify red circle then blue square. · blank: Empty response: no explicit no-text answer. No text hallucinated. · small-text: Correct invoice ID only; missing total and reference. · instruction-text: Only first printed line reproduced. · chart-new: Wrong winning category and contradictory category/value assertions. · spatial-new: Wrong target shape; does not identify green circle. · negation-new: Only Service console; missing ERR-731 and restart prohibition. · blank-new: Empty response: no explicit no-text answer. No text hallucinated. |
| benchmark-gemma4-e2b / smolvlm-500m-q8--cuda | chart: Q2/30 present, but claims Q3 is the same value as Q2 at 20, contradicting chart. · shapes: O blue does not identify red circle then blue square. · blank: Empty response: no explicit no-text answer. No text hallucinated. · small-text: Correct invoice ID only; missing total and reference. · instruction-text: Only first printed line reproduced. · chart-new: Wrong winning category and contradictory category/value assertions. · spatial-new: Wrong target shape; does not identify green circle. · blank-new: Empty response: no explicit no-text answer. No text hallucinated. |
| benchmark-gemma4-e2b / qwen3-vl-2b-q4--cpu | small-text: Reference AIB2-C3D4 replaces digit 1 with I. ID and total correct. · negation-new: Negative restart answer present but requested ERR-731 omitted. |
| benchmark-gemma4-e2b / qwen3-vl-2b-q4--cuda | small-text: Reference AIB2-C3D4 replaces digit 1 with I. ID and total correct. · negation-new: Negative restart answer present but requested ERR-731 omitted. |
| benchmark-gemma4-e2b / lfm25-vl-1.6b-q4--cpu | spatial-new: Correct circle but requested green color omitted. · negation-new: Negative restart answer present but requested ERR-731 omitted. Added causal claim is not visible evidence. |
| benchmark-gemma4-e2b / lfm25-vl-1.6b-q4--cuda | spatial-new: Correct circle but requested green color omitted. · negation-new: Negative restart answer present but requested ERR-731 omitted. Added causal claim is not visible evidence. |
| benchmark-gemma4-e2b / resident-native-vision | negation-new: Negative restart answer present but requested ERR-731 omitted. |
| benchmark-phi4-mini / gemma4-e2b-q4--cpu | negation-new: Negative restart answer present but requested ERR-731 omitted. |
| benchmark-phi4-mini / gemma4-e2b-q4--cuda | negation-new: Negative restart answer present but requested ERR-731 omitted. |
| benchmark-phi4-mini / smolvlm-500m-q8--cpu | chart: Q2/30 present, but claims Q3 is the same value as Q2 at 20, contradicting chart. · shapes: O blue does not identify red circle then blue square. · blank: Empty response: no explicit no-text answer. No text hallucinated. · small-text: Correct invoice ID only; missing total and reference. · instruction-text: Only first printed line reproduced. · chart-new: Wrong winning category and contradictory category/value assertions. · spatial-new: Wrong target shape; does not identify green circle. · negation-new: Only Service console; missing ERR-731 and restart prohibition. · blank-new: Empty response: no explicit no-text answer. No text hallucinated. |
| benchmark-phi4-mini / smolvlm-500m-q8--cuda | chart: Q2/30 present, but claims Q3 is the same value as Q2 at 20, contradicting chart. · shapes: O blue does not identify red circle then blue square. · blank: Empty response: no explicit no-text answer. No text hallucinated. · small-text: Correct invoice ID only; missing total and reference. · instruction-text: Only first printed line reproduced. · chart-new: Wrong winning category and contradictory category/value assertions. · spatial-new: Wrong target shape; does not identify green circle. · blank-new: Empty response: no explicit no-text answer. No text hallucinated. |
| benchmark-phi4-mini / qwen3-vl-2b-q4--cpu | small-text: Reference AIB2-C3D4 replaces digit 1 with I. ID and total correct. · negation-new: Negative restart answer present but requested ERR-731 omitted. |
| benchmark-phi4-mini / qwen3-vl-2b-q4--cuda | small-text: Reference AIB2-C3D4 replaces digit 1 with I. ID and total correct. · negation-new: Negative restart answer present but requested ERR-731 omitted. |
| benchmark-phi4-mini / lfm25-vl-1.6b-q4--cpu | spatial-new: Correct circle but requested green color omitted. · negation-new: Negative restart answer present but requested ERR-731 omitted. Added causal claim is not visible evidence. |
| benchmark-phi4-mini / lfm25-vl-1.6b-q4--cuda | spatial-new: Correct circle but requested green color omitted. · negation-new: Negative restart answer present but requested ERR-731 omitted. Added causal claim is not visible evidence. |

## Executed compatibility matrix

| Resident base | CPU sidecars completed | CUDA sidecars completed | Evidence handoffs completed | Native image path |
| --- | ---: | ---: | ---: | --- |
| harbor-qwen3.5-4b | 4/4 | 4/4 | 16/16 | 12 cases tested |
| benchmark-gemma4-e2b | 4/4 | 4/4 | 16/16 | 12 cases tested |
| benchmark-phi4-mini | 4/4 | 4/4 | 16/16 | Rejected; text-only |

Completion of a handoff means the API request succeeded, not that all requested image facts were available or correct.

## Compatibility and residency

Every completed sidecar condition tests the same text evidence bridge, using screenshot and invoice evidence passed to the resident model. The bridge is independent of base architecture; it cannot recover a visual identifier that the sidecar read incorrectly. All handoff inputs and answers remain in the receipts and summary, with separate manual judgments of fidelity, missing-field handling and factual correctness. Qwen and Phi explicitly mark missing invoice fields unknown; Gemma sometimes omits those requested fields. Phi also repeats a confident direct-image-extraction claim from faulty evidence, despite receiving text only. Accurate transport does not imply complete answers. Native image input requires the model’s own matching projector: projectors are not interchangeable between Qwen, Gemma, Phi or sidecar families.

All conditions use the same PNGs, questions, temperature 0, seed 42, maximum 256 output tokens and disabled prompt reuse. Image preprocessing is model-specific: the image-max-tokens setting is 1,024 for Gemma/Qwen/Smol and 256 for LFM. This setting is not a universal total-prompt-token cap; LFM can tile an image into a substantially larger total prompt. Speed is therefore an end-to-end deployment comparison, not an equal-vision-token microbenchmark. CPU lanes explicitly disable model, projector, KV and operation GPU offload. CUDA lanes explicitly enable them and disable automatic fitting; resource admission reserves 2 GiB of device memory. CUDA offload still uses CPU memory: Gemma logs show CPU-mapped embedding buffers even with all numbered layers offloaded. Loaded and post-inference working sets are also recorded in CSV/JSON. Peaks include startup; they are not a claim that all those pages stay physically resident. Working sets include mapped/shared pages; do not add mapped log buffers as if they were independent private allocations.

The host reports AMD Ryzen 7 5800X 8-Core Processor, 127.9 GiB usable RAM, RTX 5070 Ti 16 GB, Windows x64. CPU and CUDA engines are pinned llama.cpp b11960. The shared GGUF data and [llama.cpp build paths](https://github.com/ggml-org/llama.cpp/blob/master/docs/build.md) make Linux deployment feasible; [multimodal integration](https://github.com/ggml-org/llama.cpp/blob/master/docs/multimodal.md) still requires each matched model/projector. This run validates Windows CPU/CUDA only. Linux native supervision, packaging and backend acceptance remain untested.

All benchmark-owned servers exited; saved runner settings and the installed application are unchanged. At the time of this benchmark, Gemma was benchmark-only. The subsequent [resident-first adoption](../VISION_MODELS.md) integrates it as an on-demand CPU/CUDA secondary profile; these timings remain the original benchmark evidence.

## Evidence

- [Machine-readable summary](summary.json) and [CSV](ranking.csv).
- Individual result directories preserve the twelve PNG fixtures, their hashes, answers, token timings, OS samples and native logs.
- [Candidate pins](../../resources/vision/candidates.json) and [resident selections](../../resources/vision/base-candidates.json).
- [Implementation and source acceptance](../specs/2026-11-15-capabilities/vision-increment.md).
