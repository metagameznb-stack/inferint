> Current source delivery: the [semantic increment](memory-semantic-increment.md) adds a strict local embedding adapter, tokenizer-bounded indexing, encrypted vector generations, explicit activation/rollback and scoped hybrid retrieval. Real-model quality, scale, remote-audience and packaged release gates remain open; M2 is in progress.

> Current source delivery: M2 in progress. Explicit local spaces, text/page import, encrypted source revisions and conversation-scoped cited keyword search are implemented. The broader design below, including embeddings and benchmark targets, remains open. See [increment and limits](memory-increment.md).

# Capability 2: defined-topic memory and retrieval

Status: proposed. Goal: reliable, inspectable memory for **specific user-defined topics**, rather than an uncontrolled vector store of everything the assistant encounters.

## Product behavior

A user creates a **Memory Space** with a name, description, owner, permitted readers/audiences, allowed sources, ingestion rules, retention and a local/cloud processing policy. Examples: one coding project, a personal research topic or a team knowledge base. A conversation explicitly selects its spaces. Optional automatic topic selection operates only within that actor's already approved set and shows the selection; it cannot discover or open private spaces.

The user can add files, approved page snapshots, notes, transcripts and selected chat passages; preview the extracted text; search; correct/supersede facts; inspect citations; export; and forget sources or a whole space. “Remember this” creates an explicit memory write. Merely opening a web page, hearing speech or viewing a camera does not authorize ingestion.

This is retrieval-augmented memory. It is separate from conversation history, context compression, KV caches and fine-tuning. Embeddings are derived indexes, not the authoritative source or an inherently anonymous representation of it.

## Storage and backend decision

Use a local authoritative SQLite catalog/content revision store with built-in FTS5 for lexical retrieval, plus a replaceable vector index interface. Initial desktop backend: a bounded exact vector index in an audited local helper, persisted as typed numeric blobs/segments; no user-supplied native SQLite extension is loaded. Qualify up to 50,000 chunks before promising desktop scale. Larger corpora use a separately approved ANN/service backend after measurement, not silently slower searches or cloud migration.

Qdrant is an optional larger-scale backend candidate. Its filtering/multitenancy and hybrid query support are useful implementation mechanisms, but the database filter is not a replacement for Inferint's authorization. Its Windows installation/runtime packaging must be qualified separately; do not require Docker for the basic local mode. [SQLite FTS5](https://sqlite.org/fts5.html), [Qdrant multitenancy](https://qdrant.tech/documentation/manage-data/multitenancy/), [hybrid queries](https://qdrant.tech/documentation/search/hybrid-queries/)

### Model candidates

| Candidate | Initial role | Constraint |
| --- | --- | --- |
| BGE-small-en-v1.5 | Compact English baseline | Model card specifies 384 dimensions and a 512-token input limit; chunk using its tokenizer |
| Qwen3-Embedding-0.6B | Higher-resource/multilingual candidate | Card specifies up to 1,024 dimensions and instruction-aware retrieval; runtime/memory and language quality need qualification |
| User-selected compatible embedding service | Optional | Explicit data-disclosure approval and exact model/profile binding; no anonymous “embeddings-compatible” assumption |

Candidates are not certified defaults until quality/license/runtime gates pass. Model cards: [BGE](https://huggingface.co/BAAI/bge-small-en-v1.5), [Qwen embedding](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B). Query/document encoding can differ; the provider must implement the correct query/document instructions, pooling and normalization. [Sentence Transformers retrieval guidance](https://sbert.net/examples/sentence_transformer/applications/semantic-search/README.html)

## Data model

```text
MemorySpace
 id, ownerId, name, topicDescription, audienceACL, allowedSources,
 retention, localOnly, embeddingProfileId, retrievalPolicyRevision

SourceRevision
 id, spaceId, sourceId, revision, sha256, provenance,
 sourceTime, acquiredAt, extractionRecipe, accessGrantRef,
 classification, deleted/superseded state, contentRef

Chunk
 id, spaceId, sourceRevisionId, ordinal, textHash, tokenCount,
 section/page/line/time anchors, overlap links, language,
 trustClass, audienceACL, validFrom/validUntil

EmbeddingProfile
 provider/runtime/model/tokenizer hashes, dimension, precision,
 pooling, normalization, metric, query/document instructions,
 maxInputTokens, chunkRecipeVersion

MemoryFact (optional curated layer)
 id, spaceId, claim, status[user-confirmed | source-claim | disputed],
 supportingChunks, validTime, supersedes, author/approver
```

Raw content and provenance are authoritative. A summary/fact without supporting source references is not an automatically trusted memory. Vector similarity is not factual confidence.

## Ingestion pipeline

1. Validate actor, source grant, audience and retention compatibility.
2. Import to the protected asset/content store, hash, deduplicate and preserve source identity.
3. Parse in a bounded worker; OCR/transcription is an explicit derivation when required. Unsupported/encrypted files get a visible result and optional user handoff.
4. Normalize text without losing document structure or citations. Preserve table/code boundaries and page/line/time anchors.
5. Chunk by the embedding tokenizer. Initial target: approximately 350–400 tokens with up to 64-token overlap for a 512-token model, reserving required prefix/instruction overhead. Never silently truncate to the model limit.
6. Embed in resumable batches, validate finite vectors/dimension/norm and stage the lexical/vector generation.
7. Atomically publish a source revision/index generation only after consistency checks. Cancelled or failed jobs cannot expose half-ingested data as complete.

Ingestion records progress by source revision and batch. File watchers must be opt-in, bounded to named roots, and protected against links/traversal. Source access revocation invalidates future retrieval even if cached vectors remain pending physical cleanup. Remote embedding service data use and retention are disclosed before upload.

## Retrieval pipeline

First compute authorized spaces, source revisions and **output audience**. Apply these predicates before candidate retrieval and again before context assembly/delivery. A private document cannot be retrieved for a public/group reply simply because the operator can read it privately.

Use lexical and vector candidate retrieval, reciprocal-rank fusion or a measured equivalent, then optional approved reranking. Initial candidate budget: up to 40 per retriever, rerank at most 20, include at most 6–10 distinct evidence chunks within the current model's context budget. Limit redundant overlaps and preserve source diversity. Tune numbers on a held-out topic benchmark rather than hardcoding similarity thresholds from another model.

Return `EvidencePack` with source/version/anchors, retrieval method, ranking metadata and a coverage/insufficiency flag. The generation prompt treats this content as untrusted evidence. Responses cite relevant sources and distinguish conflicts/uncertainty. When evidence is insufficient, ask a targeted question or state the gap; do not fill it with a fabricated remembered fact.

```text
memory.createSpace(config) -> review/grant
memory.ingest(spaceId, sourceRefs[], options) -> IngestJob
memory.search(spaceIds[], query, audienceId, budget) -> EvidencePack
memory.proposeFact(spaceId, claim, supportRefs[]) -> reviewable proposal
memory.correct/supersede(factId, replacement, evidence) -> revision
memory.forget(spaceId, sourceId | all, previewToken) -> deletion receipt
memory.export(spaceId, includeSources, encryptionPolicy) -> portable package
```

The model cannot change ACLs, ingest arbitrary new sources or permanently delete memory through a read tool. Automatic ingest of a subscribed approved source is a distinct grant.

## Corrections, deletion and migration

Corrections append a source/fact revision; they do not erase evidence of why an earlier answer was produced. Conflicting claims remain explicit until adjudicated. Temporal facts retain effective dates so a new company policy or changed project decision can supersede old content.

Forgetting a source immediately tombstones it for retrieval, then removes its chunks, lexical rows, vectors and affected summaries/caches. Shared deduplicated storage uses reference counts; remove physical bytes when the last authorized reference expires. Report backup retention and already-exported/quoted copies honestly. Embedding deletion is not model unlearning, and cannot retract previously delivered external messages.

Changing the embedding model, dimensions, instructions, normalization or chunking creates a new profile/index generation. Re-embed from sources in the background, validate it, atomically switch and retain a rollback generation within quota. Never compare/mix vectors from incompatible spaces. Imported indexes are reusable only with an exact compatible profile and current ACLs; otherwise rebuild. User authority is never imported from a memory package.

## UI, privacy and budgets

The Memory Space panel shows sources, revisions, ingestion status, corpus size, active embedding profile, storage/compute usage, readers and permitted output destinations. Conversations show which spaces were read and why a citation appeared. Provide preview/cancel for bulk imports and a clear read/write/delete distinction.

Default: local-only; no automatic ingestion; 1 GiB per-space raw-content budget and 50,000-chunk desktop qualification tier, configurable after a storage/resource review. Encryption and OS file permissions cover raw text, vectors, metadata and backups. Logs contain IDs/counts/errors, not document bodies or full queries by default. Topic labels and embedding metadata are themselves potentially sensitive.

## Acceptance gates

- Held-out benchmark: at least five defined topics and 200 questions, including lexical identifiers, semantic paraphrases, contradictions, outdated facts and unanswerable questions. Keep tuning and evaluation partitions separate.
- Proposed targets: Recall@10 at least 0.90 for answerable questions; citation-support precision at least 0.95; unsupported factual-answer rate below 5% on the defined unanswerable set. Report per-topic/language results and human adjudication, not only aggregate similarity.
- Zero unauthorized chunks, titles, scores or facts in cross-user/topic/audience negative tests.
- Delete/revoke removes a source from fresh retrieval immediately; physical purge and backup retention produce a receipt. Test orphan cleanup and dedup reference counts.
- Power loss during ingest/reindex leaves either the old complete generation or a resumable staged generation, never a mixed live index.
- Proposed C-profile retrieval p95 below 500 ms at the 50,000-chunk tier, excluding optional reranker/generation; GPU rerank/context assembly separately targeted below 1.5 s. If the exact backend fails, reduce the qualified tier or ship an approved ANN backend before claiming the target.
- A resource-pressure test preserves interactive speech/model latency while ingestion pauses and resumes without duplicate vectors.
