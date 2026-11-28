# Accepted local memory retrieval configuration

Accepted by the project owner on **2026-11-17**. The current model and general text retrieval configuration are the project baseline; this model, quantization and retrieval tuning round is closed. The decision accepts the observed quality, footprint and latency tradeoff for current work.

## Configuration

- **Qwen3 Embedding 0.6B Q8_0**, full 1,024-dimensional normalized float32 vectors, cosine similarity and last-token pooling. Keep the pinned publisher revision, artifact hashes, query instruction, empty document prefix and 2,048-token app input budget in [the model/runtime inventory](../../src/memory/qwen-model.json).
- **Local hybrid retrieval**, with reciprocal-rank fusion (`k = 60`), up to 40 keyword and 40 vector candidates per selected space, and at most eight returned excerpts. No reranker is part of this baseline.
- **General text structure**, using `paragraph-section/2`: a 1,600-character chunk target, 3,200-character maximum stored chunks, 160-character overlap when splitting a block, 6,000-character expanded excerpts and 4,096 structural metadata blocks per source. Character offsets are UTF-16 code units. Exact identifiers, paragraph completion, overlap suppression and bounded one-hop context remain enabled across text domains.
- At most two supplemental excerpts, derived from the first three primary hits. References resolve only within the originating selected Memory Space and current source revisions. Ambiguous references remain unresolved. Preserve source isolation, explicit generation activation, existing storage budgets and source citations.
- **Pinned llama.cpp b11960 / 8642541b2**, with explicit GPU or CPU selection and no automatic mode substitution. Keep protected loopback access, artifact/process/tokenizer checks, owned-process cleanup and chat-triggered background GPU indexing pause. The CPU payload is staged for packaging; CUDA is a separate local installation. See [setup and operation](../QWEN_MEMORY.md).

The [machine-readable freeze](2026-11-17-memory-retrieval.json) records the exact implementation, inventory and evidence hashes. It is a decision record, not a new runtime profile or an automatic activation mechanism. Existing saved chunks retain their recorded recipe; accepting this baseline does not re-import sources or rebuild indexes.

## Evidence for acceptance

The [Brimstone run](../benchmarks/brimstone-reference/RESULTS.md) used the unchanged implementation and 200 frozen questions across five topic areas. Qwen hybrid achieved **91.35% mean annotated support-span recall@8**, **90.00% complete support coverage** on 160 answerable questions, and approximately **1.00 second p95** guarded service search latency. All 400 paired retrieval records passed independent rescoring and citation/range checks. These are retrieval measurements on provisional support annotations; independent human label review and generated-answer quality remain separate work.

[General text qualification](../qualification-memory-structure/README.md) includes real Qwen GPU retrieval, desktop integration and **471 passing regression tests**. The earlier [MTG result](../benchmarks/topic-memory-mtg/RESULTS.md), measured before the structure changes, remains intact as a historical baseline. The corpora and annotations differ, so their scores are not a controlled before/after comparison.

## Work after this decision

Use this configuration for subsequent integration and answer-grounding work. Next, evaluate generated answers, citation support and appropriate abstention when the retrieved text does not answer a question. Review support annotations independently. Resume model, quantization, reranker or ranking experiments only as a separate future change with new evidence and a fresh holdout for acceptance claims.

This decision applies to the source preview. Packaged distribution, concurrent chat resource qualification and the remaining M2 acceptance work retain their existing status; the installed 0.23.0 application is unchanged.
