# Magic Comprehensive Rules memory benchmark

The target knowledge corpus is the official English 2026 Magic: The Gathering Comprehensive Rules, pinned to the edition effective **November 6, 2026**. [Publisher rules page](https://magic.wizards.com/en/rules) · [Pinned TXT](https://media.wizards.com/2026/downloads/MagicCompRules%2020261106.txt) · [Exact corpus manifest](corpus.json).

The downloaded file is 985,613 bytes with SHA-256 `524f5195a1e5f54bb13c735edf399ac717a4458e2713f398d1a3e6877186b829`. The full original remains in the ignored `.cache/topic-memory-mtg` directory; rules text is not added to the application bundle. The prepared text sources and detailed rule-offset index are cached there too.

Preparation produced **13 sources, 760 app chunks and 3,182 numbered rule paragraphs**. All document sections, examples and the glossary are retained. The source partition covers the complete decoded document, preserving line endings and removing only the UTF-8 BOM and source-edge whitespace required by the import contract.

The [import check](import-check.json) passed with the real encrypted RuntimeStore and memory services: all rule spans round-trip, source hashes survive restart, direct memory-tool citation reads work, tampered editions are rejected, and an unselected distractor space is excluded. It uses a fresh isolated benchmark store and does not alter the owner's memory spaces. It invokes neither Qwen nor a chat model.

```powershell
node scripts/prepare-mtg-memory.cjs
node scripts/qualify-mtg-corpus.cjs
```

The first [200-question retrieval benchmark is complete](RESULTS.md): **81.25% mean required-rule coverage for Qwen hybrid versus 65.63% for keyword search** at the normal eight-excerpt budget. Qwen's full required-rule coverage was 78.75%, search p95 was 994.3 ms and indexing took 615.9 seconds. The 90% recall target was not met. The score requires full paragraph character coverage and is a retrieval proxy, not answer accuracy.

The [questions](evaluation.json) and [hash freeze](evaluation-freeze.json) were written before any evaluation query ran. They are agent-authored with independent human support adjudication pending. The [15 development questions](development.json) were excluded. All 400 paired records were independently rescored, and runtime restart, source/citation integrity, scope exclusion, simulated chat-triggered indexing pause and owned-process shutdown checks passed. The [review worksheet](run-01/adjudication.csv) leaves human grading explicitly pending.

Reproduce with a fresh run directory in `scripts/benchmark-mtg-memory.cjs`, then run `node scripts/report-mtg-memory.cjs`. The runner uses the actual memory services, real guarded Qwen GPU provider, ordinary import/chunking and existing evidence limits; it does not use a chat model. Generated-answer grading and real concurrent chat GPU measurement remain pending. The question set is now exposed; use a new final holdout after any tuning. No M2 acceptance is claimed.

Card-specific Oracle text, current banned lists, tournament policy, undisclosed game states and unsupported historical editions are outside this corpus. Their absence is intentional evidence-insufficiency coverage, not a reason to invent a ruling.
