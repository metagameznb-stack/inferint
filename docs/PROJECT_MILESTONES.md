# Milestones, stopping and resuming a coding project

This is **unshipped 0.54.0 source, M2**. Installed production remains 0.50.0.
Start with [a conversational specification](PROJECT_PLANNING.md).

## Review the work before starting

After accepting the spec, choose **Break into milestones**. You can describe your
preferred breakdown in ordinary language. The selected model proposes outcomes,
small tasks, requirement links and concrete steps. Review the result, then choose
**Accept milestone plan**. A proposal is not permission to execute it.

Milestones use M001, M002 and so on; tasks use T001, T002 across the complete
plan. Each task names existing requirement IDs and can depend only on earlier
tasks. The host rejects cycles, unknown requirements, missing requirement
coverage, duplicate IDs and oversized graphs. Alpha limits are eight milestones,
24 tasks in total and eight concrete steps per task.

Choose **Create task and review coding setup**. Select a workspace and approve
the command recipes and verification bindings through the existing coding setup.
The graph shares this underlying coding task and its approved workspace; moving
between graph tasks does not copy permissions to a different folder or identity.
Model-suggested commands are not automatically approved or installed.

## Select how far to go

| Control | What it does |
| --- | --- |
| Run one task | Continue the next eligible unfinished task, then pause |
| Run to selected milestone | Finish eligible work up to that milestone, then pause |
| Run through the accepted plan | Continue through the graph until done, blocked, stopped or awaiting manual verification |
| Pause after current task | Finish the active task and record its result, then start no further task |
| Stop now | Cancel the active runtime; uncertain tool/command outcomes must be reconciled |

The default milestone choice is the next unfinished milestone. Selecting a run
control after a pause continues unfinished work; it does not start again at T001.
Dependency completion and stopping boundaries are enforced by the host. The model
does not select the next graph task. Progress refreshes while the dialog is open;
you can close and reopen the project panel during execution to pause or stop it.
The main conversation Stop control also stops the project batch.

Existing model-round, tool-action and recovery budgets remain cumulative on the
underlying task. Each runtime run retains its approved duration limit. The graph
does not reset exhausted budgets or broaden command permissions between tasks.

## Understand results and manual review

Each graph task is verified only against its linked acceptance criteria. The
runtime runs their existing approved checks and records source hashes and
evidence. Later requirements are not marked complete by an earlier task's check.

If any active-task criterion has no configured command binding, execution stops
at **awaiting review**. Record the relevant manual checks and their evidence in
the project panel, then choose **Record reviewed task result**. Continuing cannot
silently replay implementation that is waiting for this review.

“Tasks implemented” counts completed graph tasks. **Checks current** means their
recorded source matches that task's verification; **checks stale** means later
work changed it. Later planned changes conservatively mark earlier receipts
stale. Finishing all graph tasks leads to final review, not an automatic claim
that the entire project is currently verified.

Before **Mark task complete** can finish a planned project, every graph task must
be done and every acceptance criterion must have evidence for the current source.
Use the existing verification controls to record reviewed current checks where
necessary. This is not yet M5's automatic baseline/regression/smoke orchestration.

## Recover after a stop or restart

The project record retains the accepted plan, stable IDs, completed work,
receipts, active item, stopping policy and source checkpoint. Opening the app
never starts graph tasks automatically. A run that was active at process restart
is marked interrupted. Existing runtime recovery remains authoritative about
in-flight tools and commands; reconcile it before continuing the plan.

After a normal pause, use a run control to continue. After an interrupted task,
first use the existing task recovery controls to review its saved state and any
uncertain effects. The coordinator checks the spec, plan, task binding, local
workspace approval, source fingerprint, repository/worktree identity and selected
model/endpoint before resuming.

If source or execution identity changed outside the previous checkpoint, the
panel requests review. Inspect the change and record what you reviewed, then
choose **Acknowledge changes and keep earlier checks stale**. This accepts the
new baseline for continuing; it does not restore old passing evidence or rerun
completed actions. Verification invalidation remains conservative even with
[M3's related-location map](PROJECT_CODE_MAP.md); candidate references cannot prove
that an earlier test result still covers the changed source.

Editing the spec archives the old plan/progress with its spec revision and
invalidates the current plan. Accept the revised spec and a new plan before
continuing. The old history is retained. Specification, graph and workspace
changes are refused during an active project run.

## Scope and implementation

The existing protected runtime still owns model calls, tools, command recipes,
verifier integrity, checkpoints and uncertain-action journaling. The coordinator
selects a reviewed graph item and its criterion IDs, then waits for a matching
runtime receipt or explicit manual review before advancing.

`src/projects/plan.cjs` validates graphs. `src/projects/coordinator.cjs` stores
progress and enforces boundaries. `src/tasks/executor.cjs` limits each project
step's verification to its linked criteria. `src/main.cjs` connects source and
identity checks to the existing runtime. `src/renderer/project-plan.js` presents
the conversational planning and progress controls.

The subsequent [M3 increment](PROJECT_CODE_MAP.md) adds mapping and related-change
review. [M4 project memory](PROJECT_MEMORY.md) and
[M5 check orchestration](PROJECT_CHECKS.md) are now implemented in source.
New projects need an approved M5 check plan before building.
[M6](qualification-0.54.0/PROJECT_CODING_M6.md) records real-model measurements and
source qualification. Advancing to a different approved graph item now scopes
repetition detection to that item, preserving cumulative budgets and evidence;
the same interrupted item's review and history remain required.
Project records are local; backup/export/redeployment support for the new library
is still unqualified. No installer or production update is implied.

Repeat the actual source-app milestone/restart journey with
`node scripts/check-project-planning.cjs --milestones`. It uses a deterministic
local model fixture, actual runtime file writes and approved native checks in
new disposable folders under `.cache`. The model's coding quality is not measured
by this fixture. See [acceptance evidence](qualification-0.54.0/PROJECT_MILESTONES_M2.md).
