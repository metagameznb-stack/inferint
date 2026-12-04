# Functionality and unfinished-work review

Latest follow-up: [2026-12-03 workflow connections and performance review](WORKFLOW_REVIEW_2026-12-03.md). The findings below retain their historical scope.

Reviewed 2026-12-02 against 0.54.0, including the M1–M6 coding increment.
This is a source-wide inventory, targeted implementation tracing, a full Windows
regression run and packaged workflow qualification. It is not a claim that every
line, hardware device, server version or deployment environment was exercised.
See [installed update evidence](qualification-0.54.1/DEPLOYMENT.md).

## Findings and follow-up

### 1. Fixed in 0.54.1: incomplete ordinary streams

**Follow-up:** both OpenAI paths now require a completion marker. Premature EOF
retains an interrupted checkpoint and cannot execute partial tool calls. Delayed
responses remain supported. See [coding deadlines](AUTONOMOUS_CODING.md). The
following describes the original finding.

The ordinary OpenAI SSE path in [`src/core.cjs`](../src/core.cjs) returns collected
text after a clean EOF without requiring a terminal `finish_reason` or `[DONE]`.
A local HTTP fixture sent one delta with `finish_reason: null`, then closed the
response normally. `complete()` returned `INCOMPLETE_REPLY` successfully. This is
a reproduced behavior, not a keyword-search suspicion. Network errors still
reject; the gap concerns a clean but premature end of the stream.

The fitted OpenAI/Anthropic transport already rejects responses without a
completion marker in [`src/inference/transport.cjs`](../src/inference/transport.cjs).
The two paths should share completion semantics. A fix needs tests for normal
completion, tool completion, missing terminators, aborts and preservation of
partial output, followed by packaged chat/recovery checks. Otherwise a server
failure can look like a finished answer. The 0.54.0 update recorded this issue; 0.54.1 supplies the repair.

### 2. Fixed in 0.54.1: portable projects and avatars

**Follow-up:** a versioned, hash-bound portable library now carries projects,
historical evidence, submitted sources and custom avatars. Imports rebind IDs
and paths, preserve conflicts, and require fresh destination authorization.
[Format, privacy and restore behavior](PORTABLE_PROJECTS_AND_AVATARS.md). The
following describes the original finding.

[`src/projects/service.cjs`](../src/projects/service.cjs) stores project records
under `<data>/projects`, separate from the state database. Deployment capture
copies selected runtime knowledge, attachments, explicit assets and configuration;
it does not automatically capture that project library. With history enabled,
[`src/deployment/capture.cjs`](../src/deployment/capture.cjs) removes task execution
records but retains `chat.projectId`. Session bundles similarly preserve the
conversation without bundling the project library. A destination can therefore
have a conversation referring to a missing project. This conclusion comes from
tracing capture, installation, session import and project lookup; it is not yet a
cross-PC reproduction.

Custom avatars/settings under `<data>/sprite-display` are another separate data
tree without an automatic, complete configured-deployment capture/restore path.
Selecting an explicit asset is not equivalent to restoring its application
registration and destination-specific permissions.

Add a versioned portable project/avatar manifest, content hashes and ID remapping,
with visible unresolved-reference handling. Restore documents and decisions while
requiring fresh destination workspace/process authorization. Test export/import
on a different data root and machine, including missing assets and name conflicts.
This does **not** affect this local update's complete directory backup.

The private-GitHub backup is intentionally a typed **setup** backup, not a full
state/model/conversation backup. Its scope is explicit in
[`src/backup/profile.cjs`](../src/backup/profile.cjs). The UI and onboarding should
continue to explain that distinction.

### 3. High for unattended coding: planning and check orchestration need tuning

M6 found 14/20 independently solved Qwen tasks in both arms, with updated median
elapsed time 36.72 seconds versus 9.37. Four real planning proposals were rejected
and three public completions failed independent checks. Phi-4 Mini did not produce
reliable structured actions on the tested stack. The evidence gates worked, but
the results do not establish a coding-quality improvement.

Follow-up runs also exposed a workflow mismatch: a model can invoke a long-running
HTTP-smoke recipe through ordinary `run_command`, leading to timeout and explicit
reconciliation instead of the host-managed smoke lifecycle. Separate check-driver
recipes from ordinary short commands, explain supported tools to each model and
add bounded repair for malformed proposals while retaining explicit acceptance.
Use new evaluation tasks after tuning; do not tune on held-out checks and present
them as fresh evidence. See [the complete measured results](qualification-0.54.0/PROJECT_CODING_M6.md).

### 4. Medium: broad server discovery is ahead of verified native control

The shared adapters, upstream catalogs, generic compatibility fitting, native
settings staging and guarded launch/restart paths are real implementations.
They do not prove every advertised setting has an effective live control path.
Native deployment reproduction is concentrated in llama.cpp, Strata, Ollama and
LM Studio; broader adapters have different discovery, staging and verification
coverage. Generic online fitting produces constrained definitions and behavioral
checks, not an unrestricted generated native controller.

Create a versioned per-server matrix separating detected, readable, stageable,
applicable, read-back verified and behaviorally measured capabilities. Prioritize
context/output limits, sampling/thinking controls and safe process relaunch before
claiming universal MTP/speculation, KV/offload or YaRN support. Use the existing
[`runner-adapters`](../src/runner-adapters),
[`inference`](../src/inference) and [`optimization`](../src/optimization) contracts.

### 5. Medium: six messaging channels are catalog entries only

[`src/runtime/catalog.cjs`](../src/runtime/catalog.cjs) lists Telegram, Discord,
Slack, email, Teams and WhatsApp, with no shipped providers for those families.
These are declared future capabilities, not hidden working integrations.
The password-protected browser portal is implemented separately and does not
depend on those providers. Channel-delivered web handoff therefore remains absent.
Keep unimplemented channel choices visibly unavailable until an end-to-end
provider, account setup, delivery, reply and revocation flow exists.

### 6. Medium: Windows availability is after sign-in

The watchdog/sign-in offer, bounded restart, authorized related-server launch,
maintenance and safe repair are implemented. The UI explicitly says this is not
a pre-sign-in Windows system service in
[`src/availability/desktop.cjs`](../src/availability/desktop.cjs). Scheduled
self-improvement is review/recommendation work, not autonomous source rewriting
and deployment. A hung live process and a dead process are different recovery
cases. Add a qualified service-account/boot mode only if that remains a product
requirement; do not rename the current watchdog to imply that behavior.

### 7. Medium: native restore and browser assistance have bounded coverage

Portable conversation restoration and interrupted-action reconciliation exist.
Exportable native KV restoration is restricted to the verified llama.cpp slot
protocol/build and compatible identities/settings, with additional restrictions
for tools and multimodal state in
[`src/sessions/native-slots.cjs`](../src/sessions/native-slots.cjs).
Other servers rebuild context. This is intentional fallback, not a generic
in-memory workflow snapshot or automatic reversal of external side effects.

Web research has no-key browsing, human handoff and resume. Arbitrary Cloudflare,
Reddit and login flows, persistent credentials and cross-device human completion
are not universally qualified. Exercise public-page access, manual completion,
same-session resume, expiry and cancellation on representative live sites.
Challenge pages must remain failures to obtain evidence, not research results.

### 8. Release qualification remains narrower than the feature catalog

This update qualifies a Windows local installation and selected actual packaged
workflows. Independent-PC installation, public Funnel access, physical microphone
and camera combinations, Linux/macOS native control, signed distribution and
cross-hardware optimization endurance remain separate gates. A 2 GiB PDF ceiling
is a bounded ingestion policy, not proof that every such document is usable within
every machine's time/RAM budget. Vector retrieval exists; the coding benchmark's
keyword fallback does not demonstrate a coding-quality gain from embeddings.

Older promotion scripts contain historical fixed versions, for example
`deploy-qualified.cjs` and `promote-app-release.ps1`. Do not run those as a current
generic updater. The current local update is documented with exact package,
profile, backup and launcher evidence; full-convergence/reboot requirements have
not been bypassed or relabelled as passed.

## Coverage across the codebase

All 29 original source subdirectories were included in the inventory. The 0.54.1
follow-up adds `portable`, with [dedicated qualification](qualification-0.54.1/REPORT.md). The table records
what was inspected and where evidence remains narrower than implementation.
Root modules for core storage, model requests, master prompts, native requests,
preload and the desktop host were also included.

| Areas | Existing functionality | Main remaining gap or boundary |
| --- | --- | --- |
| `chat`, `renderer` | Universal composer, attachments, modes, shared conversations | Physical/live modality coverage; project portability |
| `projects`, `tasks` | Spec acceptance, graphs, pause/resume, maps, memory, checks/blockers | Real-model planning reliability, overhead, check recipe semantics |
| `execution`, `repositories` | Scoped native commands, worktrees, review/undo, reconciliation | No universal rollback of external side effects |
| `inference`, `runner-adapters`, `control` | Protocols, discovery, schemas, staging and selected native control | Per-server/version effect verification; ordinary SSE terminal gap |
| `optimization`, `context` | Resource policies, measured experiments, context controls | Broad MoE/server/hardware portfolio and long-term tuning acceptance |
| `sessions` | Portable checkpoints, attachments, conditional native slots | Broader native state support; destination acceptance |
| `deployment`, `backup` | Installable captured runtimes/assets; typed setup backup | Independent-machine qualification of portable state |
| `availability`, `lifecycle` | Setup offer, after-sign-in watchdog, care jobs | Pre-sign-in service and broader failure qualification |
| `remote` | Password portal, chat workflows, transfer, approvals, restart | Independent-device/public tunnel and physical browser media |
| `web`, `cowork` | Browser research/handoff, selected target observation/actions | Live-site coverage and channel-delivered handoff |
| `speech`, `vision`, `native` | Local media providers, model routing, native workers | Backend/device/platform combinations beyond tested fixtures |
| `memory` | Scoped notes, import, keyword/vector retrieval | Evaluation of relevance/quality and cross-machine project bindings |
| `sprite` | Starters, static/import/generate, three proportional display modes | Broader hardware generation qualification |
| `runtime`, `capabilities` | Provider/policy/tool dispatch and audit boundaries | Messaging providers and external-provider compatibility |
| `observability` | Journals, diagnostics, model timing and failure data | Evidence should drive ongoing tuning; not universal qualification |
| `testing` | Explicit marked isolated app/browser fixtures | Scripted model/tunnel responses do not prove real-service reliability |

## Scaffolding review

No new blanket finding of fake runtime implementations was established. A source
scan for TODO/FIXME/stub/placeholder terms mostly found UI input placeholders,
spec-validation rejection rules and deliberately unavailable capabilities.
Those are not missing implementations by themselves.

The actual desktop bridge exposes **341 actions**. A naive scan counts only the
initial 325-entry set and misses 16 additions. Handler registration spans
subsystem modules and dynamic maps, including voice, repository review and
optimization. Those apparent missing handlers were traced to their registrations;
they are not reported as dead buttons. Remote access uses its own restricted
chat-facing action set, and installer setup has its own bridge.

This review added exact-archive opt-in execution for existing project/browser
fixtures so the installed candidate could be tested, rather than treating source
checks as packaged acceptance. Fixture admission requires its mode flag, pinned
actual archive bytes, exact disposable data home and each workflow's existing
marker. Normal startup does not enter the fixture path.

The first two findings are addressed by 0.54.1. Next, tune real-model
planning/check execution. Follow with explicit server
coverage and independent-machine/device acceptance before widening alpha claims.
