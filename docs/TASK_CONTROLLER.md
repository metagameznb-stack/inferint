# Task records and host progress checks — Inferint 0.14.0

Use **Define tracked task** in a conversation to record an objective, constraints, acceptance criteria and an initial plan. This is the first task-controller milestone, feeding on the existing chat/tool loop. It does not replace that loop with an unattended coding executor. The six-tool-round limit per submitted message remains; cumulative task budgets are additional host-enforced ceilings.

## Durable record

`conversation.taskRecord` uses `harbor.task/1` and is persisted atomically with state.json, alongside the transcript. It carries the objective, constraints, criterion IDs and user verification evidence, plan, status/reason, cumulative model rounds/tool actions/recoveries, pending operation, progress fingerprints and bounded recent events. It travels in saved states and session bundles. Working records keep up to 200 recent events/evidence items, 24 recent action fingerprints and 512 observed-result hashes. This is a bounded working journal, not an unlimited audit archive.

Possible statuses: planned, active, recovering, needs_review, blocked, interrupted and complete. App restart suspends active/recovering work. A checkpoint restore or bundle import always suspends its task and clears acceptance verification, because external state may differ. Neither model calls nor tools automatically replay on startup/restore. A pending tool is retained until a user inspects its actual effects and reconciles it as completed or not executed. Reconciliation records an assertion; it does not magically recover a lost result.

## Enforcement outside the model

The host observes every streamed answer/reasoning delta before forwarding that delta to the UI. `OutputGuard` checks sustained exact textual cycles independently in the two channels. Defaults: at least 768 received characters, eight identical repetitions of a 24–512-character span, checked every 64 characters with a 16 KiB rolling buffer. A candidate must contain at least four distinct alphabetic words and 24 alphabetic characters. Punctuation, padding, numeric tables and single repeated identifiers are intentionally excluded. On detection Inferint aborts the request, preserves the earlier partial response, marks it and the tracked task interrupted, and records the reason. The fake-server integration test checks that the actual SSE connection closes before its stream finishes.

This guard is conservative, not a semantic proof: paraphrased loops, very long cycles, tool-argument streaming and loops outside the inspected window can evade it; intentionally repeated prose can trigger it. It inspects neither hidden reasoning nor any state the server does not expose. Disconnecting the request is verified; reclaiming compute on every inference server still depends on that server honoring disconnect cancellation.

For tracked tasks, before-tool hooks persist a call ID, canonical argument hash and read/write/poll effect; after-tool hooks bind only the matching result. Repeated equivalent action/result pairs, recurring failures even with different arguments, A/B cycles, and observations without new evidence trigger recovery. Unchanged results do not earn progress just because arguments changed. A novel successful observation counts as diagnostic evidence, not completion. Successful writes invalidate prior criterion verification. Polls alone neither prove progress nor trigger a repetition diagnosis; they still consume the explicit overall action budget.

Default cumulative limits: 120 model rounds, 300 tool actions, 3 recovery attempts, 3 repeated results/failures, or 8 observations without progress. They are initial conservative policies, not universal definitions of stuck. The service accepts bounded per-task policies; the first UI uses the defaults. Elapsed time alone is not a stuck signal. Exhausting the recovery budget or repeating the unchanged action during recovery blocks further execution and records what needs review. Recovery guidance may be supplied to the model, but the detection, budgets, pre-execution block and stream cancellation are enforced in host code regardless of that guidance.

## Completion and recovery controls

A model finishing its answer records a completion proposal (`needs_review`); it cannot set the task complete. In this milestone the user records what they checked for each acceptance criterion. The host requires verification for every criterion and no unresolved or blocked work before marking complete. These are user attestations, not automatically executed tests. Objective/constraints are provided as task context to the model, independently of the guard implementation.

**Review recovery** records missing information or a different approach. It cannot silently reset usage, repeat an identical recovery instruction, or clear an unknown in-flight outcome. Resume prepares the task for the next submitted message; it does not start an unattended worker. There is no automatic token-spend or wall-clock budget yet.

## Verification and next milestone

Tests cover durable restart behavior, canonical arguments, repeated/alternating actions, changed-argument failures, successful diagnostics, polling, cumulative budgets, completion evidence, invalidation after writes, uncertain writes, disk-write rollback, portable task checkpoints, stream repetition and common repetitive code/data. The real renderer smoke test exercises task creation, evidence recording, completion gating and import suspension. The live-loop test uses an isolated deterministic HTTP/SSE fixture and the real app to verify host cancellation.

The next milestone is the sustained executor and coding workspace: structured recovery strategies, automatic test/artifact verification, repository/worktree scoping, managed commands, process reconciliation, stronger semantic progress signals and completion checks. External filesystem edits are not automatically observed by this milestone, so imported or manually changed work must be rechecked. This release does not claim universal loop detection or long-running autonomous coding.

## 0.15.0 executor milestone

The autonomous executor and coding workspace are now implemented separately from the ordinary chat loop. See [AUTONOMOUS_CODING.md](AUTONOMOUS_CODING.md) for setup, command authority, automatic verification and current limits. The descriptions above document the 0.14.0 foundation.
