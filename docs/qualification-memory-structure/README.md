# General text retrieval qualification

The change applies to arbitrary imported text using visible document structure. It contains no Magic-specific rule names, answers, training or ranking tables.

- New import chunks prefer whole paragraphs, numbered definitions, headings and fenced code when bounded; long blocks fall back to complete overlapping coverage. Target 1,600 UTF-16 code units, maximum 3,200 per stored chunk, with actual tokenizer limits enforced separately.
- Exact identifier definitions can outrank incidental mentions. Supported patterns include hierarchical section numbers, ticket IDs and configuration keys. Duplicated definitions within a source are not treated as unique targets.
- Both keyword and hybrid evidence can expand to complete paragraphs, capped at 6,000 characters per excerpt. Up to two of the existing eight excerpt slots can carry explicitly referenced sections, Markdown fragment targets, parent definitions or heading context.
- Context is one hop within the originating selected Memory Space. A unique local destination takes precedence; other sources in that same space are eligible only for an unambiguous destination. External URLs, other spaces and ambiguous destinations are not followed.
- Citations retain actual source hashes and character offsets. Layout metadata is derived only in memory, capped at 4,096 blocks per source, and invalidated on changes, forgetting and close. Text beyond that metadata cap remains searchable. The import recipe is stored inside encrypted source metadata.

Existing source bodies and vector generations are not rewritten. Their query-time evidence gains the new context handling immediately. The new stored chunk recipe applies to fresh imports and genuine source revisions. Rebuilding an old generation does not silently rechunk it.

## Evidence

The [final real-Qwen comparison](run-final/result.json) uses the saved [baseline service](baseline/service.cjs) and [baseline semantic implementation](baseline/semantic.cjs), then the updated implementation, on the same [mixed-text fixture](run-final/fixture.json). The model/runtime, provider checks and source corpus are shared; baseline and updated stores are separate and encrypted. The test loads the recorded baseline code as a Node module; it does not simulate embeddings or alter the provider's process checks. The original pre-metadata-cap comparison remains in [the initial result](result.json).

There are 25 agent-authored functional questions, 20 answerable and five requiring unavailable information, spanning a records policy, deployment runbook, connection API, laboratory protocol and narrative workshop notes. Required phrases define a narrow supporting-text retrieval check. The corpus was written for these behaviors after the original MTG results; it is **not** an independently adjudicated final holdout. No chat answers or hallucination scores are produced.

`test/memory-structure.test.cjs` covers preserved paragraphs, long/fenced/Unicode input, dense metadata bounds, exact numbers/IDs/keys, cross-source references, Markdown sections, ambiguity, nonrecursive links, scope isolation, source supersession/forgetting/restart and old-chunk context expansion. `test/memory-semantic.test.cjs` also verifies that exact generic identifiers survive hybrid fusion even when vectors favor unrelated text. The original memory and semantic suites cover encrypted persistence, authority, cancellation, migration and provider identity.

The [desktop check](app/result.json) uses actual main/preload/renderer/runtime processes with controlled embedding and chat responses and simulated process ownership. Setup, explicit build/activation, hybrid tool delivery, citation opening, changed-artifact rejection and keyword override passed. Real Qwen inference is tested separately by the native comparison.

See [final verification](verification.json) for suite counts, final code hashes and source-freeze checks, and [raw native query records](run-final/queries.jsonl). Full MTG acceptance has not been rerun or declared passed. Answer accuracy, independent support adjudication, large-corpus acceptance and concurrent chat GPU performance remain open.

Reproduce with `node scripts/qualify-general-memory.cjs <fresh-output-directory>` after preparing the pinned Qwen assets and GPU runtime. The checked-in baseline snapshots are qualification inputs only and are not packaged in the app.
