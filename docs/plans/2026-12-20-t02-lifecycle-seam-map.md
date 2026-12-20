# UA-T02 seam map — explicit lifecycle states + typed wait reasons

Date: 2026-12-20 · Depends on: UA-T01 (verified-source, `a361ebc`)

## Current state (verified in source)

- `task_records` (T01 projection): `status`, `wait_reason`, `step_cursor` columns
  already exist. Status vocabulary today (validateTask + T01 transitionTask):
  `planned, active, recovering, needs_review, blocked, interrupted, complete, cancelled`.
- `execution_sessions`: `starting/running` guard in `release()`; owner `host|runtime`;
  epoch + revision + mirror digest = the existing stale-owner machinery.
- `queue.cjs` states: `queued, claimed, running, ready, held, delivered, uncertain,
  outcome_unknown, cancelled, waiting_user, worker_lease_expired` — the queue already
  distinguishes held/uncertain/outcome_unknown (typed-wait precedent).
- `checkpoint-service.cjs`: source-file checkpoints (`harbor.checkpoint/1`) with
  preview/restore/protect/retention — NOT lifecycle checkpoints. T02's lifecycle
  checkpoint (task revision, plan revision, completed steps, artifact hashes, pending
  operation refs, context reconstruction refs, remaining budget, next eligible step;
  committed before lease release) does not exist yet.
- `recovery-service.cjs` (318 lines): existing startup reconciliation seam.

## Vocabulary mapping (spec state → existing storage vocabulary)

| Spec state        | Storage status   | Notes                                  |
|-------------------|------------------|----------------------------------------|
| queued            | `planned`        | admitted, not dispatched               |
| running           | `active`         |                                        |
| waiting           | `blocked`        | typed `wait_reason` REQUIRED           |
| paused            | `paused`         | NEW (additive) — user-initiated hold   |
| interrupted       | `interrupted`    |                                        |
| review            | `needs_review`   |                                        |
| verifying         | `verifying`      | NEW (additive) — automated verification|
| recovery          | `recovering`     | existing                               |
| terminal          | `complete`, `cancelled` | no transitions out              |

`failed` from the spec table maps to `interrupted` with a recorded reason (existing
TaskService never produces a bare failed task; failures route through interruption +
recovery/review). No vocabulary is weakened; two additive states only.

## Legal transitions (storage vocabulary)

- planned → active | cancelled
- active → blocked (wait_reason required) | paused | interrupted | verifying |
  needs_review | complete | cancelled
- blocked → planned (AUTHORIZED WAKE only) | cancelled
- paused → planned (AUTHORIZED WAKE only) | cancelled
- interrupted → recovering | needs_review | cancelled
- recovering → active | blocked (wait_reason required) | interrupted |
  needs_review | complete | cancelled
- needs_review → active (correction) | complete | cancelled
- verifying → complete | planned (queued for correction) | blocked |
  interrupted | cancelled
- complete/cancelled → ∅ (terminal; T01 guard already enforces)

Authorized wake = transition input carries `wake: {reason, authorized: true}`;
authorization policy is host-side (UI never writes the DB — invariant kept).
Duplicate wake (second wake while already planned/active, or wake without
authorization) is refused.

## Typed wait reasons (status=blocked)

`timer | resource | network | user_approval | gui_session | uncertain_effect`

## Stages

- 2a (landed `1ba8844`): `src/tasks/lifecycle.cjs` state machine (pure, validated),
  enforcement in `transitionTask`, unit + store tests (legal/illegal transitions,
  duplicate wake, typed wait reason, terminal immutability).
- 2b: `task_checkpoints` table + `commitCheckpoint` (CAS at exact task revision,
  sealed bodies, field validation: completed steps, artifact hashes, pending
  operation refs, context reconstruction refs, remaining budget, next eligible
  step) + `checkpoints`/`readCheckpoint`; worker RPC `taskCheckpoint(s)`/
  `taskReadCheckpoint`; kill/restart durability matrix across all 10 lifecycle
  states + stale-revision/malformed checkpoint refusal. Lease handoffs must
  commit a checkpoint first (T04 owns lease mechanics; this is the required seam).
- 2c (landed with this commit): startup reconciliation of the canonical projection
  inside `recover()` (runs from the RuntimeStore constructor): runtime-owned sessions
  from a dead owner reconcile active/recovering projection work to `interrupted`;
  queued (planned) work stays runnable; typed wait states (incl. `uncertain_effect`)
  survive untouched for T03 effect-class reconciliation; terminal rows untouched.
  `test/task-recovery.test.cjs` 4/4. Remaining host-side seams (documented, not
  guessed): inference-slot release on entering `blocked` and late-result settlement
  after cancellation live in execution-service/host admission (T03/T04 depend on them).