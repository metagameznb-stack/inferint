# Tool/skill discovery shortlist — slice record

Date: 2027-01-01 · Owner: Mike (approved in thread 1588182057174040601: "Ok yes do both", "Ok that makes sense")
Reference model: PewDiePie Ajax-9B / Odysseus harness (Ajax-Router: 0.8B router narrows ~91 tools to 8/step; ~half the GAIA leap is harness engineering, not model scale).

## What landed

A retrieval layer that curates WHICH already-approved tools (and skills, which
surface as `use_skill`/`read_reference` tools) are offered in a turn's prompt.

- `src/chat/tool-shortlist.cjs` — pure module. `createToolShortlist({embedder, k, floor, alpha})`
  → `rank(query, tools)` → `{offered, mode, scores}`.
- `test/tool-shortlist.test.cjs` — 16 tests (unit + hybrid + fallback + recall + determinism).
- `src/main.cjs` — wired into the `chatHost` resolve seam, behind `store.state.toolShortlist`
  (default OFF). Constructed in `main()` from the same policy-gated embedder seam as SourcesService
  (`memoryEmbedder(projectMemoryProvider)`).

## The owner's contract (the distinction that shapes the design)

1. **Embeddings handle discovery and relevance only.** Exact schemas, permissions,
   execution constraints and parameter validation stay deterministic and untouched.
   - The shortlist can only REMOVE already-approved tools from the offered set; it can
     never add, alter, reorder authority, or grant/revoke a permission.
   - `chatTool` dispatch still validates against the FULL `available` list (main.cjs:1135-1136),
     so a tool hidden from the prompt remains callable through the deterministic authority.
   - The lazy discovery trio (`cap_tool_search/describe/call`) is in CORE and always offered,
     so any hidden tool stays findable by the model itself.
2. **Hybrid retrieval.** Semantic cosine (active only when an embedding profile is configured)
   blended with lexical term-overlap (always available, deterministic). No embedder → lexical-only.
3. **Expanded-search fallback.** When the best relevance score is below a floor, the shortlist
   degrades to the FULL catalog (today's behavior) instead of presenting a low-confidence ranked
   guess. Fail open, never fail closed. Any embedder error degrades to lexical-only, never fails
   the turn.

Determinism: tokenization, overlap coefficient, and score-then-name tie-break are fully
deterministic; `offered` preserves the catalog's original order (membership, not ordering).

## Safety posture

- Default OFF (`store.state.toolShortlist === true` to enable) → zero behavior change to the
  existing suite and live turns until the owner opts in. This mirrors the repo's opt-in culture
  for model-affecting changes (e.g. memory auto-capture defaults off).
- Full suite + platform gate green on the exact working tree: 2579 tests, 2561 pass, 0 fail,
  18 skipped (the +16 over the 2563 baseline is this slice's new suite).

## Honest current state

- Implemented (src exists) + Tested (suite exercises it) + Wired (default-off flag).
- NOT yet Integrated/Portable: not enabled by default, and not yet run against a live embedding
  profile (the embedder seam returns null without a configured profile → lexical-only). Real-model
  recall is unverified; the recall test uses a deterministic fake embedder.

## Remaining work (not built)

- Owner decision: default-on vs keep opt-in; a settings/UI toggle for `toolShortlist`.
- A real inferint eval task set (the live-test backlog) to measure recall@k against the actual
  catalog and a live embedding profile — the suite's fake embedder proves plumbing, not quality.
- Optionally persist/refresh tool vectors across restarts (current cache is in-memory, keyed by
  schema hash, FIFO-evicted).
