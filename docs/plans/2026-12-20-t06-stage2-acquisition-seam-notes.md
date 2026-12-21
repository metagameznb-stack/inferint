# UA-T06 stage 2 seam notes — ownership-aware transitions + unattended acquisition

Date: 2026-12-20. Baseline HEAD `d656ee5` (main; stage 1 = `479c8e0`, CI run
`50702343049` success linux+windows). Gate baseline 1893/1875/0/18 exit 0.

## What stage 1 left (read side)

`src/runtime/ownership.cjs` `OwnershipReadModel` joins task projection +
sessions + leases + live registry, read-only, with diagnostics. Stage 2 adds
the WRITE side unattended fires need, on the existing authorities only:

1. **Unattended ownership acquisition** — one primitive a fire calls after
   `AutomationRecords.claim()` and before work starts, so duplicate ticks
   resolve to the same canonical task and the second claim is refused while
   the first owns it.
2. **Ownership-aware lifecycle transitions** — a transition can be bound to
   the epoch of the live run that owns the task; a stale-epoch writer
   conflicts instead of clobbering.
3. **Read-model refinement** — a legitimately claimed-but-not-yet-started
   task must NOT report `active-task-without-session`.

## Existing seams (verified)

| Seam | File:line | Role in stage 2 |
|---|---|---|
| `transitionTask` | `src/runtime/execution-state.cjs:625` | CAS + lifecycle + sealed re-body; the only legal task mutation. Refactor: extract the commit core so acquisition can compose wake+start inside ONE runtime transaction (nested BEGIN is illegal) |
| Lifecycle machine | `src/tasks/lifecycle.cjs` | `blocked/paused -> planned` requires `{authorized:true, reason}` wake; `planned -> active` is the run start; terminal finality already pinned |
| Fire custody | `src/automations/runtime.cjs` `claim` L182 (unique(job_id,slot), lease hash, prefix guard), `valid` L263, `started` L272, `finish` L284 | fires already have slot-level custody; stage 2 adds TASK-level ownership above it (A01 wires the two) |
| Session sole-owner | `execution-state.cjs` `acquire` L207-217 (`previous?.owner === 'runtime'` -> conflict), `recover` L341 | unchanged; acquisition refuses to start when a live session already owns the task |
| Events | `store.cjs` `event()` L71, `events` table (seq, job_id, kind, detail JSON, time) | `task.run_acquired` audit trail; bounded read-back for the read model |
| Read model | `src/runtime/ownership.cjs` (stage 1) | joins unchanged; `active-task-without-session` gains a claimed-run exemption |

## Design

### `ExecutionRepository.acquireRun(taskId, {expectedRevision, wake, actor})`

- Validates identity/revision/actor (non-empty string <= 200, audit label
  like `automation:<job-id>:<slot>`; never credentials).
- ONE runtime transaction (no nested BEGIN — commit core extracted):
  1. CAS on `expectedRevision` (stale -> conflict, existing semantics).
  2. Terminal tasks refused (existing finality rule).
  3. Live-owner check: `execution_sessions` rows for this task
     (`task_id=?` OR `chat_id=?`, same join as the read model) with
     `owner='runtime'` AND status starting/running -> refuse with the owning
     epoch named. This is the duplicate-fire suppression: a second tick on
     the same origin key lands on the same task and conflicts while the
     first run is live.
  4. Startable state: after an optional authorized wake, status must be
     `planned`. `blocked`/`paused` + `{authorized:true, reason}` wake ->
     `planned` (lifecycle.assertTransition enforces authorization; a
     duplicate/unalauthorized wake throws, never silently re-queues).
  5. `planned -> active` via the extracted commit core (sealed re-body,
     `task.transitioned` event preserved).
  6. `task.run_acquired` event `{taskId, actor, revision}` — durable claim
     record before any work starts (spec §3: persist intent before effects).
- Returns the fresh task meta. No session is created here: the fire then
  starts work through the existing `executionStart` path, which enforces
  its own sole-owner + revision rules.

### `transitionTask` gains optional `ownerEpoch`

- When provided AND a live session owns the task: its epoch must match or
  the transition conflicts (`Task ownership changed; the live run owns
  epoch ...`). Unattended/interactive writers bound to an epoch can never
  mutate under a different owner.
- When no live session exists, the binding is vacuous (the run may have
  settled); behavior unchanged. Omitted `ownerEpoch` = today's semantics —
  `recover()` (restart reconciliation, stage 3) is untouched.

### Read-model claim exemption

- `active-task-without-session` additionally requires NO recent claim:
  bounded read-back of the last 500 `task.run_acquired` events (detail JSON
  parsed; malformed entries skipped). Claimed tasks report `runClaimed: true`
  and no issue; an active task with neither a session nor a claim still
  reports the gap. Older claims falling out of the window re-surface the
  issue — correct: a long-claimed task with no session IS an ownership gap.

## Constraints

- No second authority: acquisition composes existing CAS/lifecycle/events;
  no new tables, no schema change, no version bump (events + task_records
  only).
- No new permission checks: wake authorization stays in lifecycle.cjs;
  host authority checks untouched.
- Restart reconciliation (crash between wake and start, stale claims after
  restart) is stage 3 — stage 2 records the claim so stage 3 can reconcile
  it; it does not act on it.
- `actor` is an audit label only; validate shape, never trust as authority.

## Evidence plan

- Focused `test/ownership-acquisition.test.cjs`: claim happy path (+ events),
  duplicate claim refused, wake authorized/unauthorized, stale revision,
  live-session conflict naming the epoch, ownerEpoch binding (match/conflict/
  omitted), terminal refusal, read-model claim exemption + unclaimed gap.
- Adjacent: task-lifecycle, canonical-task, ownership-readmodel,
  task-projection, task-checkpoints, task-recovery, admission-leases,
  execution-lease, automation suites.
- Full pinned gate before commit; CI watcher after push; ledger row updated
  in the same commit.