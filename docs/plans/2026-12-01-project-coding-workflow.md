# Project coding workflow: specification and milestones

Status: **contract accepted; M1–M6 completed in source for review**. On
2026-12-01 the user added this feature to the current alpha scope and then said
“Continue” after specification review. The defaults below guide implementation.
M1–M5 have been implemented/source-tested. M6 now records the real-model comparison,
negative outcomes, source qualification and a task-boundary guard correction.
Its completion is not a claim of improved model quality or a shipped alpha.

## Purpose and user experience

Turn an idea or submitted specification into an agreed definition of done, a
durable milestone/task plan, and verified code changes. Users should be able to
stop at a meaningful boundary and resume later without rebuilding the project's
history or repeating completed work.

Use the existing Coding experience and conversation. Present **Plan → Build →
Review**, with a project panel showing the spec, milestones, related code, memory,
checks and blockers. A small change can have one requirement, milestone and task;
it still gets an explicit completion criterion.

### 1. Submit and brainstorm

Accept a typed idea, pasted spec, or the existing supported attachments. Preserve
the original input and distinguish it from the evolving specification. Show any
incomplete document-extraction coverage. Planning can inspect an approved project
and use already-authorized research tools; it does not modify application code,
install dependencies or run project commands.

The model proposes a spec and asks only the most useful missing questions, one to
three at a time. It explains what decision each answer changes, offers a suggested
answer where useful, and keeps confirmed answers instead of asking them again.
Suggested assumptions remain visible until accepted. Spec completeness is not a
claim that a language model has proved every possible ambiguity absent.

### 2. Agree what done means

Record the objective, intended users/workflow, scope, exclusions, constraints,
target environment, assumptions and open decisions. Every required behavior gets
a stable requirement ID and an observable acceptance criterion. Each criterion
names automated evidence or a specific manual demonstration and its reviewer.

Ask about failure, cancellation, persistence, compatibility and resource behavior
when those affect the feature. Do not force irrelevant questions onto small tasks.

Example: replace “resume should work” with “after the app closes between tasks,
reopening the project retains completed task IDs, resumes the next eligible task,
rechecks the current source, and does not repeat an uncertain command.”

The spec becomes **ready for review** only when every required behavior has a
criterion and verification method, and each blocking question has an answer or an
explicitly accepted assumption. It becomes **accepted** through a user action.
No coding run starts against an unaccepted spec revision. Deliberate unknowns can
be assigned an accepted research task with a concrete report/decision deliverable;
they cannot silently become verified implementation requirements.

Changing an accepted spec creates a new revision, previews affected tasks/checks,
and requires acceptance of that revision before its new coding work starts.

### 3. Build milestones and tasks

The model proposes milestones with clear outcomes and review boundaries. Each
milestone contains small tasks with stable IDs, dependencies, relevant requirement
IDs, expected artifacts, allowed scope and verification evidence. A task must be
small enough to finish or checkpoint within the configured execution budget.

The user can run one task, run to a selected milestone, or explicitly authorize
continuing through accepted milestones. **Accepted implementation default: pause for review after
each milestone.** This is a product default, not permission to pause a
user's active run without their selected stopping policy.

**Pause after this task** waits for the current task's safe boundary, saves its
results and starts no further task. **Stop now** uses existing cancellation and
uncertain-action recovery. Never pretend an unconfirmed command stopped cleanly.

### 4. Inspect changes and continue

Show requirements satisfied, tasks completed, checks run, remaining work and the
next stopping point. Distinguish planned, running, paused, blocked, interrupted,
awaiting review and verified states. Task counts and passed checks provide useful
progress; a model's narrative or guessed percentage does not establish completion.

On resume, check the accepted spec revision, project/worktree identity, current
files, approved execution configuration and pending actions. Keep valid completed
work. Mark affected evidence stale after source changes and reconcile uncertain
side effects before continuing. Reopening a project must not automatically execute
commands or replay tools.

## Compact map, reference guide and edit-triggered searches

Maintain a compact project map: folders, relevant modules/functions/types,
entry points, dependencies, tests, configuration and documentation. Give the model
a bounded map and retrieve current excerpts as needed. Show supported indexing
coverage rather than claiming complete analysis of dynamic code.

**Accepted alpha coverage target:** ordinary approved text/code projects retain exact
search and file navigation. JavaScript/TypeScript and Python receive the first
language-aware indexing adapters. Other languages visibly use lexical/semantic
candidates until an appropriate adapter is available.

After an agent edit, and after external edits detected or reconciled by the host:

1. Mark the previous file revision and derived excerpts stale immediately.
2. Batch/debounce changes; update changed-file indexes and dependent map entries.
3. Search for callers, imports, implementations, repeated patterns, related tests,
   configuration, schemas and documentation that might also need attention.
4. Present evidence-backed related locations, separating known references from
   possible matches. Record the model's follow-up decision with the task.
5. Stay within the agreed change scope. Suggest a task/spec amendment when related
   changes exceed it, rather than silently expanding the patch.

For example, changing a settings field should prompt inspection of its adapter,
schema, controls, saved configuration and tests. It does not justify replacing
every similar string in the project.

Host write events cover the normal edit path. File watching is a hint, not the
only source of truth: reconcile hashes/diffs on opening, retrieval and resume.
Renamed/deleted files must not remain searchable as current evidence. Do not
re-embed the entire repository for every edit or keystroke.

## Reuse the local embedding system for project memory

**Yes: reuse the existing embedding provider, verified local model/runtime,
keyword/vector retrieval principles and resource controls.** The accepted Qwen
baseline remains available; existing notebook defaults are not silently retuned.

Two kinds of data have different responsibilities:

| Data | Role |
| --- | --- |
| Durable project records | Authoritative spec revisions, accepted decisions, milestones, tasks, stopping policy, blockers and test receipts |
| Searchable project memory | Retrieved decisions, architecture notes, lessons and current code/document excerpts, with provenance |

The vector index helps locate evidence. It cannot decide which spec is accepted,
mark a task done, restore execution authority or replace the current source files.

The existing general notebook service has 8 MiB per-space / 32 MiB total text
budgets, 200 sources per space and a 5,000-chunk ceiling. It is not a ready-made
whole-repository index. Add a bounded project index/storage adapter using the same
embedding engine; do not solve capacity by removing the notebook limits globally.

Bind every project collection to its project ID and worktree. Code excerpts carry
relative path, file hash, source range, index recipe and embedding-profile identity.
Decisions carry spec/task IDs, accepted/proposed status and source revision. Avoid
mixing working copies, branches or unrelated projects. Current source is read again
before editing; retrieved old text never authorizes a stale write.

Project setup explains and approves the indexing scope once. That covers incremental
updates within the approved scope, without a new prompt per edit. Honor existing
memory permissions and exclusions for credentials, generated/dependency folders,
linked paths and other protected data. Do not import unrelated notebooks by default.

Keep the index rebuildable, resource-bounded and cancellable. Pause/defer background
embedding work when it conflicts with active inference. Show queued/indexing/stale
coverage and allow fresh keyword search while vectors are unavailable. Do not
unload the main model merely to refresh a disposable background index. Any new
code-oriented query/chunking recipe gets a separate versioned profile/generation
and measured comparison; it does not rewrite existing notebook generations.

No hosted embedding API or new model download is required for this integration.
Retrieved evidence follows the already-selected inference-server route; a user
who chooses a remote chat server still sends that request's selected context there.

## Checks, progress and useful blocker questions

Extend existing command discovery, verification pins, diagnostic recovery,
execution receipts and worktree review:

- Record an approved baseline before edits, including existing failures.
- Associate focused checks with tasks, regression checks with milestones and
  smoke checks with the runnable workflow. Preserve which platform was tested.
- A smoke check is an actual bounded launch/use check of the relevant application
  or component, not simply another name for a unit test.
- Store command/recipe identity, exit/status, relevant output/artifacts, source
  fingerprint, spec revision and requirement/task IDs for every result.
- Distinguish passed, failed, not run, blocked and stale. Report pre-existing
  failures separately; they never become a false claim that the full suite passed.
- Keep the existing controls against weakened or changed approved verifiers.
  A legitimate verifier change goes through its existing review path.
- Manual acceptance names the reviewer, exact criterion, source revision and
  observed result. The model cannot invent manual approval.
- Final completion requires all required criteria and milestone gates to have
  current accepted evidence. Waivers, if explicitly accepted, remain visible.

A blocker question identifies the task, failed requirement, relevant evidence,
attempted recovery, decision needed, recommended option and effect of the answer.
Separate a user decision or missing authority from a repairable code failure,
missing dependency, resource wait or exhausted task budget. Do not ask the user to
solve routine errors that the already-authorized diagnostics can investigate.

## Architecture and reuse

Add a project/spec service and a small milestone coordinator above the existing
`TaskService` and `TaskExecutor`. Keep project-level history outside a single
conversation's active task slot. Chats refer to project, spec revision and active
task IDs; the durable project record survives changing conversations.

Use existing repository/worktree ownership, file read revisions/checkpoints,
approved command recipes, test integrity, task attention, restore reconciliation,
memory provider and resource controls. Extend the task/repository UI rather than
building a separate coding application.

Keep authoritative records in durable project storage with stable IDs and revision
checks. Store derived indexes separately, so clearing a cache cannot erase the
spec, decisions or completion evidence. Existing conversations/tasks must still
open and run; imported memories/spec documents never grant execution authority.

## Definition of done for this alpha addition

| ID | Observable acceptance condition |
| --- | --- |
| P01 | Typed/file-backed specs retain originals and support brainstorming, confirmed answers, visible assumptions and versioned drafts. |
| P02 | Missing criteria, unresolved blocking questions or an unaccepted spec revision prevent coding; readiness questions focus on the actual gaps. |
| P03 | Every required criterion links to a stable requirement ID, verification method and milestone/task; all are visible in the project panel. |
| P04 | Users can accept a plan and run one task, to a milestone or through authorized milestones; the selected stopping policy is enforced by the host. |
| P05 | Pause, stop and app restart preserve the next task, completed work, evidence and pending actions; uncertain commands are not replayed. |
| P06 | Source/spec changes mark affected completion evidence stale; the resume view explains required rechecks. |
| P07 | The compact map supports approved project files and exposes indexing coverage; enhanced JS/TS and Python references pass fixed cross-file fixtures. |
| P08 | Agent/external edits trigger bounded related-location searches, index refresh and visible suggestions; deletion/rename fixtures retrieve no obsolete current evidence. |
| P09 | Project-scoped keyword/vector retrieval uses the existing local embedding engine, returns revision/path provenance and cannot mix projects/worktrees or alter task authority. |
| P10 | Repeated edits update only dirty sources/dependent entries; interrupted indexing resumes, resource conflicts defer work, and existing notebooks retain their settings and limits. |
| P11 | Baseline, focused, regression and actual smoke results are linked to the spec and source; failed/not-run/stale checks cannot appear as verified completion. |
| P12 | Blockers produce evidence-backed decision questions; user answers revise the right spec/task without losing earlier confirmed decisions. |
| P13 | The benchmark records real model task outcomes with repeatable fixtures, configurations, budgets and independently checked patches. |
| P14 | Existing coding, memory, recovery and alpha packaging checks still pass; source-app planning/build/pause/restart/review journeys pass before a new package is built. |

## Coding benchmark

Prepare at least 20 small, project-owned tasks spanning JS/TS and Python: defect
repair, feature addition, multi-file changes, duplicated call-site updates, test
repair, persistence/restart and a runnable UI/component smoke case. Include tasks
with deliberately incomplete specs to exercise the question/acceptance gate.

Pin initial repositories, accepted fixture specs, trusted external verification
checks, model/server versions, quantization, context/tool settings and run budgets.
Keep a held-out task group. Run the baseline harness and new workflow against the
same fixtures/configurations; regression checks of the harness and real-model
task quality are separate results.

Measure solved-task rate, first-pass verification, unrelated changes, repeated
attempts, elapsed time, tokens, memory pressure, and stop/resume correctness.
Record failures and incomplete runs, not only successful examples. A real-model
comparison initially uses a small dense model and a materially different second
model where existing available hardware admits it. Run serially in disposable
profiles; do not overcommit GPU memory or disturb an active user project.

Model-quality improvement is measured, not promised. Any degradation or incomplete
hardware/model coverage stays visible for the alpha review.

## Milestones and specific tasks

Each milestone is a review/stopping point. Implementation begins after this spec
is accepted; a milestone is complete only with its recorded evidence.

| Milestone | Tasks | Exit evidence |
| --- | --- | --- |
| M0 — Agree the contract | S01 review this spec; S02 accept language/stopping-policy defaults and completion criteria; S03 prepare benchmark fixture definitions | Accepted spec revision and requirement-to-check map |
| M1 — Plan before coding | T01 durable project/spec records; T02 input/brainstorming/question flow; T03 readiness and acceptance gates; T04 Plan UI | P01–P03, P12 fixtures and an actual source-app planning journey |
| M2 — Durable milestones | T05 dependency/task coordinator; T06 selected stopping boundary; T07 pause/restart/resume reconciliation; T08 milestone progress UI | P04–P06, no-repeat and external-change recovery fixtures |
| M3 — Map and impact searches | T09 bounded map/read tools; T10 JS/TS and Python adapters; T11 edit/external-change invalidation and related searches; T12 reference/impact view | P07–P08, cross-file references and rename/delete fixtures |
| M4 — Project embedding memory | T13 approved project-memory binding; T14 bounded derived storage/provider reuse; T15 incremental queue and freshness/resource handling; T16 provenance UI | P09–P10, cross-project exclusion and real local retrieval check |
| M5 — Evidence in the spec | T17 baseline/focused/regression/smoke orchestration; T18 requirement-linked receipts and currentness; T19 blocker questions/answers; T20 review UI | P11–P12, failing/stale/not-run gates and a real smoke journey |
| M6 — Measure and qualify source | T21 baseline/updated benchmark runs; T22 report outcomes and limitations; T23 source regression and full workflow acceptance; T24 update alpha support/docs and source checkpoint | P13–P14, reviewable benchmark and source acceptance reports |

After these milestones, return to the original alpha steps: build the standalone
candidate, qualify its packaged workflows, perform independent-PC smoke testing,
finalize tester materials and distribute privately. Those release gates are not
silently satisfied by the new feature's source tests. Preserve the existing source
tag as history; qualify the expanded source afresh before making the tester build.

## Current implementation state and review choices

The task/worktree/checkpoint/verification and local embedding foundations already
exist. M1 now adds the durable project/spec gate, brainstorming and Plan UI.
See [M1 acceptance and scope limits](../qualification-0.54.0/PROJECT_PLANNING_M1.md).
T01–T04 are complete for review. P01–P02 are covered, P03 is covered through a
single underlying task. The natural-language revision makes conversational input
primary and supports an existing pasted/uploaded spec without required form editing.
M2 completes T05–T08: reviewed dependency graphs, stopping policies, durable
progress, source-change review and safe resume. See [M2 evidence](../qualification-0.54.0/PROJECT_MILESTONES_M2.md)
for P03–P06 coverage and limits. P12's execution evidence/blocker integration
is now completed by M5; planning questions/decisions were already covered.

M3 completes T09–T12 for review: bounded approved-source maps/read tools,
JS/TS and Python syntax analysis, edit/external-change freshness and related
searches, and a reference/impact panel with durable follow-up decisions. See
[M3 evidence](../qualification-0.54.0/PROJECT_CODE_M3.md) for P07–P08 coverage,
explicit candidate semantics and resource limits. M3 was reviewed before the
subsequent availability/remote-client increments.

Defaults accepted by continuing: pause at each milestone, use JS/TS and Python
as the first enhanced indexing adapters, keep other languages usable with
explicit fallback coverage, reuse the accepted embedding engine in a separate
bounded project cache, and preserve existing notebook behavior. M4 now completes
T13–T16: reviewed project/worktree binding, existing-provider reuse, a separate
encrypted incremental cache, resource/freshness handling and a provenance panel.
See [M4 evidence](../qualification-0.54.0/PROJECT_MEMORY_M4.md) for P09–P10,
cross-project exclusion and actual CPU Qwen retrieval/restart. M5 now completes
T17–T20: approved pre-edit baselines, requirement-linked focused/regression/actual
smoke evidence, stale/completion gates, owner manual observations and visible
waivers, evidence-backed blockers and durable answers, and the shared review UI.
See [M5 acceptance](../qualification-0.54.0/PROJECT_CHECKS_M5.md) for P11–P12,
native execution, interrupted-action recovery and source/restart evidence.
M6 completes T21–T24: 20 project-owned tasks, two model families, 80 comparative
runs and eight separate post-fix runs, published correctness/time/token/resource
outcomes, native/source/restart acceptance and updated alpha documentation. See
[M6 acceptance and limits](../qualification-0.54.0/PROJECT_CODING_M6.md).
The initial comparison found no solved-rate gain and substantial added time;
model/tool/planning failures and independently rejected public completions remain
visible. A new graph item's inherited-stagnation defect was fixed while retaining
cumulative budgets. M0's fixture-definition work is now supplied by the benchmark;
its earlier review acceptance did not imply those definitions existed then.
Stop after M6 for review. Fresh packaging and independent-PC qualification follow.
Installed production and the alpha package remain unchanged.
