# UA-T06 stage 3 seam notes — explicit handoff + restart reconciliation

Date: 2026-12-20. Baseline HEAD `9da5f96` (stage 2; CI pending at time of
writing). Gate baseline 1899/1881/0/18 exit 0.

## What stage 3 completes

The T06 milestone requires: "ownership handoff + restart reconciliation must
be explicit" and "on startup reconcile previous owner epoch, stale leases and
pending effects before making work runnable" (T02 spec §). Stages 1-2 built
the read model and the acquisition primitive. Stage 3 adds the settle/handoff
side on the same authorities.

## Existing seams (verified)

| Seam | File:line | Role |
|---|---|---|
| `ExecutionRepository.recover()` | `execution-state.cjs:341` | Startup session pass: owner='runtime' rows -> interrupted; projection active/recovering -> interrupted; queued stays runnable. Already explicit |
| `openView`/`mirrorAck`/`release` | `execution-state.cjs:435,465,484` | The explicit handoff mechanism: proof = HMAC signature of checkpoint meta; release flips owner runtime->host only after final durable projection + mirror ack |
| `reclaimDead` | `leases.cjs:128` | Stale-lease reclaim gated on confirmed-dead epochs (`aliveEpochs`); null = reclaim nothing |
| Runtime startup | `worker.cjs:128` `new RuntimeStore(...)`; store ctor runs `queue.recover()`, `executions.recover()`, `automations.recover()` | The restart point; reconciliation belongs beside the existing recover() calls |
| Claim record | stage 2 `task.run_acquired` events `{taskId, actor, revision}` | Durable claim intent; a claim with no session = predecessor died between claim and start |
| Key guard | `queue.cjs:58` `this.key = store.assets.key`; `recover()` checks `queue.key` | Keyless stores (capability-runtime/observability/queue-app fixtures) cannot read sealed bodies — claim settling must skip, never crash |

## Gap

A run claimed by `acquireRun` (stage 2) but never started — crash between
claim and `executionStart` — leaves the projection 'active' with a claim and
NO session row. `recover()` only iterates session rows, so nothing settles
it; the read model correctly flags it (`active-task-without-session` exempted
by the claim, but no owner will ever arrive). Stale leases from the dead
predecessor likewise wait for TTL + an explicit reclaim call that startup
never makes.

## Design

### `ExecutionRepository.reconcileClaims({now})`

- Bounded claim read-back (last 500 `task.run_acquired` events, same window
  as the read model).
- For each claimed task in `active`/`recovering` with NO session row at all
  (join `task_id=?` OR `chat_id=?`): settle via the existing commit core
  (`commitTransition` -> interrupted, CAS, `task.transitioned` event).
  Tasks with ANY session belong to the recover()/run path — skipped, not
  second-guessed. Per-task failures recorded in the result, never abort the
  pass. Emits `runtime.claims_reconciled` with the count.
- Requires the protected key (sealed re-body); keyless callers skip.

### `RuntimeStore.reconcileOwnership({now})`

Composition root — no new authority, composes the two existing mechanisms:

1. `executions.reconcileClaims` when `queue.key` exists (else recorded skip).
2. Read-only stale-lease OBSERVATION (`staleLeases` count in the summary).
   **Decision revision (found during implementation):** startup reclaim was
   designed as `reclaimDead({aliveEpochs: new Set()})` ("predecessor confirmed
   dead"), but the pinned admission-leases restart contract forbids it — a
   `desktop_target` lease is owned by the DESKTOP process, which can outlive a
   runtime worker restart. The conservative death-confirmed `reclaimDead`
   stays the only reclaim authority (explicit RPC call); startup only observes
   and reports. Errors recorded in the summary, never swallowed silently,
   never brick startup.
3. Emits `runtime.ownership_reconciled` summary; returns it (testable).

Called from the RuntimeStore constructor beside `automations.recover()` —
the runtime's startup point, matching the existing recover() pattern. No
worker change needed.

### Explicit handoff (evidence, not new code)

The handoff mechanism already exists (`openView` proof -> `mirrorAck` ->
`release` owner flip). Stage 3 PINS it through the ownership read model:
after a real release, `conversation()` reports owner 'host', no live run,
leases released — the handoff is visible in the consolidated view.

## Constraints

- No new tables, no schema change, no version bump (events + existing tables).
- Startup reconciliation is conservative: planned/queued work stays runnable
  (existing recover() semantics untouched); terminal tasks never touched;
  keyless stores construct exactly as before; stale leases are OBSERVED,
  never reclaimed at startup (pinned contract preserved).
- Reclaim stays death-confirmed and explicit: the mid-life reclaimDead
  aliveEpochs contract is unchanged.
- No new permission authority; host authority checks untouched.

## Evidence plan

- Focused `test/ownership-restart.test.cjs`: claimed-unstarted settles on
  reopen (planned survives); live-session task left to recover(); startup
  observes stale leases without reclaiming (explicit reclaim still the
  authority); keyless store constructs; explicit handoff visible in the read
  model (owner host after release); reconciled state clean in taskOwnership.
- Adjacent: canonical-task (restart survival), task-recovery,
  admission-leases, execution-lease, ownership-readmodel,
  ownership-acquisition, capability-runtime (keyless fixtures).
- Full pinned gate before commit; CI watcher after push; ledger in same commit.