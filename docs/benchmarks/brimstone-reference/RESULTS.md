# Brimstone repository retrieval benchmark

Completed 2026-11-17T09:45:09.602Z. [Source repository](https://github.com/templebay33/brimstone_reference) pinned to [5985839](https://github.com/templebay33/brimstone_reference/tree/5985839d18da7050e44bf518c0f13d8690ea75f5). All **21 text files**, **1,525,098 raw bytes**, **22 unique imported sources** and **754 chunks/vectors** were included. The app split oversized files at source limits and deduplicated identical import parts with recorded aliases.

The unchanged general retrieval implementation ran **200 fresh questions**: 160 answerable and 40 requiring missing evidence across five topic areas. All 400 paired searches used the real RuntimeStore/MemoryService/SemanticMemory pipeline, local Qwen3 Embedding 0.6B Q8 on GPU, native ownership/identity checks, full 1,024-dimensional vectors and the ordinary eight-excerpt limit. No chat model or generated-answer scoring was used.

| Metric | Keyword | Qwen hybrid |
|---|---:|---:|
| Mean annotated support-span recall@8 | 70.21% | 91.35% |
| All required support covered | 66.88% | 90.00% |
| At least one complete support unit | 73.75% | 92.50% |
| Guarded service search p50 | 37.3 ms | 948.7 ms |
| Guarded service search p95 | 47.2 ms | 1003.2 ms |

The paired recall improvement is **21.15 pp**; stratified query-bootstrap 95% interval **[15.10 pp, 27.50 pp]**. Repeated source facts, duplicate passages and annotation uncertainty are not accounted for by this interval.

| Topic | Keyword recall | Qwen hybrid recall | Hybrid complete support |
|---|---:|---:|---:|
| core-rules | 53.13% | 90.63% | 90.63% |
| heroes-and-items | 79.69% | 87.50% | 84.38% |
| enemies-and-map-reference | 72.92% | 91.15% | 87.50% |
| worlds-lore-and-products | 68.75% | 90.63% | 90.63% |
| campaigns-and-variants | 76.56% | 96.88% | 96.88% |

| Question kind | Keyword recall | Qwen hybrid recall |
|---|---:|---:|
| named | 70.00% | 92.50% |
| paraphrase | 66.67% | 90.00% |
| interaction | 73.33% | 90.42% |
| falsePremise | 75.00% | 95.00% |

## Measurement definition

Recall requires complete character coverage of each frozen support section, paragraph or OCR span by the union of returned excerpts. Exact copies of the same support passage in compiled or duplicate files were frozen as equivalent alternatives before retrieval. This avoids penalizing byte-identical alternate evidence, but unannotated paraphrases elsewhere may still count as misses. The metric is a strict retrieval proxy, not factual answer accuracy or semantic citation precision.

The proposed 90% support-recall target is **met on this provisional annotation set**. This corpus and its support granularity differ from the MTG benchmark, so the two percentages are not a controlled before/after comparison.

## Integrity, resources and limits

Indexing took **611.0 seconds**, including normal per-unit ownership/behavior guards. Whole-GPU memory started at **1490 MiB** and peaked at **2665 MiB** (sampled increase **1175 MiB**). These totals include host/display activity. Search timing excludes desktop rendering/IPC and post-search benchmark verification. Concurrent real chat was not measured.

All **400** records passed independent support-coverage rescoring, source-hash/range checks and citation validation. Unselected distractor-space evidence was excluded, and the benchmark-owned server stopped. Corpus Git blob IDs, SHA-256 hashes, implementation hashes and the question freeze are retained. No product source or retrieval setting changed during this run.

Both methods returned some source text on 40/40 hybrid and 40/40 keyword evidence-gap questions. A nonempty result is not evidence that such a question is answerable. No unsupported-answer or hallucination rate is inferred.

The corpus is a repository of reference claims, drafts, fan material, generated examples, an existing quiz and other game references; it is not a current official-rules authority. Fresh evaluation questions were authored from the pinned sources rather than copied from the existing quiz, but facts naturally overlap. Independent human support adjudication remains pending. The raw corpus remains in ignored local cache and is not added to the app bundle; no fine-tuning was performed.

The frozen set is now exposed. Any changes informed by these results require a new final holdout for acceptance claims. Neither generated-answer quality nor general cross-domain acceptance is established here.

[Full result](run-01/result.json) · [Query records](run-01/queries.jsonl) · [Independent verification](run-01/verification.json) · [Human-review anchors](run-01/adjudication.jsonl) · [Frozen questions](evaluation.json) · [Corpus manifest](corpus.json)
