# Topic memory acceptance corpus: Magic Comprehensive Rules

The selected target body of knowledge is the official English **2026 Magic: The Gathering Comprehensive Rules**, specifically the edition effective **2026-11-06** linked from the publisher's rules page when selected on 2026-11-16. The exact URL, file length and SHA-256 are fixed in [corpus.json](corpus.json). Do not follow a later “latest rules” link or silently substitute a mirror in an existing run.

## Corpus and import

Use the **whole document** in one isolated benchmark Memory Space: introduction, contents, all nine numbered sections, examples, glossary and credits. Five evaluation topics are reporting slices within that single shared corpus; they do not limit retrieval to the relevant chapter. Cross-references and irrelevant material remain available as realistic distractors.

Run `node scripts/prepare-mtg-memory.cjs`. The script downloads the pinned official TXT only if absent, verifies the original bytes, decodes strict UTF-8, and partitions the document into ordered app-sized text sources. Raw source ranges cover the complete decoded file without gaps; only outer whitespace is trimmed to match the app's import contract. Rule spans retain global document offsets, source-relative offsets and their numbered IDs. Every numbered paragraph must remain intact in a source. The original and generated text stay in ignored `.cache/topic-memory-mtg`; the full rules are not included in the application distribution.

Use the actual MemoryService import path and existing source/chunk limits. Do not raise limits, discard examples or preselect relevant rules to make the corpus fit. Keep raw-document hashing separate from imported-source hashing. An app citation's character offsets must map back to the pinned source span and rule number. Preserve ordinary app chunking and the existing Qwen query/document recipe for the first baseline.

## Evaluation design

Prepare **200 new held-out questions**, 40 for each area:

1. Timing, priority, costs and casting.
2. Turn structure and combat.
3. Abilities, continuous effects, layers, replacement and prevention effects.
4. Objects, zones, characteristics, counters, copies and tokens.
5. Multiplayer, Commander and other variants.

Within each area, target 32 answerable questions (8 identifier lookups, 12 paraphrases, 8 interactions/exceptions and 4 false-premise corrections) plus 8 unanswerable questions. Every answerable question needs manually reviewed support rule IDs, required answer claims and relevant exceptions. Prefer scenarios defined in the question to reliance on unprovided card text. Novel 2026 rule content is eligible after it has been verified in this pinned edition.

The [15 development questions](development.json) are separate setup fixtures and are **not** held-out results. Author and freeze the 200 evaluation questions, support annotations, rubric and hashes before observing their retrieval results. Do not create a test set from whichever queries the chosen model already answers correctly. If evaluation results guide changes, record the exposure and use a fresh final holdout. Human rules adjudication remains required for answer-support labels; a model judge alone is not acceptance.

The full CR includes cards and examples, but it is not the Oracle database, banned/restricted list, Magic Tournament Rules, Infraction Procedure Guide or a record of an actual game. Unanswerable questions can require these missing sources, an unspecified board state or an unavailable historical revision. A response may explain a general rule while explicitly declining an unsupported specific conclusion. A high similarity score is not proof that a question is answerable. Do not manufacture an earlier edition to simulate a rules change; genuine cross-edition tests need a separately pinned source and explicit version scope.

## Measurements and gates

Compare keyword-only and Qwen Q8 hybrid retrieval on identical imported sources and questions. Capture the actual app's returned evidence budget (currently at most eight excerpts); report Recall@8 and full required-rule coverage@8 as primary retrieval measurements. Do not call this Recall@10 or silently enlarge the production evidence budget. A separately labeled candidate-stage Recall@10 measurement may be added. Multi-rule questions must report missing support even if one relevant rule was found.

Report per-topic results and query-level evidence IDs, source hashes, rule coverage, citation validity, grounded answer accuracy, unsupported conclusions, appropriate insufficiency and latency. Proposed acceptance targets remain 0.90 retrieval recall at the measured cutoff, 0.95 citation-support precision and under 5% unsupported factual answers on the unanswerable set. These are targets, not achieved scores. Benchmark authorship is not independent human adjudication.

Exercise the normal memory tool/citation path with an explicitly selected local chat model for grounding. Mark lexical/import checks, real embedding checks, controlled chat fixtures and real chat answers separately. No hosted embedding API is allowed. Keep the benchmark isolated from the owner's saved spaces. Add an unselected distractor space for zero-leakage negative checks; do not claim this single-owner check establishes future multi-user/audience ACLs.

Measure indexing time, source/vector counts, guarded search p50/p95, GPU memory and the effect on concurrent chat. The roughly one-megabyte rules document is a bounded project corpus, not a 50,000-chunk scale qualification. Confirm background indexing pauses without lost progress when chat starts. Record cancellation, restart, source correction and forgetting checks separately from answer quality.

## Current status

Corpus selection, preparation and the first [200-question retrieval run](RESULTS.md) are complete. The [full-document import check](import-check.json) passed: 13 sources, 760 chunks, 3,182 numbered rule spans, persistent source hashes, direct tool citation reads and an unselected-space exclusion check. The 15 development questions remain separate from the frozen 200-question set. Questions and agent-authored support claims were frozen before evaluation queries; independent human rules adjudication is pending. The retrieval run did not meet the proposed 90% mean required-rule coverage target. Real chat answers, semantic citation-support grading, concurrent GPU/chat performance and M2 acceptance remain open. This set is now exposed and must not be presented as a fresh final holdout after tuning.
