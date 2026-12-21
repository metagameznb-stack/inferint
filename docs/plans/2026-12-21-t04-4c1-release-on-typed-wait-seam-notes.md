# UA-T04 stage 4c-1 — release-on-typed-wait (seam map + plan)

## The gap
Spec T04: "Release leases at safe checkpoints and on waits… never hold an
inference slot while waiting." Stage 4b holds the model_endpoint lease from
start() to the execution's finally. When a task enters a typed wait
(TaskService.block — budget exhausted, recovery failure, report_blocker),
the lease is held until the executor's next boundary check returns and the
finally runs. The release is not tied to the wait transition itself.

Stage 4c-1 makes the release deterministic at the transition — the mechanism
T05's stalled→typed-wait escalation will ride (a stalled segment verdict
blocks the task; the wait must not hold a slot).

## Existing contracts (inspected)
- TaskService.block is the single chokepoint: every blocked transition goes
  through it (budget exhaustion, OUTPUT_LOOP recovery failure, report_blocker
  tool, deadline). Internal calls (recover→block) resolve through the
  instance property, so an instance-level wrap covers every path.
- TaskExecutor returns as soon as it sees status==='blocked' (line ~100);
  the execution ends right after. No re-acquisition within one execution —
  resume starts a new execution (new epoch, new lease).
- Execution service finally: clearInterval(entry.heartbeat) +
  releaseLeases(chatId) — both must stay as the safety net (idempotent).
- Host contract (execution-bridge): executionStart returns meta.epoch
  immediately; capacity today throws. NOT changed here (queue = 4c-2).

## Smallest vertical slice
1. `RuntimeExecutionService.wait(chatId)`: stop the heartbeat and release the
   owner's leases AT the wait transition; mark entry.waiting (informational);
   idempotent; unknown/ended chat → {waiting:false} (no throw). The finally
   release stays the safety net.
2. runObserved: wrap tasks.block → after the transition, this.wait(chatId).
   Every blocked path (budget, recovery, report_blocker, deadline) releases
   at the transition.
3. NOT in this stage: admission queue/priority (4c-2 — changes the host
   contract), specialist handoff (4c-3 — needs live model loading to qualify
   honestly; the image path is already covered by sprite/handoff.cjs).

## Tests (new test/execution-typed-wait.test.cjs)
- wait() on a live hanging execution: lease released while the execution is
  still active; double wait idempotent; stop() after wait settles cleanly
  (done resolves, no lease residue).
- wait() after the execution ended → {waiting:false}.
- wait() on an unknown chat → {waiting:false}, no throw.
- Drift guard: runObserved wires tasks.block → this.wait (source pin, same
  pattern as the A02 host drift guard).

## Gate
Focused 3/3 → adjacent execution/lease suites 12/12 → full pinned gate:
baseline 1931/1913/0/18, expected +3 tests → 1934/1916/0/18 exit 0.