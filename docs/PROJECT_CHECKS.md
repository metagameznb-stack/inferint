# Project checks, evidence and blockers (M5)

Status: implemented in unshipped 0.54.0 source. Installed production is still
0.50.0. This completes T17–T20 / P11–P12 of the
[accepted coding plan](plans/2026-12-01-project-coding-workflow.md).
[Qualification and limits](qualification-0.54.0/PROJECT_CHECKS_M5.md) distinguish
real execution from scripted model fixtures. The subsequent
[M6 benchmark](qualification-0.54.0/PROJECT_CODING_M6.md) now records actual model
outcomes and their quality limits; selected public tests can still miss behavior.

## Set up checks before building

1. [Create and accept a specification](PROJECT_PLANNING.md). Each requirement
   describes observable behavior and an automated check or a named reviewer.
2. Accept the [milestone plan](PROJECT_MILESTONES.md), if using one. Create the
   coding task and approve its workspace, commands and existing verification
   bindings. Acceptance of a spec alone does not authorize commands.
3. Open the project panel, then **Checks, evidence and blockers (M5)**.
   Expand **Configure reviewed check plan**. Choose approved command recipes;
   this editor cannot introduce new executables or arguments.
4. Give every requirement a **Focused** check. Scope it to task IDs when needed.
   Automated requirements need automated focused evidence; manual requirements
   need their specification's named reviewer. Add a **Regression** gate for
   each milestone, or one covering all milestones.
5. Add a **Smoke** check describing an actual launch/use of the workflow.
   Choose the bounded HTTP method below or a named manual demonstration.
   An ordinary unit-test exit code cannot be relabelled as smoke evidence.
6. Review and approve the plan. The confirmation shows the actual recipes,
   workspace, requirements and pinned verifier files. Approval runs no command.

New projects require this plan before coding. Existing projects without an M5
policy retain their earlier verification workflow; approving an M5 plan opts
them into these gates. Existing non-project coding tasks retain their workflow.

## Record the starting point

Choose **Capture baseline before edits**, or let the first coding run capture it.
Automatic checks run with the existing approved execution policy and budgets.
Record any required manual baseline observations separately. A manual entry
names the reviewer, observed result and an explanatory note.

If checks already fail, expand the failed baseline and choose **Review baseline
failures**. Explain what was observed and why implementation may proceed.
Acknowledging the starting failure never passes or waives the final check.
Blocked or unknown checks still need resolution. All baseline observations must
refer to the same starting source and execution identity. If files change before
coding begins, explicitly capture a fresh baseline. After coding starts, that
plan's baseline is frozen; it cannot be rewritten to hide a regression. A newly
reviewed plan retains the old plan and receipts as history.

## Understand the results

| State | Meaning |
| --- | --- |
| Passed | Observed success for the current source, spec, plan, approved configuration and platform |
| Failed | An observed failure; the panel also identifies failures seen in the baseline |
| Not run | No qualifying current evidence |
| Blocked | The check could not establish its outcome |
| Stale | Evidence exists, but its source or required identity no longer matches |
| Waived | The owner explicitly accepted an exception for this source; this is not a tested pass |

The protected runtime runs the active task's focused checks after its existing
native verification. At a milestone boundary it also runs applicable regression
and smoke checks. Required manual observations pause completion for review.
Repairable failures use the existing bounded diagnostic/recovery loop.

**Run all current checks** refreshes automated final evidence. **Refresh evidence**
rechecks the source without running commands. Expand a result for its requirement
IDs, recipe hash, source fingerprint, spec revision, OS/architecture/release,
process status, exit code, output excerpts and artifact references. **Open full
process log** and **Open native receipt** open only artifacts bound to that
project's recorded process. In full browser chat they use session-bound downloads.

**Apply current evidence to task criteria** publishes current proof into the
existing task record. It cannot implement an unfinished task. Project completion
requires all applicable checks to be current and passed or explicitly waived.
Source, spec, plan, command, verifier, worktree, model/endpoint or platform changes
can require rechecks or a newly reviewed plan. A narrative saying “done” is not
evidence. Currentness is deliberately conservative across source edits.

## Use a real workflow smoke check

The HTTP method launches an already-approved **direct server executable**, checks
its actual listener's PID against the native process receipt, then reads a
specified path on literal `127.0.0.1`. Configure the port, expected successful
status and a non-empty expected response string. The port must be 1024–65535 and
unused before launch. The recipe must be bounded to at most 60 seconds.

The runner does not follow redirects, use a proxy or read an unrelated listener.
It caps the response at 64 KiB. After observing the response it waits for normal
exit or the native supervisor's bounded timeout and confirmed termination. A
timeout exit code such as 124 stays visible; it is not rewritten to zero. An
ordinary command timeout, cancellation or uncertain stop cannot pass as smoke.

This method supports direct processes, not wrappers whose child owns the port.
Use a named manual workflow demonstration for GUI apps, wrapped launchers,
unsupported process inspection, network-denied policies or AppContainer recipes.
This is a bounded workflow observation, not arbitrary browser interaction.

## Manual observations and exceptions

Expand **Named manual demonstration / explicit waiver**. Select baseline or
current evidence, enter the declared reviewer, observed result and a specific
note, then confirm. The declared reviewer must match the approved manual check.
The owner records the observation; Inferint does not authenticate that person's
identity independently. Models have no tool to invent this approval.

An inapplicable check can receive **Review explicit waiver**, with a reviewer and
reason. Baseline and final waivers are separate. Waivers bind the exact reviewed
source/configuration/platform and remain visibly waived, including task criteria.
Changes invalidate them. A waiver is never presented as a successful test.

## Stop, restart and uncertain actions

**Stop checks** cancels the running suite. Each effect is durably claimed before
launch through the existing execution journal. Restart marks unfinished runs
interrupted and never replays commands. If an outcome is uncertain, the panel
shows the pending operation and prevents further execution. Inspect its process,
output and effects, then choose the inspected outcome and explain the evidence.
Reconciliation records the decision without rerunning the action or claiming a
pass. Run new checks afterward when appropriate. If the outcome remains unknown,
leave it unresolved. A crash between journal and ledger saves can be reconciled
again with the same inspected decision.

## Answer a blocker

The panel shows the task and affected requirements, the question, actual diagnostic
evidence and recovery attempts, plus a recommended option and its effect. Model
recommendations are labelled proposals. Host suggestions explain requirements,
permissions, dependencies, resource waits and exhausted budgets.

Enter the missing decision and choose **Review and save answer**. The answer is
retained with the task/spec and earlier confirmed decisions. It does not start
execution or grant permissions, commands or extra budget. Resume explicitly once
the ordinary task gates permit it. If the answer changes the agreed scope, tick
the draft-amendment option: review and accept the new spec and plan before coding.
Uncertain effects must be reconciled before a blocker answer can resume work.

## Storage, limits and implementation

The authoritative ledger is `<data>/project-evidence/<project-id>.json`, separate
from rebuildable maps/vectors. Project records retain evidence references and
confirmed answers; project memory retrieves them as recorded evidence, not proof
of currentness. Keep the ledger and native receipts with the original data
profile. Backup/export/redeployment of the expanded project library is not yet
qualified; copying it does not revive old workspace or execution approvals.

Limits: 16 checks per plan, 64 retained runs, eight prior plans, 8 MiB per ledger,
and 1,000 characters each of stdout/stderr in result excerpts. Full native logs
remain separate. Suites use the lesser of ten minutes and the approved workspace
time budget. There are at most 50 confirmed blocker answers per bounded project;
earlier answers are never silently discarded. The panel shows the latest ten.
When a history budget fills, retain that project and begin a new bounded project.

For maintainers: `src/projects/checks/definition.cjs` validates reviewed coverage;
`service.cjs` owns the ledger, currentness and gates; `smoke.cjs` observes owned
native HTTP processes; `blocker.cjs` reads actual attention/recovery state;
`desktop.cjs` supplies owner confirmations. The shared renderer is
`src/renderer/project-checks-panel.js`. Models receive read-only status through
`get_project_checks`; execution stays in the existing protected task/workspace
path. M5 adds no server adapter, model download or background execution authority.
