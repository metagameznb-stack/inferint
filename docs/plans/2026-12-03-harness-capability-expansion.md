# Plan: useful capabilities from Hermes, OpenClaw, NemoClaw and Pi

Status: H0–H4 implemented and source-qualified; finalized 2026-12-04.
H5–H10 remain proposals. No production update or general coding-quality claim.
Baseline: Inferint `1570f74`. See the
[comparison and primary sources](../research/2026-12-03-harness-comparison.md).

Owner priority update, 2026-12-04: the next targets are coding diagnostics,
personal memory, executable workflows and event triggers. See the
[selected scope and staged acceptance plan](2026-12-04-existing-feature-reinforcement.md).
Multi-agent work is deferred; the historical H5–H10 sequence below is not the
current next-work order.

## First-tranche implementation

H0–H3 now use explicit action inventories, sealed runtime inputs, the existing
versioned skill registry, bounded source inspection, a quick risk scanner,
no-tool AI workflow drafts, selected-history recall and opt-in verified-task
proposals. [User guide, security and rollback](../WORKFLOWS_AND_RECALL.md).

The user added import plus AI-defined skills from repository/article evidence.
Both are implemented as inactive instruction drafts. Source/candidate scans are
separate; high-risk candidates are quarantined. No downloaded skill scripts run.
Static scanning is a heuristic, not an install-safety certificate. Existing host
permissions and execution/recovery remain authoritative.

Real-model tool discovery and learned-workflow quality are experimental gates.
Measurements must include failures, exact-answer formatting and added round trips;
fixture/UI success cannot establish model quality. See the
[qualification report](../qualification-harness-2026-12-03/REPORT.md). H4 is now implemented in a [separate automation increment](../AUTOMATIONS.md). H5+ remains proposed.

## Product outcome

A user can correct work while it runs, find relevant earlier decisions, reuse
an approved workflow and schedule it for later. Additional clients and optional
workers use the same controls, recovery and evidence as desktop chat. Small
local models need not receive every tool schema or load additional models to
use these features.

Keep all new services optional and reuse the existing runtime, resource planner,
memory stores, skill registry, session restore, deployment packaging and review
interfaces. The desktop remains the owner of primary-model selection. Every
milestone ends with a reviewable result before proceeding to the next one.

## Shared architecture

```mermaid
flowchart TD
    U[Desktop, portal, optional channel or IDE] --> A[Versioned action contract]
    A --> I[Durable input and job admission]
    I --> R[Existing execution runtime and recovery]
    R --> T[Approved tool and skill catalog]
    R --> K[Scoped recall and workflow proposals]
    R --> W[Resource-admitted child agents]
    T --> B[Existing host broker and execution policies]
    B --> P[Current providers or optional isolated backend]
    R --> O[Durable results, approvals and delivery]
    O --> U
```

An extension, channel, skill, memory result or child agent cannot grant a
permission. Its request reaches the same host policy checks as today's tools.
The existing output-delivery queue remains an output queue: input steering and
scheduled runs get distinct records and state machines, sharing proven lease
and persistence utilities where practical.

## Milestones and review points

Complexity is relative engineering scope, not a time or line-count promise.

| Step | User-visible result | Depends on | Complexity |
| --- | --- | --- | --- |
| H0 | Consistent action contracts across clients | Existing source | Medium |
| H1 | Adjust current work or queue the next request | H0 | Medium |
| H2 | Portable skills and on-demand tool discovery | H0 | Medium |
| H3 | Selected-history recall and reviewed learned workflows | H2 | Large |
| H4 | Reviewed reminders and recurring tasks in the portal | H0, H1 | Large |
| H5 | One working messaging channel: Telegram private messages | H0, H4 delivery contract | Medium |
| H6 | One bounded research/review child agent | H0, H1, H2 | Large |
| H7 | Branch a conversation at an earlier message | H0, H1 | Medium |
| H8 | Optional TS/Python semantic diagnostics | H0; existing coding M5 checks | Medium |
| H9 | Stable headless client contract, then an IDE/ACP pilot | H0, H1 | Large |
| H10 | Optional fine-grained network/isolation provider pilot | H0; separate feasibility gate | Large/uncertain |

Recommended first tranche: **H0, H1, H2 and H3**. These improve the existing
desktop/portal experience without requiring a messaging account, container
runtime or another resident model. H4-H6 are the next tranche. H7-H10 are
separately selectable; they should not hold up an alpha release of the first
tranche. Do not rename these steps to the already completed project-coding
milestones M1-M6 in persisted project records.

### H0 — Declare actions and tool contracts explicitly

Replace preload-prefix discovery with reviewed descriptors for concrete action
names. Define payload/result versions, event types, availability, read/effect
classification, required scope, approval handling and supported client surfaces.
Separate application actions from model-callable tools, linking them explicitly
where appropriate. Generate transport allowlists from this catalog; retain
hand-written service handlers and existing policy gates.

Primary seams: `src/remote/actions.cjs`, `src/preload.cjs`, `src/main.cjs`,
`src/runtime/contracts.cjs` and capability registry descriptors.

Done means every currently exposed action has a descriptor; contract tests
compare handlers, preload and portal permissions; adding a similarly named host
administration method cannot expose it remotely. Existing desktop/portal and
recovery journeys pass without broadening permissions. No public SDK yet.

### H1 — Durable corrections and follow-up input

Add two plain-language choices while work runs: **Adjust this task** and
**Do this next**. Retain Stop as a separate action. Start with text input; voice
transcripts can use the same path after text behavior is qualified.

Persist an input ID, conversation/run identity, author/session, mode, sequence,
payload hash and admission/consumption state. Accept corrections only at a
defined runtime boundary after active tool effects and their receipts settle.
The first version waits for the current requested tool batch to settle rather
than selectively cancelling calls. No synthetic success for an unexecuted tool.

Queues survive reconnect and restart. Proven unconsumed input remains pending;
uncertain consumption requires review and cannot be injected again. Concurrent
desktop/portal submissions retain order and provenance. A correction changing
accepted scope or completion criteria pauses for the existing spec/task amendment
path. It does not alter approved executable recipes or silently extend budgets.

Primary seams: prompt router, runtime execution service/bridge, current dispatch,
shared composer and portal events. Use an additive durable input store, not
arbitrary writes to runtime-owned chat fields.

Done means a correction submitted during a long read or command reaches the next
model decision once, the original effect is not repeated, queued independent
work starts only after settlement, and cancellation/restart/duplicate submissions
have explicit tested outcomes. Review a real desktop and portal demonstration.

### H2 — Portable skills and efficient tool discovery

Extend the existing versioned capability registry instead of adding a competing
plugin database. Support the [Agent Skills format](https://agentskills.io/specification):
metadata, `SKILL.md` and bounded reference/assets reads. Start with reviewed local
directories and pinned repository imports. Existing instruction-only manifests
remain readable. Scripts are optional package content, never an automatic grant
to execute; use existing approved command recipes if execution is needed.

Add an approved-tool catalog with search, schema lookup and normal dispatch.
Small core tools remain directly visible. Deferred tools must pass exactly the
same current activation, scope, argument, review and execution checks as direct
calls. Search results cannot expose disabled or unauthorized capabilities.
Tool identity includes version/hash so a changed manifest cannot use old approval.

Expose **Workflows** and a clear way to explicitly select one. Load full guidance
or schemas on demand, with stable prompt components to protect prefix caching.
Keep a direct-schema fallback; whether discovery is effective is model-dependent.
No general executable plugin SDK or JavaScript code-mode runtime in this step.

Done means import/export/rollback and missing-dependency errors work; traversal,
link, stale-hash and unauthorized script cases are rejected; 50/200-tool fixtures
show materially smaller model-visible schema input. Compare real local-model
task completion with discovery on/off and record prompt tokens/TTFT when reported.
Leave the feature opt-in if coverage or completion regresses.

### H3 — Scoped recall and learning from completed work

Implement two related services with separate authority:

1. **Earlier conversations:** an explicit selection of chats/projects to index.
   Reuse FTS5, the configured embedding provider and project-memory admission.
   Return message IDs, exact excerpts, speaker, time and source revision. Keep
   assistant assertions distinct from verified evidence. Provide deletion and
   rebuild controls. Default to selected scope, not all historical conversations.
2. **Suggested workflows:** after a completed, evidenced task, propose reusable
   steps, requirements, relevant environment/model conditions, source run IDs,
   verification and known failures. Draft creation can be automatic when opted
   in; activation requires review. Do not infer general correctness from one
   lucky run. Track rejected, superseded and rolled-back versions.

Use the existing memory/project provider and skill registry. Add background
review only when inference resources are free; use the resident model and keyword
fallback where appropriate. No mandatory embedding download or second LLM.
Never write master instructions, `AGENTS.md`, execution policies or approved
check recipes as a side effect of learning.

Done means selected historical decisions can be found in a fresh conversation;
unselected chats never leak through keyword, vector, caches or citations; deleted
and changed sources invalidate retrieval. A verified workflow produces a draft,
reviewed version and rollback; failed/partial runs remain labelled. Repeating a
held-out task must be evaluated against the existing coding benchmark and a
small research workflow set. Claim improvement only where measurements support it.

### H4 — General user automations

**Implemented in source.** [User guide and boundaries](../AUTOMATIONS.md),
[qualification](../qualification-automations-2026-12-03/REPORT.md). The criteria
below remain the design contract. No installer promotion is implied.

Add reviewed one-shot reminders and recurring read/report/check tasks. Natural
language creates a preview with timezone, next occurrences, model route,
capabilities, workspace, output destination and resource/time limits. User
approval creates the job; asking about a schedule does not create one.

Keep fixed care and optimization schedules working. Share scheduler utilities
where useful, without pretending a health recipe is a general job. Use durable
job/fire/run/output records, a persisted claim before work and the existing
execution service. Coalesce missed intervals by an explicit job policy; test
DST, clock changes, sleep and restart. Background work cannot recursively grant
itself new schedules or execution rights.

Deliver locally to an **Automations** inbox in desktop/portal first. Separate
execution success from delivery success. Unknown external delivery cannot be
retried automatically without a proven idempotent operation. Start with at most
one admitted inference job, defer while interactive work needs its resources,
and show that the machine/app must be available. No promise of waking a sleeping
PC or running before sign-in through the existing user-session watchdog.

Done means a scheduled report runs once per admitted fire, survives restart
without replaying uncertain work, has inspectable history and can be paused,
cancelled and removed. Test missed runs, revoked policies and disk-write failure.

### H5 — One real messaging adapter

Define a channel envelope with authenticated sender, account/conversation route,
attachment references, event/message IDs, delivery acknowledgement and capability
limits. Reuse runtime assets/queue, session routing and existing confirmations.

Implement Telegram private bot messages using outbound long polling first.
Desktop setup stores its token through OS-protected storage, pairs an allowed
user, previews the bound conversation and supports revocation. Messages, a file,
an approval and a background completion must make a real round trip. A channel
cannot change the primary model or administer the host. Use a portal link for
workflows its client cannot represent; no silent approval fallback.

Done means duplicate inbound updates do not repeat work; unauthorized senders
cannot read history or dispatch tools; files remain bounded and attributable;
uncertain outbound sends are visible; disconnect/restart and token revocation
work. Run opt-in live acceptance with a test account before marking the provider
implemented. Slack/Discord/email are later adapters, not automatically supported.

### H6 — Resource-aware child agents

Add parent-linked child runs using the existing execution runtime. Initial roles
are read-only research and code review. Default to one child, depth one, and
serial use of the already selected model unless measured server concurrency and
resource admission permit overlap. Do not download or auto-load another model.

Each child receives a bounded task/context packet, explicit source/workspace
scope and a subset of the parent's permissions. It gets its own run IDs,
context budget, process ownership and artifact references. Parent and children
share aggregate wall-time/token/resource limits. Show progress and route blocker
questions to the owning user. Child results cannot mark the parent complete or
invent verification evidence. A disappeared child returns a recoverable outcome,
not an automatic retry of possible effects.

Done means cancellation, restart, late delivery, duplicate completion, approval
ownership and resource deferral pass. Compare serial/child modes on the same
tasks with measured success, latency, context and memory. Parallel code-writing
agents and multi-model orchestration require a subsequent worktree/conflict design.

### H7 — Conversation timeline and branching

Build on saved-state branches and existing origin metadata. Add branch-from-user-
message and a branch picker, with exact source/message provenance. Preserve
original history and completed tool/result pairs. If the selected point has
unresolved effects, require recovery review before continuation.

Done means users can explore an alternative response without losing the first
branch, read old citations, export/restore it, and never re-execute a historical
tool by navigating. Native KV reuse remains subject to existing compatibility
checks. This is not filesystem or external-action undo.

### H8 — Optional language-server diagnostics

Extend the project map/check workflow with an optional diagnostics provider.
Start with TS/JS and Python. Discover an installed approved server executable or
offer reviewed setup; pin its launch recipe and project scope. Retain existing
syntax analysis and verifier recipes as fallbacks.

Record pre-edit diagnostic baseline, edited source hashes and bounded fresh
diagnostic differences. Missing, timed-out or crashed servers mean unavailable
evidence, never a clean result. Diagnostics inform repairs; they do not replace
accepted task checks or independently establish completion.

Done means introduced type/import errors appear after an edit and disappear only
after a fresh verified correction; stale source and server failures are labelled.
Measure process/memory overhead and terminate only owned server processes.

### H9 — External client contract and ACP pilot

First expose a narrow headless stdio/JSONL interface over H0/H1: session open,
prompt, steer, queue, cancel, event subscription, results and approval requests.
Specify accepted versus completed versus settled, correlation IDs, framing,
backpressure, shutdown and protocol versions. Supply one small client example.
No remote administration or model-selection expansion through this interface.

Then investigate a pinned ACP implementation against the current ACP specification
and one editor. Map file diffs, terminal activity and approvals to existing host
services. A client without an approval surface receives an explicit refusal or
review-required result. It never implies approval.

Done means a separate client drives the same tested runtime with no GUI-specific
assumption; protocol/contract tests cover disconnect, Unicode framing, partial
records, backpressure, cancellation and uncertain effects. An editor pilot needs
its own live acceptance. Do not replace Electron IPC or authenticated portal RPC
all at once.

### H10 — Optional network/isolation pilot

Begin with a feasibility spike: pin NemoClaw/OpenShell versions, supported Linux/
WSL topology, integration API, disk/RAM overhead and credential/proxy behavior.
Choose between a direct OpenShell execution provider and a NemoClaw-managed
worker only after that spike. Keep the desktop/control plane outside it; do not
assume the Electron app can run unchanged inside an agent sandbox.

If feasible, pilot a read-only worker with a brokered allowlist for selected
destinations and host-held credentials. Policies need destination/process binding,
expiry, redirect/DNS controls, observable denials and a tested revocation path.
No raw credential values in prompts/child environments. An application-level
allowlist is not containment if the process can bypass it through raw networking.
Unsupported topology must refuse that provider, not silently run unsandboxed.

Done means allowed and denied traffic, direct-bypass attempts, secret substitution,
policy changes, resource admission and restart/revocation are demonstrated on an
actual supported host. Native Windows parity remains a separate question. No
container runtime becomes a default alpha dependency.

## Packaging, measurement and release gates

Each milestone adds its own versioned records and corruption/restart tests.
Derived recall/tool indexes are rebuildable; execution and approval records are
authoritative. Extend the existing configured-deployment inventory and portable
project/skill assets for new components. Carry declarative job definitions only
as disabled destination-review drafts; do not transfer live leases, approval
tokens, channel sessions, unknown outbound attempts or source-machine credentials.

Feature flags default off until their own acceptance passes. Existing users keep
direct tool dispatch, current memory scopes, browser portal, model controls and
recovery. Ship rollback guidance for any new storage format.

For each step, run focused meaningful checks, appropriate full regression and
actual desktop/portal journeys. Reuse existing coding M6 quality measurements; add held-out
research, scheduling and routing cases. Measure prompt tokens, TTFT, tool/schema
bytes, completion, duplicate effects, resource peaks and recovery outcomes where
observable. Unknown metrics remain unknown; no feature-count or token-saving
claim substitutes for successful tasks.

Do not include native companion apps, arbitrary in-process plugins, unrestricted
remote shells, mandatory cloud memory/user profiling, automatic cloud fallback
or a wholesale harness/installer replacement in this plan's first releases.
