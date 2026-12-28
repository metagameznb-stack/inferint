# External review assessment — 2026-12-28

Source: reviewer document "Imagine you've built a really clever robot…"
(sections: Usability, Security, Integration, prioritized work list).

Method: every concrete, falsifiable claim was reproduced with a probe against
the actual modules before any fix was written (`verify-review-claims.js`,
kept in the scratch dir). Claims are verdicted below with evidence.

## Concrete bug claims — verdicts

### Claim 1 — Memory returns "related" instead of "useful" — CONFIRMED, FIXED
Repro: memory "The project picnic is Friday." returned as evidence for
query "Project database password" (shared word "project", OR semantics, no
relevance floor).

- `src/memory/recall.cjs` search(): FTS5 `MATCH "a" OR "b" OR "c"`, top-6
  evidence, no coverage gate.
- `src/memory/service.cjs` lexical(): same OR semantics (it already counted
  `matched` terms for ranking but never gated on it).

Fix: multi-term queries now require ≥ ⌈terms/2⌉ of the query's terms inside
the chunk (recall.cjs + service.cjs lexical). Single-term queries unaffected.
Exact identifier matches (structured.identifiers) bypass the floor by design —
they are precise matches. Vector/semantic evidence passes through unfiltered
(bridging vocabulary gaps is its purpose).

Regression tests: harness-inputs-recall.test.cjs (picnic/vault scenario),
memory.test.cjs (same scenario through the memory-source path).

### Claim 2 — ORCHIDBLUE split across chunks — CONFIRMED, FIXED
Repro: `x`×1494 + "ORCHIDBLUE…" — the fixed `start += 1500` window in
recall.cjs material() split the token; no chunk contained it whole.
(Note: the memory-SOURCE chunker, structure.cjs, was already careful —
paragraph boundaries + 160-char overlap on divided blocks. The bug was in the
chat-history recall path.)

Fix: 1500-char chunks on a 1200-char step → 300-char overlap; any token up
to 300 chars straddling a boundary stays intact in the next chunk.

Regression test: harness-inputs-recall.test.cjs (boundary token found).

### Claim 3a — Answer picker returned the first message, not the last — CONFIRMED, FIXED
Repro: [prior, "I'm looking into that.", "I've fixed the problem."] →
lastAssistantAfter returned "I'm looking into that.". The backward scan
overwrote `answer` on every completed assistant message, so the OLDEST
message after the boundary won — contradicting the function's own comment
("the last finished assistant message"). The existing test only covered one
completed message, which is why it passed.

Fix: scan newest-first, return the first (newest) completed match.

Regression tests: channels-journey.test.cjs — "NEWEST wins" (reviewer's
exact scenario) + incomplete-message skip.

### Claim 3b — Rejected second request erased the reply destination — CONFIRMED, FIXED
Repro: inbound#1 (discord) succeeds → inbound#2 (telegram) throws →
`origins.delete(chatId)` wiped request #1's origin; its answer would never
deliver.

Fix: per-request seq token; on failure/never-started, the origin slot is
restored to whatever the request displaced. A newer request that owns the
slot is left alone.

Regression test: channels-journey.test.cjs — first origin survives a
rejected second inbound.

### Claim 4 — CPU 4B recommended ahead of GPU 3B — NOT A CODE BUG (deferred)
The reviewer hedges: "although that requires actual benchmarking". Ranking
without measurement is a benchmark-harness gap, not a deterministic defect.
Tracked under priority 8/9 below; no speculative reranking added.

## Reviewer's other sections — status mapping

- **Section 1 (Usability, "Download and continue")**: the provisioning flow
  shipped 2026-12-28 (Phase 5, commits a27d062→c12595b) IS this example:
  questionnaire at install, consent dialog with size + privacy statement
  ("runs privately on your computer"), SHA-256-verified HF downloads, no
  packaged models, model-swap button with browse/assess/recommend routes.
  The simple-vs-advanced interface LEVELS (section 5) are a renderer
  restructure — roadmap item 4.
- **Section 2 (Security)**: reviewer confirms the foundations exist
  (credential protection, redaction, approvals, leases, activity recording).
  Their ask — ONE permission decision across every entry point (desktop,
  Telegram, Discord, voice, remote, scheduled, skills, MCP) — is roadmap
  item 1, the largest item. The privacy indicator (local/connected/remote/
  approval) is roadmap item 2 and small; worth doing next.
- **Section 3 (Integration)**: claims 1–3 fixed above; claim 4 deferred.
- **Section 6 priority list**: mapped to repo reality:
  1. Consistent permissions across entry points — open, large.
  2. Local-vs-remote indicator — open, small, high trust value.
  3. Memory/messaging correctness — DONE this commit (4 fixes + 6 tests).
  4. Simplify default interface — open, renderer work.
  5. Automatic capability/model selection — PARTIALLY DONE (provisioning
     Phase 5: questionnaire + consent + swap; auto-selection on drop is the
     remaining slice).
  6. Unified task state/recovery — open.
  7. Preview/undo for file ops — open.
  8. Coordinated hardware resource management — open (incl. claim 4
     benchmarking).
  9. End-to-end journey testing — open (acceptance harness pattern exists:
     docs/qualification-provisioning-2026-12-28).
  10. Independent security assessment — open; external, needs scheduling.

## Honesty notes

- The review's security praise ("found actual implementations for…") matches
  the repo; no claim there needed refutation.
- The review's usability scores (7/10 etc.) are judgments, not testable
  claims; recorded as such, not acted on as defects.
- No quality claims invented: the coverage floor (≥ half the terms) is a
  deliberate precision-over-recall choice for multi-term queries; single-term
  and semantic paths are unchanged. If it proves too strict in practice, the
  floor is one constant (`need`) in two files.