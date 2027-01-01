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

## Addendum 2027-01-01 — owner requirements A + B

- **A (comprehensive catalog / never miss a needed tool):** added `coverage(offered, catalog)`
  to the module — the shortlist may only REMOVE tools, never introduce one absent from the
  catalog, and it scores the ENTIRE catalog (nothing outside retrieval). Wired `onDecision` in
  main.cjs to journal `toolshortlist.decision` each turn (mode/best/kept) — the never-miss audit
  trail so a hidden tool is always detectable after the fact. Safety chain pinned by 4 new tests:
  comprehensive candidates → fail-open on ambiguity → core discovery trio always offered → hidden
  tools stay callable via the deterministic authority (`chatTool` validates against the full list)
  and findable via `cap_tool_search`. Suite now 20 tests.
- **B (skill creation proposes adding it to the embedding):** `skills/service.cjs` `proposeRetrieval()`
  fires when a skill gains a manifest (name + purpose); `retrievalStatus()`/`retrievalQueue()` surface
  the proposal and whether the skill is retrievable (active/approved → `indexed`, draft → `proposed`).
  The proposal carries the exact purpose text the `use_skill` tool embeds; `detail()` surfaces it.
  A proposal is visibility + a hook, never a permission. New `test/skills-retrieval.test.cjs` (6 tests).

Local qualified gate on the combined tree: 2589 tests / 2571 pass / 0 fail / 18 skipped.

## Eval task set landed 2027-01-01 (`scripts/eval-shortlist-recall.cjs`)

Rigged the real eval task set (the remaining-work item above). 11 tasks across three
buckets — small (1-5 required tools), medium (5-15), large (one comprehensive workflow
requiring 30) — over a representative 38-tool/skill catalog grounded in the live tool
surface (core families from `src/tools/catalog.cjs` + the chat/memory/sources/voice-
vision/skill/comms names). Runs in lexical (deterministic) and semantic (spawns the real
pinned Qwen3-Embedding-0.6B) modes; measures recall@k plus the never-miss safety chain.

Findings (k=8, floor=0.15):
- small (1-5): **100% recall**, both modes.
- medium (5-15): **78% lexical / 85% semantic** (min 50-60%) — semantic recovers synonyms
  lexical misses (e.g. web_search vs cap_web_search vs cap_web_extract).
- large (30 required): **33%** — the k=8 shortlist offers 14 (8 ranked + 6 core) and hides
  20 needed tools. Fail-open did NOT trigger: the broad kitchen-sink query still clears the
  relevance floor, so it gets a narrow shortlist instead of the full catalog.
- Safety chain holds: never-invent PASS (0 invented across 22 runs), core-always-offered PASS.

Takeaway: default k=8 trades recall for context savings on comprehensive tasks. Hidden
tools stay callable (`chatTool` validates the full list) and findable (`cap_tool_search`),
so it is not a hard failure — but the model must actively discover them. Raising k, raising
the floor, or making k adaptive to task breadth are owner decisions; the eval is the
instrument to measure any change.

## Adaptive k prototype (opt-in, `adaptive:true`)

A k-sweep (`--k 8/16/24/32`) showed recall scaling ~linearly with k until passthrough
(k=32 on this 38-tool catalog offers everything — no savings). The better shape is
**adaptive k by relevance breadth**: offer at least k, but expand toward however many
tools sit within `beta*best` of the top score (relative-to-best cutoff, not the raw
fail-open floor). Focused queries keep one clear winner → lean; broad queries spread
relevance → more offered. Measured against the same eval (semantic, real Qwen3):

- focused small tasks: offered 14-18 (lean), 100% recall.
- broad 30-tool task: offered 32 (vs 14 at fixed k=8), recall **33% → 87%**.
- safety chain holds: never-invent PASS, core-always-offered PASS.

`adaptive`/`beta`/`maxK` are opt-in (`adaptive:false` default), so existing behavior is
unchanged. +2 tests in `test/tool-shortlist.test.cjs`; full gate 2591 / 2573 pass / 0 fail.
Wiring it on (and choosing beta/maxK) is the owner's call; the eval measures any setting.
