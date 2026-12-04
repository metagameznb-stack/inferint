# Reinforce coding, memory, workflows and automation

Status: selected scope and implementation plan, 2026-12-04. Not implemented.
Source baseline: `f0ba2c848e260358d7871b069dd5cb880e2e2f99`.

The owner selected items **3, 4, 5 and 6** from the latest Hermes/OpenClaw
comparison because they strengthen existing features. Work stays within the
existing single-assistant runtime and selected primary model. Multi-agent work
is deferred. Messaging channels, additional assistant profiles, editor protocols
and native companion apps are outside this increment.

This selection supersedes the next-tranche priority in the
[earlier expansion plan](2026-12-03-harness-capability-expansion.md). It does not
rename persisted project-coding M1–M6 or the earlier H0–H10 milestones. The first
target extends proposed H8; the others extend implemented H3/H4 and existing
capability controls. Finish and review each stage before starting the next.

## Shared implementation approach

Reuse the action contracts, capability registry, protected runtime, receipts,
project checks, selected memory, resource admission and authenticated portal.
Use additive, versioned records in the existing stores. Add another coordinator
or database only if a concrete limitation makes reuse impractical and document
that decision first.

New inputs and model-generated definitions remain proposals until admitted by
the existing host controls. A memory entry, workflow step or event cannot grant
permissions. Keep model selection desktop-only. Expose supported controls and
results through the existing desktop/portal surfaces, using plain labels and
the current tooltip system.

Preserve the performance improvements: keep stable instructions separate from
changing reference data, retrieve bounded context, batch derived work, and
defer background work when interactive chat needs resources. No additional
resident language model is required.

## Stage 1 — Coding diagnostics (comparison item 3)

**Outcome:** after an edit, the assistant sees newly introduced type, name and
import errors before proposing completion.

Extend the existing project map/check path with an optional diagnostics
provider, initially JavaScript/TypeScript and Python. The current source mapper
uses syntax analysis; it is not already a semantic language service. Discover
installed servers or offer reviewed setup, pin their launch recipes, and limit
them to the approved project. Reuse existing process supervision. Account for
language servers that can execute project configurations, plugins or toolchains;
opening a repository alone must not authorize those executions.

Capture a pre-edit baseline and compare fresh diagnostics against the edited
source revision. Queue slower results without blocking ordinary editing; at
completion, settle the relevant checks within a bounded wait. Report pending,
unavailable, incomplete or stale coverage explicitly. Existing verification
commands still determine whether acceptance criteria passed.

Primary seams: `src/projects/code/`, `src/projects/checks/`,
`src/tasks/executor.cjs`, the runtime host broker and project panels.

Done means:

- A real approved language service detects a syntax-valid type error and a
  missing import; pre-existing errors are distinguished from new ones.
- A correction clears the error only after fresh analysis of the corrected
  file. Overlapping edits cannot deliver an older clean result as current.
- Missing/crashed servers and incomplete dependency access remain unavailable
  evidence. Scope changes, cancellation and shutdown stop owned work.
- Desktop and portal show the same findings. Measure cold/warm diagnostic
  delay, edit overhead and worker memory before enabling automatic checks.

Review point: demonstrate an edit, its new diagnostic, the repair and unchanged
verification requirements on a real JS/TS project and a Python project.

## Stage 2 — Personal memory (comparison item 4)

**Outcome:** useful preferences and corrections can carry into later chats,
with a clear way to inspect, correct and forget them.

Extend existing Memory Spaces and selected-history recall. Add a bounded
personal-memory view with entry revisions, source message IDs, scope and
supersession/conflict records. Keep project facts scoped to their project;
personal memory belongs to the existing owner, not a new assistant identity.
Use the current embedding provider when enabled, retaining keyword operation
and resource deferral when embeddings are unavailable.

Start with model-proposed entries and explicit user requests to remember
something. Add an opt-in automatic mode for clearly stated user preferences
and corrections. Inferred facts remain proposals for review. Unselected chats,
retrieved documents and tool output cannot silently become user preferences.
Keep these records separate from the editable master prompt and executable
permissions. Do not store credential values in ordinary memory.

Use a bounded snapshot at run admission; subsequent changes reach an appropriate
safe boundary as current reference data rather than rewriting an early system
prefix every tool round. Preserve provenance when compressing context.

Primary seams: `src/memory/`, `src/skills/`, existing runtime memory operations,
selected-history recall and memory panels.

Done means:

- An explicitly remembered preference is available in a later eligible chat,
  with its actual source; an unselected/private chat contributes nothing.
- Automatic mode is optional and visible. Inferences, contradictory entries
  and proposed corrections have understandable review outcomes.
- Edit/forget immediately invalidate active retrieval and derived vectors.
  Restart and restore respect current revisions and deletion records; docs
  explain that previously exported copies are separate retained copies.
- Entries survive the existing backup/deployment path under its privacy choices.
  Memory cannot alter commands, approvals, accepted scope or completion evidence.

Review point: remember, reuse, correct, forget and restart, including a deliberate
conflict and an excluded conversation.

## Stage 3 — Executable workflow pipelines (comparison item 5)

**Outcome:** an approved repeatable procedure runs known steps without asking
the model to decide the same sequence again each time.

Keep instruction-only skills working. Add an optional versioned declarative
workflow definition to the current registry, initially a bounded linear sequence
of approved operations, typed input/output references, explicit approval/input
gates and optional bounded model steps. Repository/article imports and AI-built
definitions use the existing inspect/scan/review path. Imported scripts never
gain automatic execution rights.

Run steps through existing tool/command controls and receipt custody. Extend the
existing automation/runtime records with workflow run and step state; do not
build a second scheduler. Pin definition/tool versions and reviewed bindings.
Keep source data separate from step definitions; avoid arbitrary JavaScript,
shell expressions, unrestricted loops or model-invented command arguments.

Persist completed, waiting, failed, cancelled and uncertain steps. Proven
completed steps can be reused on resume. An uncertain external action requires
reconciliation, unless the provider supplies a verified idempotency mechanism.
Do not claim exactly-once external effects from a local journal alone.

Primary seams: `src/skills/`, `src/capabilities/`, `src/automations/`, protected
execution/queue records, approval handling and workflow panels.

Done means:

- One reviewed pipeline reads approved inputs, produces a result, pauses for
  approval and resumes without repeating completed steps.
- Crash/cancel tests cover before dispatch, after an external effect but before
  its receipt, and after durable completion. Uncertain effects stay visible.
- A changed definition, tool version, permission or input binding invalidates
  stale approval. A disconnected portal cannot imply approval.
- Compare a fixed multi-step task with ordinary agent execution: report actual
  model calls, tokens, elapsed time and equivalent verified results.

Review point: run the same procedure manually and through the reviewed pipeline,
then demonstrate approval, restart and uncertain-action recovery.

## Stage 4 — Event-triggered automation (comparison item 6)

**Outcome:** a selected event can launch an already reviewed workflow using
the same controls as a manual or scheduled run.

Extend the existing automation admission path. Start with selected harness
events, such as a verified project task or a settled conversation, then a
specifically approved folder-change trigger. Treat file watches as hints and
confirm current source identity/content before admitting work. Durable event
IDs, source revisions and workflow versions provide deduplication and recovery.

Add debouncing, rate/queue limits, source filters and suppression of a workflow's
own triggering effects. Interactive work has resource priority. Show each run's
trigger, result and reason for deferral or pause in the current automation inbox.
Existing time-based reminders, reports and checks remain usable.

An optional authenticated HTTP trigger is a later slice of this stage, after
internal triggers pass. Reuse the supported remote transport and permission
checks; bind each trigger to one reviewed workflow with bounded data inputs.
Request bodies cannot supply executable steps, new scopes or approvals. Remote
triggers need their own authentication, replay/admission limits and acceptance
tests; merely exposing a URL does not complete this stage.

Done means:

- Duplicate events, a burst of changes and restart do not produce duplicate
  effects. Pending/uncertain delivery is reconciled using existing receipts.
- A workflow cannot repeatedly trigger itself. Overload is bounded and visible;
  an owner can pause, inspect or cancel pending work.
- Unapproved sources, stale bindings and revoked access cannot start work.
  Events cannot expand tools, privileges or model/resource budgets.
- An accepted trigger produces a verified pipeline result in the same shared
  inbox as manual/scheduled work; measure idle overhead and dispatch delay.

Review point: demonstrate one internal event and one approved folder change,
including duplicates, self-trigger suppression and restart. Qualify HTTP ingress
separately before calling it supported.

## Evidence and release gates

Use focused tests for each new contract, then the full regression suite and the
actual desktop/portal/restart journeys. Repeat native hands-free voice when
shared notifications, admission or runtime behavior changes. Retain raw failures
and source/version fingerprints; fixture success is not a model-quality claim.

The prior baseline has 1,505 passing tests and a real Qwen4 coding replay:
[performance qualification](../PERFORMANCE_PASS_2026-12-04.md). Measure resource
and latency changes against that baseline rather than assuming improvements.
Keep source implementation, real-provider qualification and installed release
status distinct. Installation promotion is a separate verified release action.

## Upstream design references

- [Hermes semantic diagnostics](https://hermes-agent.nousresearch.com/docs/user-guide/features/lsp).
- [Hermes persistent memory](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/user-guide/features/memory.md).
- [OpenClaw's optional Lobster pipeline runtime](https://github.com/openclaw/openclaw/blob/main/docs/tools/lobster.md).
- [OpenClaw lifecycle hooks and trigger surfaces](https://github.com/openclaw/openclaw/blob/main/docs/automation/hooks.md).

These are design references, not dependencies or proof that equivalent behavior
has already been implemented or qualified in Inferint.
