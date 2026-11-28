# Embedding model footprint benchmark

Recommended compact near-best-quality payload: **bge-iq4_xs**. It adds **53.54 MB** of model/runtime files (**36.05 MB** ZIP), scores **71.55 nDCG@10**, and is **0.71 percentage points** below the best observed ranking score. The smallest tested payload is **minilm-iq4_xs** at **47.55 MB**, scoring **70.83**. These are measurements on the specified reduced-corpus workload, not universal quality guarantees.

The choice applies the [pre-result protocol](PROTOCOL.md): select the smallest added-file payload within one absolute nDCG@10 point of the best observed candidate, then inspect memory, latency and uncertainty. Point-estimate Pareto status and paired bootstrap intervals are in [the complete JSON](results.json) and [CSV](results.csv). Scores are ranking metrics scaled to 0–100, not percentages of answers factually correct.

## Measured candidates

| Candidate | Weights MB | Added files MB | ZIP MB | nDCG@10 | Peak RAM MiB | Query p50/p95 ms |
|---|---:|---:|---:|---:|---:|---:|
| minilm-iq4_xs | 19.28 | 47.55 | 30.27 | 70.83 | 53.2 | 3.2 / 19.9 |
| minilm-q4_k_m | 21.00 | 49.27 | 31.91 | 70.61 | 52.2 | 3.6 / 25.5 |
| minilm-q8_0 | 25.01 | 53.28 | 35.54 | 71.25 | 52.7 | 3.1 / 24.0 |
| bge-iq4_xs | 25.27 | 53.54 | 36.05 | 71.55 | 64.0 | 7.1 / 39.5 |
| minilm-onnx-int8 | 23.05 | 56.25 | 29.78 | 71.12 | 183.2 | 3.2 / 23.3 |
| bge-q4_k_m | 29.09 | 57.35 | 39.69 | 71.73 | 61.9 | 8.2 / 51.9 |
| bge-q8_0 | 36.69 | 64.96 | 46.49 | 72.26 | 65.5 | 6.6 / 45.6 |
| bge-onnx-int8 | 33.81 | 67.26 | 35.29 | 71.52 | 195.2 | 6.2 / 40.5 |
| minilm-f16 | 45.95 | 74.22 | 54.04 | 71.25 | 72.0 | 3.7 / 30.2 |
| bge-f16 | 67.58 | 95.85 | 73.47 | 72.23 | 94.0 | 8.5 / 59.0 |
| minilm-onnx-f32 | 90.41 | 123.61 | 95.16 | 71.24 | 245.1 | 4.2 / 28.3 |
| bge-onnx-f32 | 133.09 | 166.54 | 88.12 | 72.22 | 287.2 | 8.7 / 54.1 |

![Measured size and ranking quality, with sampling uncertainty](footprint-quality.png)

## Quality tradeoff and uncertainty

Best observed macro score: **bge-q8_0**, **72.26**. The selected compact candidate's paired difference versus that reference is **-0.71 points**, with a **95% bootstrap interval [-1.59, +0.08]**. We use 5,000 paired bootstrap resamples stratified by dataset (40 queries per dataset). These intervals describe query sampling variability on these fixed reduced corpora; they do not cover runtime-to-runtime variance, model selection bias, or generalization to private project notes. The one-point tier uses the predeclared point-estimate rule and does not establish statistical equivalence.

**minilm-f16** misses the one-point tier by only **0.013 points**; that mechanical cutoff is not evidence of a meaningful quality difference. **minilm-onnx-f32** misses the one-point tier by only **0.016 points**; that mechanical cutoff is not evidence of a meaningful quality difference. **minilm-q8_0** misses the one-point tier by only **0.008 points**; that mechanical cutoff is not evidence of a meaningful quality difference.

| Dataset | Recommended | Best overall candidate | Difference (points) |
|---|---:|---:|---:|
| scifact | 90.01 | 91.29 | -1.28 |
| nfcorpus | 43.09 | 43.05 | +0.04 |
| fiqa | 79.93 | 82.13 | -2.20 |
| arguana | 88.18 | 88.26 | -0.08 |
| scidocs | 56.55 | 56.56 | -0.01 |

Point-estimate size/quality Pareto candidates: **minilm-iq4_xs**, **minilm-q8_0**, **bge-iq4_xs**, **bge-q4_k_m**, **bge-q8_0**. A lower-bit variant can score slightly higher on a finite test set without proving that quantization improves retrieval.

“Added files” includes the exercised CPU inference runtime, weights, and ONNX tokenizer/host prototype where needed. ZIPs use DEFLATE level 9. The existing Electron/Node host, Windows/CRT prerequisites, source text and full app installer are excluded. This is an incremental payload comparison, not a promise that a bare Windows installation needs no prerequisites. Peak RAM is sampled backend working set; peak private commitment is separate in the CSV. Query latency includes local HTTP embedding and response validation, not tokenization, vector ranking or Inferint's per-call process/authority checks. Startup uses a warm filesystem cache. Python is measurement tooling, not part of the proposed shipped payload.

## Workload and controls

- AMD Ryzen 7 5800X, 8 physical / 16 logical cores; four inference threads, four-passage batches, one model at a time, CPU only. No existing inference service or installed app profile changed.
- 200 test queries: 40 each from SciFact, NFCorpus, FiQA, ArguAna and SCIDOCS. Include every positive document for these queries plus 500 fixed random non-positive distractors per dataset. Totals: 3,642 documents and 6,611 passages. This is substantially smaller than full BEIR and should not be compared directly to leaderboard scores.
- Common 220-token document windows, 32-token overlap and maximum-cosine passage-to-document aggregation. No document coverage is silently dropped. Query content is capped at 220 tokens for all candidates; 21 ArguAna queries are shortened. BGE uses its retrieval prefix and CLS pooling; MiniLM uses mean pooling and no prefix.
- Shared vocabulary verified. The small JS WordPiece prototype matches the HF tokenizer on all 3,842 selected documents/queries. This does not claim universal tokenizer edge-case or production-adapter qualification.
- GGUF F16 and ONNX FP32 reference embeddings agree with minimum cosine above 0.99999 on eight public setup probes. Quantized artifacts are then evaluated on the same frozen queries; no model-specific test tuning is performed.
- All outputs are checked for count, dimension, finite values and norm. Hand-calculated ranking metrics and preservation of all selected gold labels are checked. Every result binds to the same evaluation/protocol SHA-256.

All candidates produce 384-dimensional normalized float32 vectors. The raw vector index is therefore the same **10.15 MB** for this corpus; encrypted storage/metadata adds overhead. Smaller weight files do not reduce that index. The existing application's corpus/source budgets and end-to-end M2 gates are separate from this direct backend benchmark.

## Precision and runtime caveats

Q8_0 and Q4_K_M are locally derived from each family's pinned F16 reference with llama.cpp build 11960. Some BERT tensors fall back to other precisions: the Q4 name is not a claim that every weight uses four bits. IQ4_XS uses separately published converter artifacts; both omit token-type-count metadata and are run with `tokenizer.ggml.token_type_count=int:2`, matching upstream configuration. Their weights are unchanged, but converter differences mean this is an artifact comparison rather than a pure causal test of bit width.

ONNX inference uses the CPU provider in onnxruntime-node 1.31.1. BGE dynamic UINT8 quantization is produced by ONNX Runtime Python 1.32.0; MiniLM INT8 is the publisher's AVX2 artifact. The CPU-only ONNX package is tested without optional DirectML/DXCompiler DLLs. The GGUF payload includes generic x64 and AVX2 CPU backends. These are tested file sets, not custom minimal-runtime builds; additional build-time reductions may be possible but are not measured here.

## Evidence and next step

Use [results.json](results.json), per-query [run records](runs/), the [frozen selection](evaluation-selection.json), hashes/manifests and [run log](run.log) to reproduce or audit the comparison. The model binaries, isolated tooling and candidate ZIPs remain under `.cache/embedding-benchmark`; nothing is enabled as an installed default.

Before shipping, integrate the selected pinned artifact into Inferint's owned-runtime lifecycle, validate full tokenizer/provider behavior, retain applicable licenses/notices, test fresh Windows deployment and run the app-specific grounding/deletion/permission acceptance suite. This benchmark does not qualify generated-answer accuracy, multilingual use, real-user corpora, Linux or the complete M2 milestone.

Dataset source: [BEIR](https://github.com/beir-cellar/beir), using the official [BeIR Hugging Face datasets](https://huggingface.co/BeIR). Model sources and revisions are linked in the asset manifests: [BGE](https://huggingface.co/BAAI/bge-small-en-v1.5), [MiniLM](https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2), [SciTools BGE GGUF](https://huggingface.co/SciTools/embedding), [second-state MiniLM GGUF](https://huggingface.co/second-state/All-MiniLM-L6-v2-Embedding-GGUF), and the [BGE](https://huggingface.co/cstr/bge-small-en-v1.5-GGUF) / [MiniLM](https://huggingface.co/cstr/all-MiniLM-L6-v2-GGUF) IQ4_XS artifacts.

## Actual project provider check

The actual `LlamaEmbeddingProvider` successfully probed **bge-iq4_xs** and embedded eight independent query strings through its real Windows process identity, file, tokenizer and behavior guards. Initial probe: **1182 ms**. Guarded query p50/p95: **774 / 796 ms**. These eight smoke-test calls are separate from the 200-query raw-backend latency measurements; they include the current adapter's repeated checks and have a much smaller sample. This confirms direct provider compatibility, not full chat or answer-grounding acceptance. See [the probe record](project-provider-probe.json).
