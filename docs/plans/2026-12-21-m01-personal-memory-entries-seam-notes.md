# UA-M01 stage 1 — personal memory entries (seam map + plan)

## The gap (ledger)
"Doc-source memory exists; Dec 4 plan Stage 2 personal memory is explicitly
'Not implemented' — UA-M01 implements it on the existing store." Spec M01:
explicit preferences, source IDs, conflict/supersession, opt-in automatic
capture, deletion and retrieval invalidation. Extend Memory Spaces and
recall — never a second vector store.

## Existing contracts (inspected)
- MemoryService (src/memory/service.cjs): memory_spaces / memory_sources /
  memory_chunks / memory_selections — sealed bodies (runtime.queue.seal/open
  with 'memory:<context>' AAD), optimistic revisions, authority() per write,
  runtime.transaction + events, bump(spaceId), invalidate + semantic.changed
  for retrieval invalidation. Source supersession pattern: prior.supersededBy
  + re-seal (importText) — the exact pattern entries generalize.
- forget(): hard DELETE + freshRetrievalRevoked + retainedCopies honesty
  note. Entries need a DELETION MARKER compatible with restore — the marker
  is durable data (status='deleted' row), so a backup restore brings the
  marker back and retrieval stays revoked.
- exact() rejects unknown keys only (optional keys may be absent).
- Fixture pattern: RuntimeStore + memory feature enable + f.restart().

## Smallest vertical slice
1. Additive tables (CREATE IF NOT EXISTS in the constructor):
   `memory_entries(id, space_id, revision, body)` + index, and
   `memory_chat_exclusions(chat_id, body)`.
2. Entry body (sealed): {id, spaceId, type, content, sourceMessageIds,
   sourceChatId, status, supersedes, revision, embeddingRevision, created,
   updated}. Type closed set: preference | fact | procedure.
3. remember(): explicit remember under policy — authority + space revision
   guard (expectedRevision), bounded content (≤4000), bounded uuid source
   message IDs (≤32), supersedes must exist+active in the same space;
   old entry -> status 'superseded' + supersededBy (source pattern);
   bump + event + invalidate/semantic.changed (retrieval + derived vectors
   revoked immediately).
4. correct(): thin wrapper — remember with supersedes + preserved type
   (embeddingRevision is recorded on every entry; bumping it belongs to the
   stage-2 semantic wiring — honest limit recorded below).
5. forgetEntry(): status 'deleted' marker (row retained — restore-compatible),
   space revision guard, immediate invalidation, same retainedCopies honesty.
6. setChatExclusion()/excludedChats(): additive exclusion registry; excluded
   chats NEVER contribute — remember refuses their sourceChatId, and entries
   from later-excluded chats are never retrieved (persistent, not at-write).
7. entries(): deterministic retrieval surface — active + non-excluded only,
   bounded offset pagination; conflicts resolve by scope + current revision,
   never embedding score. entry(): direct authenticated read (audit).

## Honest limits (recorded)
- FTS/semantic retrieval over entries (and snapshot-at-admission wiring) is
  stage 2; stage 1 is the durable entry lifecycle + deterministic retrieval.
- Opt-in automatic capture (inferred preferences under review) is a later
  stage — explicit remember only for now.

## Tests (new test/memory-entries.test.cjs)
- remember persists across restart; entries() returns active with revision.
- correct supersedes (chain, supersededBy, embeddingRevision bump), stale
  expectedRevision refused; superseded entries readable but never retrieved.
- forgetEntry: deleted marker, never retrieved, marker survives restart.
- excluded chat: remember refused; pre-existing entries stop being retrieved.
- validation: bad type, oversized content, malformed source IDs, cross-space
  supersedes refused.

## Gate
Focused → adjacent memory suites → full pinned gate:
baseline 1951/1933/0/18, expected +N tests, exit 0.