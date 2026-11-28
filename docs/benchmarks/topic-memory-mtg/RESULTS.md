# MTG rules memory benchmark — run 01

Completed 2026-11-17T03:48:31.933Z. Full pinned corpus: **760 chunks**, **760 vectors**, Qwen3 Embedding 0.6B Q8, GPU, 1,024 dimensions. **200 frozen questions**, 160 answerable and 40 outside the available evidence. All 400 paired searches completed through the real memory services and guarded provider. No chat answers were generated.

## Retrieval results

| Metric | Keyword | Qwen hybrid |
|---|---:|---:|
| Mean required-rule recall in 8 excerpts | 65.63% | 81.25% |
| All required rules covered | 62.50% | 78.75% |
| Any complete support rule found | 68.75% | 83.75% |
| Search p50 | 32.6 ms | 927.8 ms |
| Search p95 | 41.4 ms | 994.3 ms |

Recall means **complete character coverage of each annotated rule paragraph**, using the union of the returned source spans. It is a reproducible retrieval proxy, not factual answer accuracy. A partially retrieved paragraph may still contain an answer but does not count here. Hash/offset-valid citations do not establish semantic citation-support precision.

Paired mean recall improvement: **15.63 percentage points**; stratified query-bootstrap 95% interval **[9.38, 22.19] percentage points**. This interval excludes annotation uncertainty and dependence from repeated support rules.

| Area | Keyword rule recall | Qwen hybrid rule recall | Qwen full support |
|---|---:|---:|---:|
| timing-and-casting | 35.94% | 59.38% | 53.13% |
| turns-and-combat | 73.44% | 90.63% | 90.63% |
| abilities-and-effects | 57.81% | 79.69% | 78.13% |
| objects-zones-and-characteristics | 71.88% | 85.94% | 81.25% |
| multiplayer-and-commander | 89.06% | 90.63% | 90.63% |

| Question kind | Keyword rule recall | Qwen hybrid rule recall |
|---|---:|---:|
| identifier | 85.00% | 82.50% |
| paraphrase | 58.33% | 83.33% |
| interaction | 57.50% | 73.75% |
| falsePremise | 65.00% | 87.50% |

## Resources and integrity

Index construction took **615.9 seconds**, including the deliberate pause/resume check and the normal per-source identity/behavior checks. GPU activity was idle apart from the benchmark and ordinary host processes; concurrent real chat was not tested.

Whole-GPU memory: first observation **1490 MiB**, sampled peak **2665 MiB**, increase **1175 MiB**. These are sampled system totals, not isolated model VRAM.

All 400 search records passed source-hash, citation-offset and independently recomputed rule-coverage checks. Unselected distractor evidence was excluded. Simulated chat activity paused indexing, explicit resume preserved committed work without duplicate vectors, stored evidence survived a runtime restart, and the owned Qwen server stopped.

## Limits and next action

On the 40 unanswerable questions, keyword search returned evidence for **40**, and Qwen hybrid for **40**. The current insufficiency flag means “no excerpt found”; it is not an answerability classifier. This does **not** measure hallucination or unsupported-answer rate.

The 200 questions and support claims were agent-authored from the pinned rules and frozen before query outputs; independent human rules adjudication is pending. The 15 development questions were excluded. There are 134 distinct support rules, so the question observations are not fully independent. The five areas share the same full-document distractor corpus.

The proposed 90% recall target is **not met on this provisional annotation set**. Grounded answer accuracy, semantic citation precision, unsupported-answer rate and concurrent chat latency remain unmeasured. No M2 acceptance or packaged-release claim follows from this run. Results are now exposed; changes informed by them need a fresh final holdout.

Inspect [query records](run-01/queries.jsonl), [result](run-01/result.json), [independent verification](run-01/verification.json), [human-review worksheet](run-01/adjudication.csv), [frozen questions](evaluation.json), [freeze record](evaluation-freeze.json), and [protocol](PROTOCOL.md).
