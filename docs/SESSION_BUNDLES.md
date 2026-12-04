# Inferint session bundles — schema version 1

**0.54.1:** project-bearing exports also include linked specifications, source
documents and historical evidence, using minimumReader 2. Import gives them new
IDs and requires fresh destination review. Old bundles remain readable; missing
legacy project references are visibly detached. See
[portable projects and avatars](PORTABLE_PROJECTS_AND_AVATARS.md).

2026-11-23 composer increment: managed chat originals are exported with optional
`inputId` attachment references, including PDF, modern Office and audio originals.
Live visual descriptors and sent interpretations retain provenance, but are not
capture authority; new/restored conversations require source reselection. Live
devices and the original externally selected video are not included as assets. PDF
text indexes are rebuildable local caches; originals and already-sent excerpts are
portable; a destination rebuilds the index from its local original when needed.
Import verifies their bytes, rebases storage paths
and preserves per-message source IDs for preview, restore and re-export. The bundle
format stays version 1; the additional manifest metadata is optional. Uploaded text
and image-analysis evidence remain in the durable conversation. See
[uploaded sources](PROMPT_CODING_FLOW.md#uploaded-sources-in-the-shared-composer--2026-11-23).

Inferint 0.13.0 adds **Export session** and **Import session** beside the existing JSON transcript export. Export a new portable checkpoint or an existing saved point. Select an existing checkpoint to include its native cache, when present. Import always creates a new conversation on the selected existing connection. It preserves the recorded model rather than substituting a destination model, changing a server, downloading components, or replaying tools.

## Storage contract

`.inferint-session` is a standard ZIP64 archive using STORE (no compression). Metadata is UTF-8 JSON. Binary attachments and native files are streamed. The working store remains state.json plus immutable files; no SQLite migration is needed for this release. Atomic JSON writes use unique temporary names, exclusive creation, flush and rename.

Entries:

| Path | Meaning |
| --- | --- |
| manifest.json | harbor.bundle/1, minimum reader, checkpoint identity, file sizes, SHA-256 hashes, required/optional flags, attachment index and export warnings |
| checkpoint.json | Existing harbor.session/1 snapshot, including conversation, configuration and history hash |
| attachments/sha256 | Explicit local attachments, generated create_file results and compression archive chain |
| native/state.bin | Optional opaque runner-specific state |

Checkpoint configuration includes saved system instructions, reconstructed API history, tools, request settings, compression policy and runner-setting evidence. Newly captured native states also record the evaluated prefix token IDs and the adapter format. Old native descriptors remain supported by the existing conservative adapter.

Supported inline image data stays in the conversation record. External image URLs and unsupported media representations block export rather than implying they are self-contained. Missing declared local attachments or compression archives also block export. Historical generated files outside this workspace are omitted with a warning. Imported files are accessible through **Show in folder**. Historical tool-result paths remain provenance, not executable operations; imported attachment paths are tracked separately for re-export.

## Restore and failure behavior

Import validates schema, limits, required records, duplicate names, allowed entry names, link metadata, lengths and hashes. It never directly extracts archive paths. ZIP encryption and compression methods are rejected by this v1 reader. Files stage under a random local import directory; new attachment, cache and checkpoint files are flushed before the store references them. A store-write failure rolls back the in-memory import and removes its new files. An interrupted process may leave unreferenced staging/files, but cannot turn them into a completed conversation checkpoint. Do not delete such files while another import is active.

Limits: 64 MiB per JSON entry, 64 GiB per binary entry, 128 GiB total declared data, 4096 ZIP entries, and 256 linked compression archives. Imports never overwrite existing conversations, attachments or native snapshots. Export writes a temporary sibling, verifies its contents, flushes, then renames it into the destination.

A missing or corrupt optional native payload does not prevent conversation import. Native state is never loaded automatically on import. Use **Saved states** to compare its saved provenance and current destination; the existing adapter requires a validated llama.cpp build and matching fingerprint before loading. A changed conversation invalidates previously restored slot routing. A load response means reuse is pending verification; missing runner telemetry stays unverified. This is not an exact mid-generation continuation guarantee.

Checksums detect corruption; they do not authenticate an archive's author. This format is not signed or encrypted. Treat bundles, native states and tool results as sensitive conversation data. Server credentials and tool permissions are not exported as connection settings or restored. Sensitive text deliberately present in messages and generated files remains in the export.

## Validation and remaining scope

Automated coverage includes ZIP64 round trips, inline media, generated attachments and re-export, original preservation, missing files, corrupted required records, future schemas, duplicate/unsafe entries, optional native failure, store-write rollback, history drift and missing cache telemetry. The Electron smoke test uses the real renderer and preload with isolated data to exercise export and import and check layout and console errors.

Native portability remains limited to the previously certified local llama.cpp b11960 adapter. This release does not certify other builds, GPUs, multimodal native snapshots, LM Studio native exports or vLLM/LMCache. ZIP64 format is exercised even for small fixtures; actual files above 4 GiB and long-context disk/GPU performance still require hardware stress measurements. Automatic cache quotas/eviction, orphan cleanup, cancellation/progress by byte, cryptographic signing, encryption and distributed cache transfer remain follow-up work. No inference runtime, driver or model is installed or upgraded by this feature.

## 0.13.1 unified bundle load review

Import opens the provenance and compatibility review immediately, before activating the imported conversation or restoring native context. The user can restore conversation with compatible native context, leave the cache unchecked to rebuild, or cancel and leave the imported conversation in the list. Import warnings appear in that same review. Cache snapshots are optional bundle contents and must have been selected during export.
