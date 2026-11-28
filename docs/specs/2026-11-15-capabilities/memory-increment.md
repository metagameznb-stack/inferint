> Follow-up source delivery: [local embedding profiles and hybrid retrieval](memory-semantic-increment.md) are now implemented. The record below describes the earlier lexical increment; real-model benchmark and other M2 gates remain open.

# M2: local Memory Spaces and cited keyword retrieval

Status: source increment, M2 in progress. The installed version remains 0.23.0. See [setup and limits](../../TOPIC_MEMORY.md). This does not qualify M0, full web M1, or the full topic-memory specification.

## Delivered

- Runtime-owned encrypted spaces, per-conversation selections, source revisions and bounded chunks.
- Explicit note writes, reviewed UTF-8 file imports and selected web-page evidence copying. No model ingestion/deletion tools or automatic ingestion.
- Local, in-memory FTS5 keyword retrieval with title/text matching, bounded evidence and revision/hash/offset citations. The desktop renders source citations as inspection buttons.
- Shared durable request/result delivery for memory tools. Runtime authorization is checked on dispatch and delivery; selected-space/source revisions are checked again before returning even a buffered result. A deletion or scope change cannot release earlier queued evidence through a fresh tool read.
- Source corrections by appending revisions, deduplication of identical current text, current-revision-only retrieval, revision-bound forgetting and source JSON export without authority.
- Schema 5-to-6 migration backup/integrity check, encrypted restart recovery, atomic ingestion and temporary import/export asset cleanup.

The authorization boundary is the existing authenticated local-owner runtime and private conversation route. There is no implemented multi-user/channel/remote audience policy. The model cannot select a new space or change grants through its read tools. UI-selected text may still be sent to a remote inference connection chosen by the owner.

Deletion removes live source/chunk records and revokes fresh retrieval. It does not claim to purge SQLite history/backups, exported copies, previously delivered transcripts or durable results. Reference sharing/deduplication across spaces is intentionally absent; imports create independent copies.

## Qualification

See [qualification record](../../qualification-memory/result.json) for commands, counts, source hashes and artifacts. Memory tests exercise real SQLite/FTS5/encryption and real runtime subprocess/pipe/queue operation. The Electron check exercises the actual main/preload/renderer and utility process with a controlled model endpoint; file pick/save dialogs are supplied controlled paths. It covers UI creation, note creation, conversation selection, file preview before save, keyword search, durable chat search/read, citation inspection, export and forgetting. It is not real-model retrieval-quality qualification.

The original sandbox regression output is retained separately from the native-permission rerun; sandbox failures must not be presented as successful checks. No installer or release promotion is part of this increment.

## Next increment and open gates

Implement a replaceable embedding provider and a pinned, locally probed model/tokenizer profile, resumable indexing and compatible generation switches; combine lexical/vector ranking only after measuring it. Keep local-only processing and no silent model/provider fallback. Qualify the five-topic, 200-question held-out suite before publishing retrieval/grounding performance claims. The 50,000-chunk tier remains unqualified.

Also open: PDF/Office ingestion and bounded extraction workers, richer source anchors, structured fact correction/time handling, ACLs for future remote actors/output audiences, retention schedules/physical purge receipts, encrypted portable import/export, key recovery and full rollback, resource scheduling, Linux acceptance and independently tested packaged distribution.
