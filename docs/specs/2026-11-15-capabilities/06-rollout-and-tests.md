# Delivery, qualification and rollout

Status: proposed implementation plan, not a completion report. All targets require measurement. [Roadmap JSON](roadmap.json) provides the dependency graph; [sources](sources.md) records external constraints.

## Delivery sequence

| Milestone | Deliverable | Dependencies | Release evidence |
| --- | --- | --- | --- |
| M0: common foundation | Typed input/assets, provider bindings, grants, durable operations, runtime/client boundary, vault migration | Existing 0.22 baseline | Crash/replay, permission revocation, migration/rollback and no-secret-export tests |
| M1: useful web research | Search, fetch, extraction, snapshots, citations; then isolated browser and resumable login/challenge handoff | M0 | Supported-site corpus, real challenge handoff, SSRF/egress negatives and multi-page task recovery |
| M2: defined-topic memory | Explicit spaces, source ingestion, hybrid retrieval, evidence, deletion and embedding migration | M0; M1 for optional web-source capture | Held-out retrieval/grounding set, no cross-scope leakage, generation rollback |
| M3: vision | Images first; then local video, web video and visible session-based webcam | M0; M1 for web media | Real model probes, bounded media decoding, temporal coverage, device stop/permission tests |
| M4: speech | Dictation/file transcription/read aloud; then streaming turn manager and barge-in | M0 | Locale/hardware quality and latency reports, silence/echo tests and exactly-once final transcript commits |
| M5: private remote | Tailscale Serve, paired web client, runtime supervision, opt-in unattended setup | M0; reuse M3/M4 for optional remote capture | Real tailnet authorization and reconnect tests; separate UI-close/logout/reboot profile results |
| M6: initial channels | Telegram, Discord, private Slack, then email | M0; M5 provides private approval UI | Real-account soaks, provider consent, duplicate/uncertain-send/actor-isolation gates |
| M7: enterprise/conditional channels | Teams; eligible WhatsApp only | M6 plus registrations, ingress and current policy approval | Tenant/platform qualification and policy eligibility; no simulated-only release |
| M8: integrated qualification | Cross-capability workflows, resource scheduling, endurance and published support matrix | All enabled milestones | Long-run report, costs/limits, backup/restore and rollback rehearsal |

M1–M4 can have independent implementation spikes after M0, but shared runtime and permission contracts must settle before integrations diverge. Do not promise delivery dates before model/runtime packaging, service migration and provider registrations are spiked. Ship small vertical slices behind disabled-by-default feature flags rather than enabling every provider together.

M7 is optional for the core release. If Teams prerequisites or WhatsApp eligibility remain unavailable, keep those adapters disabled and qualify M8 against the enabled feature set. Publish the exclusion; do not let a policy-blocked optional platform prevent useful core capabilities from shipping.

The first demonstration should be: research several public pages → review and save selected evidence to a named memory space → answer with citations → read the answer aloud → resume the same task through a paired private browser. Add channels only after this shared path is reliable.

## Required implementation work packages

1. Extract runtime state ownership without changing existing saved conversation/task semantics. Use versioned RPC contracts and compatibility tests. Add a durable job/event/outbox schema before background delivery.
2. Introduce asset manifests and bounded streaming transport, avoiding base64 media in every conversation message. Preserve text history compatibility. Exports include portable evidence and explicit missing-asset records, never credentials or browser profiles.
3. Implement a provider manager with pinning, license inventory, local capability probes, health, cancellation, quotas and uninstall. Distinguish executable code, model weights, remote services and instruction-only skills.
4. Centralize actor, origin, topic and output-audience checks. Integrate existing approval, uncertain-operation reconciliation, progress guards and pending-user-input notifications.
5. Add each feature's settings, diagnostics, setup tests and degraded states before enabling its autonomous tool surface. A capability marked installed is not automatically authorized or compatible.
6. Build a qualification runner that captures software/model hashes, hardware, language, provider mode, dataset version, costs, latency distributions and failures. Separate mocks, controlled fixtures and live-provider evidence.

## Shared acceptance matrix

| Area | Required cases | Pass condition |
| --- | --- | --- |
| Durability | Kill before/after persist, dispatch, acknowledgement, send and completion | No lost acknowledged input; no replay of unknown side effects; pending work recoverable |
| Authority | Revocation, tenant collision, group audience, forged source instructions, imported grants | No unauthorized success; no imported authority silently activated |
| Privacy | Local-only mode, cloud failure, vault/export/log inspection, deletion | No silent cloud fallback or secrets in model/log/export; documented backup retention |
| Resource scheduling | Concurrent LLM, ASR, embedding, browser and video work | Responsive stop/voice path; bounded queues and explicit overload; no silent model substitution |
| Media/network | Redirect/DNS rebinding, subresources, malformed files, hostile playlists, archive/decode bombs | Network and filesystem boundaries enforced outside model prompts; bounded failure |
| Human handoff | Challenge, reauthorization, policy block, ambiguous send | One actionable durable notice; preserved request; authorized resume without repeated prompt loop |
| Recovery | Offline, sleep, token expiry, provider quota, process crash, revoked permission | Distinct useful status; bounded retries; no false success or lost cursor |
| Migration | Existing conversations, native caches, topic generations, service identity/vault | Conversation portability preserved; compatibility review for acceleration; reversible migration |
| Accessibility | Keyboard, screen reader, live captions, device indicator, no-audio mode | Core workflows usable without voice, camera or color-only status |

## Performance and quality evidence

Use the C/G8/G16 proposed hardware profiles in [runtime](00-runtime.md), with exact CPU/GPU/driver/model versions in each report. Evaluate cold start, warm steady state and contention separately. Report p50/p95/p99, failures, sample size and confidence intervals where meaningful. A provider's published benchmark is not an Inferint result. Cloud latency includes network and rate limits; streaming time-to-first-output does not replace total latency or accuracy.

| Feature | Dataset / workload | Initial qualification target; details in feature spec |
| --- | --- | --- |
| Web | 60-site controlled corpus plus permitted live canaries | At least 95% extraction on declared supported public pages; correct evidence links; blocked sites reported separately |
| Memory | Five topics, 200 held-out questions including unanswerable/cross-topic cases | Recall@10 ≥0.90; citation precision ≥0.95; unanswerable hallucination <5%; zero unauthorized topic disclosure in suite |
| Vision | Images, temporal video, corruption and permission fixtures | ≥90% supported-set visual QA target; accurate coverage/timestamps and visible camera lifecycle |
| Speech | At least 20 speakers / five hours per initial locale; 200 TTS phrases | WER ≤8% clean / ≤18% noisy; entity accuracy ≥95%; TTS intelligibility ≥98%; stratified reporting |
| Channels | Each actual provider plus outage/replay fixtures | At least 72-hour soak; no duplicate task/effect in injected replay tests; unknown sends held for reconciliation |
| Remote | Paired clients on actual tailnet, service profiles and mobile reconnect | Authentication negatives rejected; supported lifecycle claims verified independently |
| Integrated | Seven-day unattended host test with injected failures and human pauses | No unbounded loop/queue growth; work resumes after authorized input; no false completion |

Targets may be revised only with a recorded decision, dataset rationale and visible support limits. Do not weaken acceptance tests merely to mark a task complete. A feature failing an optional hardware/language profile may ship with that profile disabled and a clear support matrix; a security boundary failure blocks the affected release.

## Cost and capacity controls

Setup estimates costs using current selected-provider tariffs and measured units, rather than embedding research-day prices. Track search queries, fetched pages/browser time, embedding tokens and index bytes, vision frames/input tokens, speech minutes/characters, channel messages and ingress/relay hosting. Separate provider charges from local RAM/VRAM/disk/power costs. Show per-task and monthly limits, remaining quota, cloud-disclosure choices and what happens at exhaustion.

Never require a paid cloud subscription for the basic local image/speech/memory path once supported models are downloaded. Web search quality and platform connections can require user-chosen accounts or paid access; display that prerequisite. Offline capabilities remain available when web/channel services fail. Do not advertise offline operation for a provider that only proxies to cloud.

## Rollout and rollback

- Preserve 0.22 data with an encrypted/appropriately protected pre-migration backup and a tested restore procedure. Version schemas and RPC; reject unsupported versions clearly. Do not rename legacy persisted identifiers as part of this feature work.
- Feature flags are per installation/provider and grants are per actor/route. Enable a limited internal cohort, then private opt-in, then wider release after the declared gates. Record policy/SDK revalidation dates.
- Rollback disables new adapters and stops new sends/capture. Preserve jobs, inbox/outbox, uncertain effects and evidence for reconciliation. Do not roll back a sent message by deleting local records or automatically resend after downgrade.
- An index rollback selects a compatible retained generation; original sources remain authoritative. A model rollback must validate embedding/vision/speech compatibility rather than reuse incompatible derived artifacts.
- Revoking Tailscale/service setup removes only Inferint-owned exposure/startup entries. Explicitly confirm provider-side token revocation and any selected data deletion; never delete unrelated projects or tailnet configuration.
- Release notes distinguish implemented, experimentally qualified, policy-blocked and unsupported combinations. Publish actual test results and known failure modes.

## Decisions to resolve during implementation spikes

The plan can proceed with these defaults; they are not questions that block delivery of this specification.

| Decision | Proposed default | Evidence before changing |
| --- | --- | --- |
| First operating system | Windows desktop, Linux independently qualified | Native packaging and service/device tests |
| Local/cloud | Local-first; cloud separately opt-in per capability | Actual hardware quality/latency and explicit disclosure |
| Initial language | English first; add locales only after stratified qualification | Speaker and retrieval datasets; model licenses |
| Memory backend | SQLite source/FTS plus bounded exact vector helper | Measured scale threshold and native packaging before Qdrant adoption |
| Remote exposure | Private Serve plus Inferint authentication | Separate explicit product decision for any public service |
| Background identity | Normal user by default; optional scoped/unattended setup | OS-approved provisioning and vault/lifecycle tests |
| Platform distribution | Owner-controlled private integrations first | Marketplace/enterprise consent and business approval |
| WhatsApp | Disabled until eligibility confirmed | Current official terms, regional applicability and platform approval |

Research must be refreshed at implementation and release. In particular, Reddit's announced 2027 changes, WhatsApp policy, Teams SDK support, provider rates/quotas, speech dependency licenses and Tailscale lifecycle behavior are time-sensitive gates.
