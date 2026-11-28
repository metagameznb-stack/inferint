> Topic-memory semantic source increment now adds strict local embedding setup, resumable vector generations and explicitly activated hybrid retrieval. See [implementation and remaining gates](memory-semantic-increment.md). M2 remains in progress; installed 0.23.0 is unchanged.

> Topic-memory source increment now adds encrypted spaces and cited lexical retrieval. M2 remains in progress; [implementation and remaining gates](memory-increment.md). Installed 0.23.0 is unchanged.

> Current delivery: shared-runtime chat/coding shipped in 0.22.1; web research preview ships in 0.23.0. M0 and M1 remain in progress. See [web release](../../RELEASE_0.23.0.md). Earlier status statements below describe the original design/source increments.

# Execution record — foundation increment

Status: **M0 in progress. M1–M8 not started. The full requested plan is not complete.**

The next source increment adds [durable capability request/reply queues](queue-increment.md), including encrypted bodies, fenced claims and acknowledgement after chat persistence. Latest evidence is recorded in [queue-qualification.json](queue-qualification.json); the original foundation qualification remains historical evidence for the previous source snapshot.

The subsequent increment migrates the [complete autonomous coding path into the runtime](execution-increment.md), with authoritative active checkpoints, read-only host projections, conflict-aware recovery and explicit window-close continuation. Its latest source hashes and evidence are in [execution-qualification.json](execution-qualification.json). The subsequent [chat increment](chat-increment.md) migrates ordinary generation and manual/automatic compression into the same runtime, reusing the existing journal, delivery and recovery mechanisms.

This increment changes source, not the installed 0.22.0 application or its existing user data. It does not certify new web browsing, embeddings, vision, speech, channel connections or Tailscale operation. No installer/version bump should imply those features shipped. The application retains its normal-user default; this work provisions no account, service, subscription or public listener.

## Implemented source

- A separate capability runtime launched through Electron utilityProcess. Authenticated, bounded local named-pipe RPC on Windows; owner-protected Unix socket path exists but Linux is not qualified. An independent Node child-process route supports regression tests. This process is not an OS sandbox. An opt-in window-close setting keeps active coding alive with the desktop broker; application quit still stops execution.
- SQLite WAL/FULL durability for capability preferences, operation records and event cursors. Duplicate source IDs with conflicting content are rejected. Interrupted reads pause; possible external effects become uncertain. A second runtime cannot recover the first runtime's active database. Unknown effects require verified reconciliation, never automatic replay.
- Fifteen independently addressable feature controls, including separate microphone capture and file transcription. All start disabled unless migrating an already-enabled legacy web connector. Unimplemented features have no selectable operational provider. These controls do not themselves implement those features.
- Explicit provider selection, stale-review rejection, environment precedence and invalidation of queued/in-flight authorization. Web replacements can reuse locally approved HTTP/MCP connectors through their existing transport and approval mechanisms. Selection does not add missing search/browsing behavior to a connector. Previously assigned providers remain bound to the feature after replacement or deactivation.
- Environment restrictions for disabled feature IDs, local-only capability providers, denied live capture and per-feature provider allowlists. The main application's generic connector broker also blocks public-network calls under local-only capability policy, including in coding runs and connector tests. Instruction-only skills retain their existing local behavior. Existing model-server connection settings remain a separate authority boundary.
- Chunked encrypted asset publication with AES-256-GCM per chunk, audience-bound authenticated metadata, SHA-256 provenance, bounded imports and no plaintext fallback. The asset key is wrapped through Electron safeStorage, separately from runtime data. Initial generic ingestion is limited to 25 MiB; larger video budgets are not implemented. MIME is an untrusted declaration until the later decoder qualification.
- Typed input-envelope validation rejects undeclared fields, arbitrary asset paths and malformed authority references. A separate encrypted tool-request inbox is now wired to feature-bound calls; the general message-envelope ingress and remote authentication remain open.
- Capabilities settings UI with enable/disable and provider selection, visible unavailable reasons, refresh, durable review notices and verified-outcome recording. Notices appear in the main attention panel. Hosted MCP still needs its connector-specific reconciliation; recording a runtime review does not send or retry anything.

Unassigned repository connectors retain their independent activation grants. Disabling the built-in web feature is not represented as a semantic filter over every possible third-party tool. Deployments requiring no public capability network access must use the local-only policy; an arbitrary hosted tool cannot be assumed harmless from its description. These are application-enforced restrictions, not protection against a local owner who modifies the application or policy file.

## Configuration

Source UI: advanced features → Capabilities → Capability availability and providers. Select an already reviewed HTTP/MCP connector to replace the legacy web provider. Existing hosted-MCP invocation approval is unchanged. Provider failure does not choose another provider. Individual capability switches do not revoke independently configured model-server connections or unrelated command recipes.

For managed environments, set `INFERINT_CAPABILITY_POLICY` to an absolute JSON file path before launching Inferint. For example:

```json
{
  "schema": "inferint.environment-policy/1",
  "localOnly": true,
  "denyCapture": true,
  "disabled": ["web", "channels.telegram", "channels.discord", "channels.slack", "channels.email", "channels.teams", "channels.whatsapp", "remote"]
}
```

The deployment operator owns that file's OS permissions. The renderer/model cannot edit it. Policy is loaded at runtime startup; restart is required after external changes. Invalid policy makes capability actions unavailable instead of silently using unrestricted defaults. Local-only capability policy is not a blanket claim that the rest of the legacy application cannot use a separately configured remote inference server or approved coding command.

Use `allowedProviders` to restrict a feature to exact provider IDs shown in settings, such as `legacy.strata` or `connector.<approved-capability-uuid>`. An empty allowlist permits no provider for that feature. There is no hidden fallback or automatic package installation.

The protected asset key must remain with its OS identity/profile. Do not export it, browser cookies or runtime authentication tokens into conversation bundles. Losing the key makes encrypted assets unreadable; the implementation refuses to overwrite an unreadable existing key. Backup, key recovery, deletion/reference-counting and export integration remain M0 gates below.

## Verification evidence

The original foundation qualification passed **343/343 tests**, including **15 new runtime/asset/provider tests**. Its source hashes remain in [qualification.json](qualification.json). The subsequent queue increment has separate final counts, source hashes and evidence in [queue-qualification.json](queue-qualification.json). Neither report qualifies the remaining M0 gates or later capability families.

Actual Electron UI qualification covers the real utility process, named pipe, SQLite persistence and renderer enable/disable behavior. Actual full-app source smoke covers startup/render/shutdown with a fresh isolated profile. Connector replacement tests use the real registry/broker/runtime with simulated provider responses; they are not live provider certification. Asset tests use real encryption and pipe transfers, including corruption and cross-audience denial.

## M0 gates still open — do not advance the milestone

1. General typed-message/channel ingress and delivery adapters. Durable encrypted request/result queues, transactional acceptance, acknowledgement after local persistence and replay events are implemented for feature-bound capabilities and legacy web. Those paths are distinct from a general conversation/channel inbox.
2. Finish permanent conversation ownership/idle-edit migration and qualify full rollback. Autonomous coding, ordinary chat and compression now run and checkpoint in the runtime, with checked handoff to the legacy host afterward. Electron still brokers credentials, approvals and token measurement. This remains distinct from unattended-service persistence.
3. Host-enforced per-actor/per-audience grants for future non-local clients and general signed/scoped resume contracts. Authenticated projection receipts now support local checkpoint recovery, but they are not actor grants or a finished remote/channel permission system.
4. Provider qualification receipts, pinned package/model provisioning and rollback, resource scheduling and independently contained worker integration. A reviewed connector retains its original contract but has not passed the new feature-specific benchmark gates.
5. Asset reference lifecycle, deletion/retention, provenance catalog, key recovery and backup/export migration. Current assets are internal foundation infrastructure, not user-facing image/video support.
6. Full migration/crash/security qualification and a packaged-app test before declaring M0 complete or building a new public installer.

Architecture review: proceed with the first bounded public-web slice using the current runtime, then topic memory, vision, speech and communication integrations in dependency order. Close each slice's applicable permission, persistence, containment and recovery gates before release. Standalone service, remote-actor and channel-provisioning infrastructure is deferred to the features that require it; it is not a universal prerequisite for public research. M0 remains open until its broader migration/lifecycle and release gates are qualified. Missing external accounts should become explicit durable attention items when their actual milestone reaches setup; they are not grounds for marking an unimplemented feature complete.
