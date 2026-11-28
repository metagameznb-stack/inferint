# Brimstone repository memory benchmark

The requested test on [templebay33/brimstone_reference](https://github.com/templebay33/brimstone_reference) is complete. The corpus is pinned to commit `5985839d18da7050e44bf518c0f13d8690ea75f5` rather than a moving branch.

See [results and limitations](RESULTS.md), [raw result](run-01/result.json), [independent rescoring](run-01/verification.json), [question freeze](evaluation-freeze.json) and [human-review source anchors](run-01/adjudication.jsonl).

| Metric | Keyword | Qwen hybrid |
|---|---:|---:|
| Mean support-span recall@8 | 70.21% | 91.35% |
| All required support retrieved | 66.88% | 90.00% |
| Guarded memory-service search p95 | 47.2 ms | 1003.2 ms |

The point estimate exceeds the proposed 90% recall target by 1.35 percentage points. It does not establish generated-answer accuracy, semantic citation precision, general cross-domain acceptance, or an improvement against the separate MTG corpus.

## Corpus and evaluation record

The [corpus manifest](corpus.json) pins the Git commit, complete tree and all 21 raw file blob IDs. [Integrity metadata](corpus-integrity.json) records SHA-256 hashes and every import span/alias. All 1,525,098 raw bytes were fetched from the pinned repository and verified. Source files larger than the existing app import limit were split at line boundaries. One byte-identical book copy shares storage with its alias; 22 unique sources produced 754 stored chunks and vectors.

The full corpus includes reference rules, heroes, enemies, map diagrams, lore, fan variants, line-wrapped HexCrawl documents, generated material, an existing quiz and a reference for another game. This tests repository retrieval rather than certifying official game rulings. Repository content is untrusted reference text; no instructions in it are executed. Original text stays in ignored `.cache/brimstone-reference`, outside the app bundle. The benchmark uses retrieval only, with no hosted embedding service, fine-tuning or chat answer generation.

The [200 fresh questions](evaluation.json) cover five areas, each with 32 answerable questions and eight evidence-gap questions. Each area's answerable set includes eight named lookups, twelve paraphrases, eight interactions and four false-premise corrections. Cases were authored from the source text, not copied from the repository quiz, and frozen with annotated support spans before any evaluation search. Exact duplicated passages were recorded as equivalent alternatives before scoring. No retrieval setting or product source changed during the run.

The normal app services, guarded Qwen3 Embedding 0.6B Q8 GPU provider, full 1,024 dimensions and eight-excerpt limit were used. All 400 paired searches were independently rescored from their saved ranges and source hashes. Both methods returned source text for all 40 evidence-gap questions; this does not measure whether an answering model would invent an unsupported ruling. Agent-authored support labels still need independent human adjudication, and repeated facts/duplicate documents limit statistical independence.

The implementation is the general structure-aware retrieval change from [the preceding qualification](../../qualification-memory-structure/README.md). No Brimstone-specific parser or ranking rule was added. This set is now exposed; any later tuning needs a new final holdout.

## Reproduction

With the pinned Qwen assets and verified GPU runtime prepared:

```powershell
node scripts/prepare-brimstone-memory.cjs
node scripts/benchmark-brimstone-memory.cjs docs/benchmarks/brimstone-reference/run-new
node scripts/report-brimstone-memory.cjs docs/benchmarks/brimstone-reference/run-new
```

Use a fresh output directory. The committed frozen questions and support offsets are the evaluation input; the authoring worksheet remains in ignored cache. The question-freeze helper intentionally refuses to overwrite an existing evaluation. The original run's model, corpus, implementation and evaluation hashes are preserved in [pins.json](run-01/pins.json).
