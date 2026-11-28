# M0: durable capability requests and replies

Status: source increment; M0 remains in progress. Qualification is recorded in [queue-qualification.json](queue-qualification.json). The installed application and release version remain unchanged.

## Implemented behavior

Feature-bound HTTP/MCP connectors and the legacy web adapter now persist complete tool requests in an encrypted runtime inbox before invoking the provider. The inbox and its operation record commit together. A duplicate source event reuses the original record; changed arguments, provider or effect under that identity are rejected. Source event IDs are hashed with the canonical destination scope rather than recorded as raw request content.

The runtime grants a worker a random claim token, with a 60-second lease renewed every 15 seconds during active work. Only the current claim can publish a result. Expired, revoked or interrupted claims cannot overwrite a later attempt. Reads pause for review after interruption; an external effect with an unknown outcome stays uncertain. A stop request or expired lease does not prove that an external service undid an action.

Provider results commit to an encrypted outbox before returning to the caller. A result being available is distinct from its delivery being confirmed. Normal chat and the coding executor save the tool message first, then acknowledge its outbox receipt. The durable message contains a result ID and digest, never the live claim token. The coding executor still requires its original acceptance checks before completing a task.

After a crash between message persistence and acknowledgement, the trusted desktop host can verify the saved message content, conversation, task and tool-call identity against the outbox record. It records adoption without calling the provider again. Foreign/imported conversations, modified content and unmatched routes cannot establish that proof. Adoption confirms local message delivery only; it does not complete a task or settle its independent execution journal.

An interrupted delivery without matching saved-message evidence remains uncertain. The UI shows it immediately after recovery, preserves the reply and links to the originating conversation when known. Neither opening the notice nor refreshing settings resends a reply. Unsaved feature choices survive background queue updates.

## States and effect boundaries

| Record | Normal path | Recovery / policy change |
| --- | --- | --- |
| Request / operation | queued → running → completed with durable result | Read: waiting for review; possible remote effect: unknown outcome |
| Reply | ready → claimed → delivered | Ready + lost authority: held; claimed + interruption: uncertain |
| Held reply | Explicit reauthorization can return it to ready | Same destination, provider and result digest must match; no provider invocation |
| Uncertain reply | Matching acknowledgement or verified local-message adoption | Never automatically claimed or resent |
| Cancellation | Queued request or known undelivered reply can be cancelled | In-flight effects or delivery remain uncertain when their outcome cannot be proved |

Every claim and reply retrieval rechecks capability/provider authority. Disabling a feature or replacing its provider blocks further work and buffered delivery. Restoring an unchanged, locally reviewed provider during startup does not invent a permission change; its contract is reverified before replies become readable. Genuine policy changes still hold buffered replies.

The existing hosted-MCP per-invocation approval and native uncertain-call reconciliation remain intact. Independently approved connectors that have not been assigned to a feature retain their previous execution path. Local file/command tools retain their existing execution journals. This increment does not silently reclassify arbitrary connectors or expand authority.

## Persistence and confidentiality

The queue uses SQLite transactions, WAL and FULL synchronization. Queue bodies use AES-256-GCM under a key derived separately from the OS-protected asset key. Authenticated identities include request/provider/effect binding, destination, record ID and result format/digest. Key absence or incompatibility denies queue operations; there is no plaintext fallback. [Node crypto APIs](https://nodejs.org/docs/latest-v24.x/api/crypto.html)

Requests are bounded to 32 KiB. Replies up to 48 KiB use inline encrypted records; larger replies, up to 1 MiB, travel through the existing encrypted asset transport. Asset audience and digests are checked before exposing content. The initial inbox ceiling is 10,000 accepted requests; a full queue rejects new acceptance explicitly. These are implementation limits, not endurance benchmarks.

Queue notifications and replay events contain identifiers/state metadata, not request or reply bodies. New delivery transitions produce durable event cursors. Preview/test reads can inspect a saved result without claiming durable delivery. The parent process remains trusted: these RPCs are not a finished remote-user authorization API and must not be exposed directly to channels or a web gateway.

Existing conversation files retain their current storage behavior. Encrypting queue bodies does not retroactively encrypt legacy chat transcripts, their backups or exports. Credentials are still resolved by the approved connector transport and are not added to queue payloads automatically.

## Schema migration and rollback

Schema v1 is upgraded to v2 after creating `runtime.pre-queue-v1-<uuid>.sqlite` in the runtime directory and checking its integrity. SQLite's `VACUUM INTO` makes a consistent database copy without replacing the original; completion under FULL synchronization includes flushing the copy. [SQLite backup behavior](https://www.sqlite.org/lang_vacuum.html)

The queue schema is added transactionally. Existing preferences, operation records and asset metadata remain. Newer unknown schema versions are rejected before changing journal settings. A missing or unreadable protected key is not replaced to make an old payload appear readable.

Rollback after new work has been accepted requires draining or preserving the v2 queue and its encrypted assets, key reference and delivery ledger. Blindly restoring the pre-migration snapshot would discard later accepted requests. Stop all writers before any operator-led database restore, retain the current data, and verify the restored version explicitly. This increment does not perform a live user-data migration or an automatic downgrade; its tests use isolated profiles.

## Qualification and remaining work

The tests cover atomic acceptance/output failure, duplicate inputs, audience isolation, encryption, missing/wrong keys, corrupted metadata, worker lease expiry, cancellation, policy changes, unchanged-provider restart, large replies, a killed runtime during a remote call, late callback rejection, and saved-message adoption. Coding tests exercise actual message persistence, acknowledgement loss and command-backed completion checks. The Electron fixture runs the actual main/preload/renderer and utility runtime; its model and provider responses are simulated.

This closes request/result persistence for the currently wired capability paths. The following remain M0 work:

- A general typed message inbox and channel-specific receipt/delivery adapters; the current durable input is a host-validated tool request.
- Moving conversation/task execution ownership out of Electron, including migration and rollback qualification.
- Non-local actor grants and a complete user-facing review/resume flow for held/uncertain work. The trusted-host queue APIs already prevent unsafe replay; they are not remote approval endpoints.
- Queue/asset retention, orphan collection, key recovery, export/reference lifecycle and long-run disk/resource budgeting.
- Provider/package qualification, scheduling, independent worker containment and packaged-app qualification.

The runtime still follows desktop lifetime. This is not an unattended service, a new channel connection, or completion of the five capability milestones.
