# BGE Q8 with compact local rerankers

Best reranker observed: **minilm**, **64.18** versus **72.26** for BGE Q8 alone. No tested reranker improves the macro score; retain BGE Q8 alone for this workload.

| Reranker | Weights MB | Combined files MB | Combined ZIP MB | nDCG@10 | Delta vs BGE Q8 | Rerank 40 p50/p95 ms | Reranker peak RAM MiB |
|---|---:|---:|---:|---:|---:|---:|---:|
| tinybert INT8 | 4.52 | 103.65 | 62.14 | 64.11 | -8.15 | 65 / 147 | 149.6 |
| minilm INT8 | 23.20 | 122.33 | 76.67 | 64.18 | -8.08 | 814 / 2075 | 342.7 |
| jina-tiny INT8 | 33.42 | 133.88 | 77.70 | 63.75 | -8.51 | 590 / 1618 | 266.8 |

## Uncertainty and domains

| Reranker | Paired 95% delta interval | SciFact | NFCorpus | FiQA | ArguAna | SCIDOCS |
|---|---|---:|---:|---:|---:|---:|
| tinybert | [-11.47, -5.01] | 87.64 | 39.54 | 63.63 | 79.87 | 49.88 |
| minilm | [-11.64, -4.57] | 86.23 | 43.95 | 71.17 | 66.76 | 52.79 |
| jina-tiny | [-12.07, -5.11] | 88.85 | 43.54 | 69.81 | 64.76 | 51.78 |

The fixed BGE top-40 candidate pool recalls **80.96%** of gold documents. Perfect ordering of those candidates would reach **87.92** nDCG@10. This is a label-based oracle ceiling, not an implemented model.

## Controls and limits

- 200 already observed test queries, 40 per reduced BEIR domain. Same BGE Q8 vectors and gold labels as the prior experiment. No inference API was used; all classifiers ran on the CPU in the exercised Node ONNX runtime.
- Equal fixed recipe for all three classifiers: retrieve 40 documents; score only each document’s winning passage; use raw cross-encoder logits with dense-rank tie breaks. Four CPU threads, four pairs per batch. No task-specific bypass, score blending or threshold tuning.
- Original frozen passage windows are verified against full-source token offsets. Boundary fragments are retokenized independently. Each reranker uses its own tokenizer, with 220 tokens per side; Jina has a different vocabulary. Additional truncation and affected-boundary counts are in the raw records.
- Public relevance-order probes, HF pair token/type encoding, finite logits and batch-order permutation checks passed. INT8 single-vs-batch logit differences are recorded, not assumed to be zero. This is not a comparison against FP32 reranker quality.
- Combined files include the BGE Q8 GGUF payload plus a second ONNX CPU runtime, classifier weights, tokenizer/host prototypes, model cards and retained notices. Existing Electron/Node, Windows/CRT prerequisites, source text, vector index and full app installer are excluded. Candidate ZIPs remain in `.cache/embedding-benchmark/rerankers`.
- The ONNX runtime alone adds about 33 MB before notices. A small classifier file does not imply the same small increase to the complete shipping package. Python is benchmark tooling and is excluded from the prototype payloads.
- Latency measures local HTTP reranking of 40 pretokenized pairs and response handling. It excludes BGE query embedding, dense scoring, tokenization and current app permission/process checks. RAM is the reranker backend only; BGE Q8 measured a separate 65.5 MiB peak. Their peaks must not be described as a concurrently measured total.
- Five thousand paired bootstrap resamples are stratified by domain. These reused public questions are not fresh held-out confirmation. Reduced-corpus scores are not full-BEIR results, generated-answer accuracy or confidence calibration.
- This report tests the fixed one-passage reranking recipe. It does not prove all rerankers are unhelpful; complete-document evidence, other models, training domains and task-specific evaluation could change the outcome.

## Redistribution and decision-model alternatives

All three measured reranker checkpoints declare Apache 2.0. Include the license and applicable notices; preserve attribution and mark modifications. The benchmark payloads include source cards and runtime notices, but are not a completed product release. See [the redistribution review](REDISTRIBUTION.md) for primary sources and the separate assessment of AnyJev, NanoJev and hosted Jev.

AnyJev is a permissively licensed framework that still needs a licensed backbone. NanoJev is substantially larger and trained for game decisions; its checkpoint redistribution grant needs clarification. Neither was substituted for a specialized reranker without a measured document-ranking evaluation. Hosted Jev is excluded by the user’s local-only requirement.

[Fixed protocol](RERANKER-PROTOCOL.md) · [Complete summary](reranker-results.json) · [Per-query records and artifact hashes](rerankers/)

## Tokenizer packaging check

The packaged Apache-licensed `@huggingface/tokenizers` 0.2.0 JS implementation reproduces the evaluated Python HF tokenizer pair IDs and token types for all 7996 unique pairs for TinyBERT and MiniLM (zero mismatches). This is workload-specific, not universal tokenizer certification.

For Jina, an explicit all-zero RoBERTa token-type correction is necessary. Even after that correction, **47 / 7996 pairs differ** between JS and Python. Jina quality/timing above uses the correct publisher Python tokenizer and native local ONNX inference; no JS mismatches affected those measured scores. Its candidate ZIP is therefore an **unqualified prototype**, and its displayed size is not a validated Python-free deployment promise. A faithful tokenizer implementation and fresh parity check would be needed to ship it; this work is not justified by the negative quality result. See [the pre-scoring format correction](RERANKER-JINA-SETUP.md) and [parity records](rerankers/tokenizer-parity.json).
