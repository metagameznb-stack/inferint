# UA-T05 stage 5b — segment execution wrapper + stalled→typed-wait escalation

## The gap
Stage 5a delivered the SegmentRunner primitive (budgeted segments, T02
checkpoint at every boundary, stalled verdict on no durable progress). What
was missing (ledger): wiring the runner into the execution path and
host-side stalled→typed-wait escalation. T06 is now verified-source, so the
unattended wiring it gated is unblocked.

Spec T05: "Implement a resumable segment runner USING EXISTING
TaskExecutor/ChatExecutor" — the executor loop is existing working behavior
to preserve, not to rewrite. Budgets are "cumulative, not reset by new chat
or run". Stalls must "pause with actionable evidence" (typed wait), and
"budget exhaustion visible".

## Existing contracts (inspected)
- SegmentRunner.runSegment({taskId, expectedRevision, budget, used, progress,
  body}) — 5a; repo.checkpoints(taskId) ASC order (last = latest);
  repo.readCheckpoint(id).value.budgetRemaining; readTask throws
  'Task not found' when unadmitted (defensive skip signal).
- commitTransition(row, {status, waitReason, ...}) — T02/T06 authority:
  blocked requires a typed wait reason; legal blocked-entries are
  active/recovering/verifying only (TRANSITIONS). Wake/paused/terminal are
  not second-guessed.
- 4c-1 wait(chatId): typed wait must release admission leases at the
  transition — the escalation rides it.
- Executor already bounds wall clock (maxMinutes deadline), rounds, actions,
  no-progress (OutputGuard/noProgress→recover→block). Segment layer must not
  fight it: escalate only when the canonical transition is legal.

## Smallest vertical slice
1. `src/tasks/segment-execution.cjs` — runSegmentedExecution(): carries
   budget across runs via the latest checkpoint's budgetRemaining (used =
   budget - remaining, cumulative per spec), snapshots durable progress from
   the task record (verified criteria = completedSteps, first unverified =
   nextStep), runs the body as one segment, commits the boundary checkpoint,
   and escalates a stalled verdict to blocked + typed wait 'resource' — only
   from legal source states (active/recovering/verifying); never fights the
   state machine.
2. execution-service runSegmented(): OPT-IN via config.segmentBudget
   (true → {minutes: maxMinutes}; object → as-is). Unadmitted task or no
   budget → plain executor.run, interactive behavior untouched. Stalled →
   'execution-stalled' notify (visibility) + wait(chatId) when escalated
   (leases released at the transition).
3. runObserved delegates its executor.run call to runSegmented (one line).

## Honest limits (recorded, not hidden)
- Within-run step/round consumption is not reported to the segment (the
  executor owns its counters); the segment bounds cumulative budget carry and
  boundary progress. Full inner-loop instrumentation stays out of scope —
  the executor loop is preserved working behavior.
- Six-hour live acceptance (T05 full) needs a live environment; this stage
  is source-qualified only.

## Tests (new test/segment-execution.test.cjs)
- stalled (no new verified criterion) → escalated: canonical blocked +
  wait_reason 'resource', boundary checkpoint committed.
- progress (criterion verified) → no escalation, checkpoint committed.
- budget carry across runs via checkpoint budgetRemaining; exhausted carry →
  immediate stalled.
- escalation skipped when the canonical task is already blocked/terminal.
- unadmitted task → plain run fallback (drift guard pins runObserved →
  runSegmented and the wait-on-escalation wiring).

## Gate
Focused → adjacent T01/T02/T05/T06 + execution suites → full pinned gate:
baseline 1934/1916/0/18, expected +N tests, exit 0.