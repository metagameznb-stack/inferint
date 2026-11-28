# Live answer grounding run

Completed 2026-11-17T10:24:47.825Z: **200/200** live answer attempts using the existing local **Qwen3.5-4B Q4_K_M** model on GPU, a 32,768-token context and a 1,024-token reply budget. Reasoning was disabled, temperature zero and native seed 42.

The model received the fixed grounding instruction, each question and its exact saved Brimstone hybrid excerpts. It did not receive gold claims or answerability labels. This is live answer generation over frozen retrieval results; it does not exercise live model-directed search/read calls or concurrent embedding/chat inference.

| Measurement | Result |
|---|---:|
| Scheduled / generated answers | 200 / 200 |
| Request errors | 0 |
| Suspected token-limit answers | 1 |
| Answer-stage p50 / p95 | 2.64 s / 4.84 s |
| Complete run, excluding model startup | 568.1 s |
| Maximum measured input | 7726 tokens |
| Exact offered citation targets, delimiter-aware | 249/254 (98.03%) |
| Citation targets outside the supplied excerpts | 5 |
| Corpus-answerable answers with no source URL | 39/160 |
| Answers with Markdown source links | 32/200 |

Reply-limit flags: campaigns-and-variants-09. The flagged campaigns-and-variants-09 answer repeats a citation line until the output budget is reached. Its raw output is retained and it remains in the scheduled denominator. The runner returns a nonzero status for this warning; it does not mean the 200 attempts were discarded.

## Citation-checking limitation

The frozen checker counted closing Markdown backticks as URL characters in some bare code-formatted citations. The separate diagnostic recovered **128** exact offered targets by recognizing syntax delimiters. It does not repair wrong source IDs, offsets or actual link hrefs. The original frozen report is retained unchanged. Bare/code-formatted URL identity and compliance with the requested Markdown citation style are reported separately.

URL identity is a mechanical check. A valid citation can support an incorrect claim, and an answer without URLs may be an appropriate abstention. These counts are not semantic citation precision, factual accuracy or hallucination rates.

## Current conclusion

The live generation pipeline completed and produced reviewable answers. Citation presence and formatting need attention in the answer stage. The accepted Qwen embedding and general retrieval configuration remain unchanged. Answer correctness, semantic citation support and appropriate abstention still require independent review of all 200 answers; their final scores remain pending.

All accepted implementation and frozen-input hashes matched, completed answer/session seals verified, and the benchmark-owned local model server stopped. No installed application profile was changed. The exposed Brimstone question set is not a fresh acceptance holdout.

[Summary](live-run-01/summary.json) · [Original frozen report](live-run-01/original-report.json) · [Delimiter-aware diagnostics](live-run-01/link-diagnostics.json) · [Integrity record](live-run-01/integrity.json)

Full generated answers and the pending independent-review packet remain in ignored local cache:

- [Answers](../../../.cache/memory-grounding/live-run-01/answers/answers.jsonl)
- [Review packet](../../../.cache/memory-grounding/live-run-01/answers/review-packet.jsonl)
- [Model launch receipt](../../../.cache/memory-grounding/live-run-01/launch.json)
- [Lifecycle receipt](../../../.cache/memory-grounding/live-run-01/lifecycle.json)
