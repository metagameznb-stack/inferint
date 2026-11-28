# Expanded local embedding comparison

Highest observed quality: **qwen-q8** at **76.29 nDCG@10**. Smallest model/runtime payload within one point of that score: **qwen-q8**, **667.44 MB**. The rerun BGE Q8 baseline scores **72.23**. These are specific artifact measurements on the reused reduced-corpus test set, not a universal model ranking.

| Artifact / output | Dim. | Model MB | CPU payload MB | ZIP MB | Raw vector index MB | nDCG@10 | Delta vs BGE | CPU query p50/p95 ms | CPU peak RAM MiB |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| bge-q8 | 384 | 36.69 | 64.97 | 46.50 | 10.15 | 72.23 | +0.00 | 6.9 / 45.6 | 65.6 |
| leaf-int8 | 768 | 23.18 | 57.37 | 29.19 | 20.31 | 70.79 | -1.44 | 3.7 / 19.9 | 185.1 |
| leaf-int8-384 | 384 | 23.18 | 57.37 | 29.19 | 10.15 | 70.30 | -1.93 | 3.7 / 19.9 | 185.1 |
| granite-int8 | 384 | 52.48 | 88.12 | 51.06 | 10.15 | 74.85 | +2.62 | 6.6 / 50.8 | 294.4 |
| qwen-q8 | 1024 | 639.15 | 667.44 | 623.34 | 27.08 | 76.29 | +4.05 | 113.5 / 743.1 | 790.5 |
| qwen-q8-384 | 384 | 639.15 | 667.44 | 623.34 | 10.15 | 75.30 | +3.07 | 113.5 / 743.1 | 790.5 |
| leaf-fp32 | 768 | 91.51 | 125.70 | 96.68 | 20.31 | 70.83 | -1.40 | 5.1 / 28.9 | 242.7 |
| leaf-fp32-384 | 384 | 91.51 | 125.70 | 96.68 | 10.15 | 70.79 | -1.45 | 5.1 / 28.9 | 242.7 |
| granite-fp32 | 384 | 195.03 | 230.66 | 98.75 | 10.15 | 74.98 | +2.75 | 9.9 / 72.7 | 420.4 |
| granite-q8-gguf | 384 | 52.45 | 80.74 | 61.51 | 10.15 | 75.02 | +2.79 | 6.5 / 57.0 | 101.1 |

## Quality and uncertainty

| Artifact / output | Paired 95% delta vs BGE | SciFact | NFCorpus | FiQA | ArguAna | SCIDOCS |
|---|---|---:|---:|---:|---:|---:|
| bge-q8 | [+0.00, +0.00] | 91.29 | 43.04 | 82.13 | 88.26 | 56.45 |
| leaf-int8 | [-3.82, +0.84] | 89.13 | 44.73 | 77.39 | 89.79 | 52.91 |
| leaf-int8-384 | [-4.15, +0.29] | 88.95 | 45.02 | 75.80 | 89.79 | 51.96 |
| granite-int8 | [+0.09, +5.15] | 91.90 | 45.53 | 85.38 | 88.09 | 63.36 |
| qwen-q8 | [+1.82, +6.29] | 91.00 | 47.89 | 87.76 | 92.60 | 62.18 |
| qwen-q8-384 | [+0.42, +5.80] | 90.92 | 44.71 | 86.95 | 91.86 | 62.08 |
| leaf-fp32 | [-3.76, +0.87] | 89.15 | 44.51 | 79.21 | 89.79 | 51.51 |
| leaf-fp32-384 | [-3.81, +0.87] | 89.05 | 45.39 | 77.44 | 89.79 | 52.27 |
| granite-fp32 | [+0.30, +5.28] | 91.90 | 46.81 | 85.16 | 87.09 | 63.95 |
| granite-q8-gguf | [+0.33, +5.34] | 91.90 | 46.77 | 85.10 | 87.09 | 64.26 |

Five thousand paired bootstrap resamples are stratified by the five datasets (40 queries each). These describe query-sampling variation, not model-selection bias, pretraining overlap or generalization to private notes. Full query-level rankings and artifact hashes are retained in the adjacent JSON records. Point-estimate size/quality frontier: bge-q8, leaf-int8, qwen-q8, granite-q8-gguf.

## Measurement scope

- All models receive the same original source character spans and capped query content: 200 queries, 3,642 documents, 6,611 passages. Every full-source token window is verified against the old frozen selection. No model-specific document removal or additional passage truncation occurs. The existing 21 shortened ArguAna queries remain shortened for all models.
- Each model uses its own publisher tokenizer and documented prompt/pooling. LEAF uses exported mean pooling plus its learned 384→768 projection; raw hidden states are not mistaken for final embeddings. Granite uses the ONNX-community conversion, with its tokenizer verified against IBM source across the workload. Qwen uses the official Q8 GGUF, last-token pooling and EOS; its setup example differs by less than 0.003 cosine from the published reference.
- LEAF/Granite FP32 reference runs were declared before their evaluation scores were observed. INT8 and FP32 use identical prepared input IDs. Public setup cosine parity is recorded; quantized batch-vs-single outputs are not assumed to be numerically identical.
- BGE was rerun on the same reconstructed-text recipe. Boundary fragments can retokenize differently from the original full-source BGE token slices, so use this new baseline for direct deltas, rather than treating the previous 72.26 score as identical.
- Full output dimensions are primary. `-384` rows are fixed prefix truncation and renormalization of MRL-capable outputs, sharing the same inference timing/model files; they are not independent timed runs. They require an adapter that implements the cropped-vector recipe. Weight quantization does not itself shrink the vector index.
- All deployment performance figures are local CPU measurements using four inference threads and four passages per request. Qwen corpus throughput is a fixed 128-passage length-stratified sample; every other corpus timing covers all 6,611 passages. All candidates have 200 CPU query timing samples.
- Qwen’s full quality-vector scan uses the idle local RTX 5070 Ti and the same build-11960 Q8 artifact. Its CPU-only runtime is separately checked against GPU results on all 200 queries and 128 representative passages. CPU/GPU parity statistics are in results.json. Its GPU host-memory figure is not presented as CPU deployment RAM. This compute amendment avoids a roughly hour-long Qwen CPU corpus scan; the partial CPU run is preserved and is not treated as a completed quality result.
- Payload files include the exercised CPU runtime, model graph and every external-data file, tokenizer/config/JS library where required, host prototype and retained model/runtime notices. ZIP uses DEFLATE level 9 after timing runs. Existing Electron/Node, Windows/CRT prerequisites, source text, encryption/metadata overhead and the full app installer are excluded. No CUDA libraries are required in the proposed CPU payload.
- ONNX payloads are benchmark prototypes, not an implemented Inferint provider. The current application provider is llama.cpp-based. Model/tokenizer portability and actual provider/citation/permission behavior still need qualification before deployment. Tokenizer JS parity results below state known limits rather than assuming Python measurement tooling can be omitted without replacement.
- Measured backend RAM excludes the benchmark parent and full app. Warm-filesystem startups, single-host CPU timings and one run per artifact do not establish cross-machine or cold-boot performance.
- Reduced public corpora, reused test questions and maximum passage-to-document scoring are not full BEIR, generated-answer accuracy, multilingual testing, long-context testing or project-memory acceptance. A prospective winner needs fresh held-out project questions through the real evidence/citation path.

## Tokenizer deployment check

- leaf-int8: 0 mismatches / 6811 complete prepared strings between the proposed JS tokenizer and evaluated HF tokenizer. A nonzero count means that tokenizer path is unqualified; displayed files are a prototype, not an established production footprint.
- granite-int8: 1 mismatches / 6811 complete prepared strings between the proposed JS tokenizer and evaluated HF tokenizer. A nonzero count means that tokenizer path is unqualified; displayed files are a prototype, not an established production footprint.

## Reproduction and licensing

See the immutable [primary protocol](../CHALLENGERS-PROTOCOL.md), [reference plan](../CHALLENGERS-REFERENCE-PLAN.md), [Qwen computation amendment](../CHALLENGERS-QWEN-COMPUTE.md), frozen input hashes, asset manifest and setup checks. Model binaries, full vectors and prototype ZIPs stay under `.cache/embedding-benchmark/challengers`; no installed app/profile is changed. All inference is local.

LEAF, Granite and Qwen declare Apache 2.0 model licenses. Preserve the model cards, license, applicable notices and modification attribution when redistributing. Runtime and tokenizer dependencies have their own retained notices. The source/checkpoint/conversion revisions are in the asset manifest. This is a benchmark-package comparison, not a completed product release audit.

Primary sources: [LEAF](https://huggingface.co/MongoDB/mdbr-leaf-ir), [IBM Granite](https://huggingface.co/ibm-granite/granite-embedding-small-english-r2), [Granite ONNX conversion](https://huggingface.co/onnx-community/granite-embedding-small-english-r2-ONNX), [official Qwen GGUF](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B-GGUF).

## Supplemental native Granite artifact

The native Granite Q8 GGUF comparison was added after observing the INT8 result, specifically to measure reuse of the existing llama.cpp CPU runtime. No prompt, corpus or ranking settings were tuned. See [the supplemental plan](../CHALLENGERS-GRANITE-NATIVE.md), [pinned conversion](granite-native-asset.json) and [FP32/tokenizer setup checks](granite-native-setup.json). This artifact is a community conversion, not a publisher GGUF checkpoint.

The actual existing Inferint `LlamaEmbeddingProvider` also passed its native process/model/tokenizer/behavior probe and eight guarded query calls for Granite Q8 (384 dimensions). Guarded p50/p95: **956 / 987 ms**, separate from raw embedding timings. This is provider compatibility, not full evidence/citation or app-release acceptance. [Probe evidence](granite-provider-probe.json).

The GGUF runtime tokenizer differs from the evaluated publisher tokenizer on **0 / 6811** complete workload strings. [Native tokenizer evidence](granite-native-tokenizer-parity.json). A nonzero count would require qualification before claiming the string-input provider reproduces the measured token-input retrieval quality.

![Size, quality and paired uncertainty](footprint-quality.png)
