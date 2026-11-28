# Shared runtime and capability contracts

Status: proposed. Applies to all five capability families. See [rollout gates](06-rollout-and-tests.md).

## Baseline and required changes

Inferint 0.22 has durable coding tasks, verification, source checkpoints, capability activation, typed HTTP GET, instruction-only skills and a constrained hosted MCP client. Its model history is primarily text; hosted MCP outputs are text-only. Web research currently depends on a machine-specific installed connector. The main Electron process owns services, credentials and startup. Renderer network access and device permissions are deliberately restricted.

This plan requires new typed asset/stream/provider interfaces and separation of runtime ownership from the desktop UI. It must not widen the existing generic GET/MCP bridge to arbitrary binary uploads, private networks, credentials or process launches. Existing capability manifests and native saved-state formats continue to load; new privileges require a new reviewed grant.

## Architecture

```mermaid
flowchart TD
  Clients[Desktop / private web / channel adapters] --> Inbox[Authenticated input + durable inbox]
  Inbox --> Router[Policy + conversation/task router]
  Router --> Context[Scoped retrieval + typed context builder]
  Context --> Model[Qualified inference adapter]
  Model --> Broker[Capability and effect broker]
  Broker --> Workers[Browser / media / embedding / speech workers]
  Workers --> Assets[Protected asset + provenance store]
  Model --> Delivery[Output policy + durable outbox]
  Delivery --> Clients
  Broker --> Journal[Operation journal + attention/resume]
  Inbox --> Journal
```

The runtime is the single authoritative writer for mutable application state. Local clients use an authenticated named pipe on Windows or owner-protected Unix socket on Linux. The remote gateway exposes a deliberately smaller HTTPS API. No remote client receives Electron IPC, Node APIs, model-server credentials or a raw CDP endpoint.

## Core records

The following fields are required semantics, not a final database migration syntax:

```text
InputEnvelope
 id, actorId, authEvidenceRef, conversationId, taskId?, workspaceId,
 sourceAdapter, sourceEventId, sourceThreadId, replyRouteId,
 receivedAt, parts[text | assetRef | transcriptRef], provenanceRef,
 audienceId, policyRevision, trustClass, correlationId

AssetManifest
 id, ownerId, audienceId, sha256, detectedMime, encodedBytes,
 dimensions?, durationMs?, originalSourceRef, acquiredAt,
 parentAssetId?, derivationRecipeHash?, retentionClass,
 encryptionKeyRef, provenanceRef, untrusted=true

ProviderBinding
 id, kind, version/hash, runtimeHash, modelHash?, tokenizerHash?,
 input/output modalities, maxContext/input limits, device profile,
 permissionGrantRef, credentialRef?, health/qualification receipt

CapabilityOperation
 id, inputId, taskId?, capabilityId/version, actorId, policyRevision,
 requestDigest, effectClass, phase, checkpoint/progress,
 idempotencyRef?, remoteReceiptRef?, outcome, needsInputReason?
```

A model sees safe asset IDs, bounded content and relevant provenance, never arbitrary local paths or secret references it can dereference. External URLs containing credentials/signatures are stored as protected source references and redacted in ordinary logs. Provider-specific identifiers are not reusable grants.

## Permissions and authority

Every capability MUST have an explicit disabled state and provider binding. A deployment policy may deny a feature, deny capture/public-network capability providers, or allow only specified providers. User preferences cannot override a deployment denial. Provider changes invalidate queued/in-flight authorizations and require revalidation before further work; failures never silently select a replacement. The interface must distinguish disabled, not implemented, not configured, unavailable and policy-denied states. These controls apply to every future adapter, not only web access. Actual implementation progress is recorded [separately](implementation.md).

First-party adapters use host-validated descriptors with separate effects:

| Scope family | Examples of independent grants |
| --- | --- |
| Web | Public search; public page read; named authenticated browser profile; domain-specific external action |
| Memory | Read/write/delete a named topic space; ingest selected sources; export a space |
| Media | Import selected files; approved web download; camera/mic device and capture session; cloud upload |
| Channels | Receive from named account/channel/actor; reply to the same route; send to new recipients; read history |
| Remote | Pair a principal/device; read status; chat; read a workspace; run/review an approved task; administer settings |

Network access, account identity, topic scope and destination audience are checked on every operation. Existing normal-account command authority does not become an OS sandbox; new helpers must have their own containment qualification. Permissions cannot be expanded by a website, transcript, skill, message attachment, model tool call or provider metadata.

Pre-approved bounded reads and replies to an explicitly configured incoming conversation can run without repetitive prompts. Sending elsewhere, changing permissions, exposing a service publicly, importing third-party executable code or using a new cloud data destination requires separate authority. Current hosted MCP per-invocation approval remains intact; an adapter may not label an unknown MCP action harmless to avoid it.

Private data in model context creates an outbound-disclosure problem. Source labels and prompt instructions alone are not a complete DLP boundary. Default policy requires explicit disclosure approval before private-topic material enters public web queries or a new recipient route. Prefer a separate public-research task that receives only the approved research question. Do not claim that semantic paraphrasing of secrets can always be detected.

## Provider and worker lifecycle

Provider states: `not_configured → provisioning_review → installing → probing → ready`; operational states `busy`, `degraded`, `needs_auth`, `needs_permission`, `policy_blocked`, `unavailable`, `quarantined`. Configuration is explicit; failure never silently swaps providers, precision, model, destination or account.

Trusted runtime packages require pinned publisher/source, hash/signature verification, license/SBOM review, staged installation, a health probe and rollback. Model files, tokenizers, projectors, phonemizers and voices are distinct versioned assets. Prefer non-executable formats; disable remote model code and unsafe deserialization. Repository analysis still cannot install dependencies or run scripts. Any future local third-party executable extension requires its own approved containment path.

Workers run with bounded CPU/RAM/disk/time and least required filesystem/network/device access. Browser and decoder isolation is independently certified; path checks and Job Objects are useful supervision, not proof of filesystem/network containment. A containment failure disables that provider instead of falling back to unrestricted execution.

## Durable jobs, attention and resume

Job phases: `queued → acquiring → processing → generating → delivering → completed`, with side states `waiting_user`, `retry_wait`, `cancelled`, `failed`, `outcome_unknown`. Acknowledgements and checkpoints are fsynced before claiming durable acceptance. A local SQLite transaction owns job changes, inbox deduplication, references and outbox entries; large files are staged/hashed before transactional publication.

Reads retry only within budgets. Writes, sends and remote effects are journaled before dispatch. Unknown outcomes require reconciliation or a provider-proven idempotency mechanism; “exactly once delivery” is not promised across arbitrary services. Crash recovery does not replay an operation merely because its receipt is absent.

`NeedsInput` includes job/task IDs, stage, reason, a safe preview, permitted actions, expiry and a resume token tied to policy/source versions. Notify on transition, keep a durable banner, close resolved notices and avoid repeated prompts for the same blocker. Login/challenge/camera/credential decisions resume the same job after revalidation, not a newly generated approximation. A stale approval cannot authorize changed recipients, arguments, assets or provider identities.

Live capture is not restartable from nonexistent samples: after a crash mark the gap and require a fresh capture session/permission as applicable. Offline channel ingress has provider retention limits; reconcile history where supported and display a gap otherwise.

## Asset store, retention and export

A dedicated protected store holds original media and derived assets by ID/hash. Enforce independent encoded-size, decoded-size, CPU, duration, frame and output limits before/through processing. No executable attachments, auto-open of downloads or automatic URL following by a decoder. Scrub unnecessary metadata in derived copies while retaining provenance of transforms.

Raw mic/webcam storage is off by default. Temporary capture buffers are bounded and cleared at stop; retaining transcripts, frames or recordings is a distinct choice. Topic memory ingestion is never implied by merely reading/seeing/hearing content. Asset deletion follows reference counts and policy, and explains retained conversation exports/backups rather than falsely promising universal erasure.

Extend portable bundles with typed attachment manifests, hashes, derivation recipes, permissions omitted and optional large-media inclusion. Source evidence may be portable; caches/embeddings/native contexts have separate compatibility requirements. Browser profiles, cookies, OAuth tokens, channel bot tokens, Tailscale state and pairing credentials are never conversation-bundle attachments. Imported capabilities/memory/remote tasks require local authority review.

## Scheduler and performance accounting

Initial priority order: stop/revoke/attention; interactive audio; active model generation; selected-image requests; channel replies; batch video; embedding/reindex jobs. Use leases per GPU/provider and bounded queues. Reserve resources for the resident model, pause background work under pressure, and show the bottleneck. Do not silently evict/change the active model or invalidate KV state to load another modality.

Every benchmark records hardware, OS, model/runtime hashes, precision, input sizes, warm/cold state, concurrency and per-stage timing. Proposed profiles: **C** = CPU-only 8 logical cores/16 GiB RAM; **G8** = 32 GiB RAM/8 GiB dedicated VRAM; **G16** = 64 GiB RAM/16 GiB VRAM. These are test configurations, not assumed descriptions of the user's PC. Cloud service latency and cost are separately measured. Provider setup shows supported profile/language combinations and expected resource use from measured qualification receipts.

## Shared acceptance gates

- A process crash/reboot preserves accepted jobs, source references and replies without duplicate side effects.
- A revoked principal, topic, device or provider loses access before the next operation; buffered content is not subsequently delivered to the revoked route.
- Cross-topic/cross-user/cross-channel negative tests yield zero unauthorized content in retrieval, model context, logs and outputs.
- Untrusted input cannot change grants, model-server settings, executable recipes, audience or channel identity.
- Local-only configurations produce zero external inference/media/embedding traffic, verified at the network boundary.
- Existing 0.22 conversations, task budgets, restore review, capability approvals and normal coding flows retain regression coverage. New capability scope never migrates into an active grant without review.

Sources for OS/runtime mechanisms: [Windows service identities](https://learn.microsoft.com/en-us/windows/win32/services/service-user-accounts), [systemd service lifecycle](https://www.freedesktop.org/software/systemd/man/latest/systemd.service.html), [Electron session/device permission hooks](https://www.electronjs.org/docs/latest/api/session). The architecture and gates above are Inferint design decisions.
