# UA-T06 stage 1 seam notes — consolidated ownership read-model

Date: 2026-12-20. Baseline HEAD `3fb2e57` (main). Gate baseline 1887/1869/0/18
exit 0 (CI runs `50698770526` success linux+windows).

## Why

Mike directive 2026-12-20: UA-T06 is a mandatory milestone gating every
unattended-execution expansion (UA-A01, UA-A02, UA-W02, UA-T05 unattended
wiring). Ownership is already keyed on `chat_id`+`epoch` across the surfaces
below, but there is NO single consolidated view that answers "who owns this
task, in which lifecycle state, holding which leases, under which epoch".
Unattended work must acquire proper ownership and never violate the desktop
sole-owner model; stage 1 builds the read-model that makes ownership
inspectable before stages 2-3 add ownership-aware transitions and explicit
handoff/restart reconciliation.

## Ownership surfaces (seam matrix)

| Surface | File:line | Keys | Answers |
|---|---|---|---|
| Task projection (lifecycle) | `src/runtime/execution-state.cjs` `task_records` table (L108-113), `admitTask` (L573), `transitionTask` (L625), `taskRow` (L508) | `task_id`, unique `origin_key`, `revision` CAS | lifecycle status, wait_reason, step_cursor |
| Lifecycle state machine | `src/tasks/lifecycle.cjs` | STATES/TRANSITIONS/WAKE_STATES | legal moves, authorized wakes, terminal finality |
| Execution session ownership | `src/runtime/execution-state.cjs` `execution_sessions` (L102-107), `acquire` (L177), `write` (L299), `release` (L484), `recover` (L341) | `chat_id` PK, `epoch`, `owner` ('runtime'/'host'), status starting/running/stopped/interrupted | who holds the checkpoint, which epoch |
| Admission leases | `src/runtime/leases.cjs` `AdmissionLeases` (L29): acquire L51, acquireAll L81, releaseOwner L108, heartbeat L115, reclaimDead L128 (aliveEpochs-gated), status L146 | (kind, resource_key) unique while held; owner+epoch+heartbeat | which resources an owner holds |
| Live execution registry | `src/runtime/execution-service.cjs` `this.active` Map (L12), start L22-38 (releaseOwner+acquire lease L30-31, heartbeat L33), stop L125 (epoch check), close L131 | chat_id → {meta{epoch}, controller} | what is running in THIS process right now |
| Host-side projection ownership | `src/runtime/execution-bridge.cjs` `owners`/`entries`/`conflicts` Maps (L33-35), `owns` L80, `summary` L92, `recover` L208, `run` L351 | chat_id → {meta, view, guard} | host view of runtime ownership + conflicts |
| Recovery ownership feed | `src/execution/recovery-service.cjs` ctor `ownership` callback (L19-31); wired in `src/main.cjs:1935` to `executionBridge.summary()` | — | recovery reports consume ownership summaries |
| Per-task owner event | `src/runtime/execution-service.cjs:68` `tasks.event(task,'runtime_owner',{pid,epoch})` | task events | last owner marker per task |
| Queue worker claims | `src/runtime/queue.cjs` `owned(id)` fenced claims (used by store.start/settle L170/L185) | job id | job-level (not task-level) fencing |

## Gaps (what stage 1 fixes)

1. No join exists: task projection, session epoch/owner, held leases and the
   live in-process registry each answer ownership questions independently;
   nothing reports them together or detects disagreement between them.
2. Crash leftovers are invisible until reclaim: a held lease whose epoch no
   longer matches any live session is only handled by `reclaimDead` with a
   confirmed-alive set; there is no read-side view that surfaces the mismatch.
3. Unattended fires (A01/A02/W02) would each re-derive ownership from
   scratch; they need one read-model to acquire against.

## Stage plan

- **Stage 1 (this ticket slice):** `src/runtime/ownership.cjs`
  `OwnershipReadModel` — READ-ONLY join of `task_records` +
  `execution_sessions` + `admission_leases` + optional live-run registry
  attached by `RuntimeExecutionService`. Per task: owner epoch, lifecycle
  state, wait reason, step cursor, held leases, live running flag, and
  read-side `issues` diagnostics (lease-epoch-mismatch,
  terminal-task-live-session, active-task-without-session). Wired into
  `RuntimeStore` additively (like leases; no schema change, no version bump).
  Never writes, never authorizes, never replaces any surface above.
- **Stage 2:** ownership-aware lifecycle transitions + unattended ownership
  acquisition (automation/cron fires acquire through the read-model's owner
  keys; T05 unattended wiring unblocks).
- **Stage 3:** explicit handoff + restart reconciliation (bridge `recover()`,
  `recover()` epoch reconciliation and lease `reclaimDead` coordinated
  through one ownership authority).

## Constraints

- No second store/authority: the read-model reads existing tables only
  (spec §2: no parallel scheduler/runtime/permission authority).
- Read-only: no writes, no state mutation, no new permission checks.
- Conservative: unknown liveness is reported, never guessed (mirrors
  `reclaimDead` semantics); issues are diagnostics, not enforcement.
- Join keys: session↔task by `task_id` OR (`chat_id` non-null AND equal);
  lease owner is the chat id for execution-path leases (owner = chat_id,
  see execution-service L30-31), task id otherwise.
- Live-run contract: attached Map values expose `meta.epoch` (active entries)
  or plain `epoch`; absent map = no live information (not "not running").

## Evidence plan

- Focused: `test/ownership-readmodel.test.cjs` — consolidated read with
  session+lease, live-run attach/detach, each issue detection, negative
  (unknown/invalid task), bounded listing, and a no-write assertion.
- Adjacent: task-lifecycle, canonical-task, admission-leases, execution-lease,
  task-projection, task-checkpoints, task-recovery suites.
- Full pinned gate (node v24.14.0, TMPDIR=/tmp) before commit; CI watcher
  after push.