# UA-T04 stage 4c-2 — admission priority / aging / starvation — seam notes

_Date: 2026-12-21. Ticket: UA-T04 stage 4c-2 (ledger row `| UA-T04 |`). Predecessor seam notes: `2026-12-20-t04-lease-seam-notes.md` (4a/4b), `2026-12-21-t04-4c1-release-on-typed-wait-seam-notes.md` (4c-1)._

## Goal

Give execution admission an ordering so that when the concurrency capacity is saturated, waiting work is admitted by importance rather than by arrival lottery, and no work can starve indefinitely. The ledger flags this stage as "changes the host start contract — needs its own seam pass"; this document is that seam pass.

## Existing seams (file:line, verified against live source)

- **Host start contract** — `src/runtime/execution-service.cjs:23-39` `start(input)`:
  - `:24` validates the admission input (`assetId`, `expectedRevision` only).
  - `:25` **the capacity gate**: `if (this.active.size >= 2) throw Error('Runtime execution capacity reached')`. Hard reject, first-come-first-served, no ordering.
  - `:26` `this.runtime.executions.acquire({...bundle, expectedRevision})` — session acquisition (no priority/ordering; `execution-state.cjs:177`).
  - `:31-34` admission-lease acquisition (`model_endpoint`, owner=chat_id, epoch-bound) + heartbeat.
  - `:33` `this.active.set(meta.chat_id, entry)`; `:37` run kicked off via `setImmediate`.
- **Host dispatch** — `src/main.cjs:1130` `executionBridge.run(id, {...})` (also `:1623`). On capacity-full the throw propagates to the caller; there is no queue and no retry ordering.
- **Admission leases (the resource-admission seam to extend)** — `src/runtime/leases.cjs`: durable `admission_leases` records, canonical `KIND_ORDER` fixed-order all-or-nothing acquisition, owner epoch + heartbeat, death-confirmed reclaim. Header comment: "it admits work to resources and keeps waiting work from occupying inference." **No priority field, no queue.**
- **Task projection (durable identity)** — `src/tasks/` + `execution-state.cjs:551 admitTask` / `:582 admitTaskCore`. Tasks are durably admitted independently of execution capacity. **No priority field exists anywhere** (grep of `src/` for priority/aging/starv/queue/enqueue found only llama-server-reported metrics in `runner-dashboard.cjs`, a guidance string in `skills/desktop.cjs`, and unrelated speech/native code).
- **Recovery "queued" note** — `execution-state.cjs:376` mentions queued work only in the restart-reconciliation sense (interrupt/recover), NOT admission ordering. Distinct from this ticket.

## The gap

`start` is a hard capacity-reject. When `active.size >= 2`:

1. New executions throw immediately — there is no waiting set, so there is nothing to order.
2. When a slot frees, the next admission is simply whoever calls `start` next — arrival order, not importance.
3. A low-importance run holding a slot can starve a high-importance one; there is no aging and no starvation bound.

## Constraints (master engineering spec + ledger decisions)

- **Extend, never replace (D3).** ExecutionRepository / TaskService / AdmissionLeases are the authoritative seams. This stage must NOT introduce a second store, a parallel scheduler, or a new permission authority.
- **No parallel scheduler without owner approval.** A bounded admission queue *inside the existing execution service* (ordering the existing capacity gate) is an extension of the current gate, not a new durable scheduler. A durable, restart-surviving admission queue would be a new authority — that is out of scope here and would need Mike's explicit sign-off.
- **Capacity itself is unchanged** (still 2). Only the ordering of who gets the next slot changes.
- **Honest restart semantics.** An in-memory wait queue does not survive restart. That is acceptable ONLY because durable task admission (T01) is separate: a queued execution's task remains durably admitted and can be re-triggered; only the transient wait position is lost. This must be stated, not hidden.

## Design decision (chosen)

**Bounded in-process admission queue with priority + aging, inside `RuntimeExecutionService`.** No new durable store; no new authority; the existing capacity gate stays but stops being a blind reject.

- Each waiting admission carries `{chatId, assetId, expectedRevision, priority, enqueuedAt}`.
- `priority` is an optional bounded integer on the admission request (default `0`). No existing priority source is assumed or invented; the field is additive and backward-compatible (absent = 0 = current behavior).
- **Effective priority** = base priority + aging bonus accrued from `enqueuedAt` (bounded), so a long-waiting low-priority request eventually outranks fresh high-priority arrivals. This is the starvation guarantee.
- When a slot frees (an execution exits in the `finally` of `runObserved`/`runChat`), the service drains the queue: admits the highest effective-priority waiter, in FIFO order for ties.
- **Bounded queue size** (small, e.g. 16): beyond the cap, `start` still rejects with the existing capacity error — honest backpressure, unbounded memory is never implied.
- `start` gains a "queued" outcome distinct from "started" and "capacity reached"; the host/notify surface reports the queued state. (This is the host-start-contract change the ledger flagged.)

### Explicitly NOT in this stage

- Durable/restart-surviving admission queue (new authority — needs owner approval).
- Preemption of a running execution (out of scope; capacity ordering only).
- A priority source above the admission request (no task/chat priority field exists; adding one is a separate contract change).

## Staged plan

- **Stage 1 (this commit's follow-up):** `src/runtime/admission-queue.cjs` (or an additive block in `execution-service.cjs`) — bounded queue, priority + aging, drain-on-slot-free; `start` returns `{queued:true}` when it enqueues; drain wired into the execution-exit `finally`. Focused test `test/admission-priority.test.cjs`: ordering by priority, aging overtakes fresh arrivals, starvation bound, capacity still respected, queue-cap backpressure, restart-loss honesty (queued position not durable, task stays admitted). Adjacent T04 suites (leases, typed-wait) unchanged-green. Full local gate.
- **Stage 2 (only if Mike approves the authority question):** durable queued admission if in-memory is deemed insufficient.

## Receipts (to be filled as stages land)

- **Stage 1 (landed):** `src/runtime/admission-queue.cjs` (bounded in-memory `AdmissionQueue`: priority + per-minute aging bonus capped at +10, FIFO tie-break, backpressure at 16); `RuntimeExecutionService` — `start` enqueues with optional bounded `priority` and returns `{queued:true}` on a full gate, `_admit` (extracted admission body) shared with `_drain`, which fills every freed slot by effective priority at both execution-exit finallys; stale waiters dropped + surfaced (`execution-admission-stale`). `test/admission-priority.test.cjs` 10/10. Adjacent T04/T05/T06 suites 42/42. Full gate **1992/1974/0/18 exit 0** (+10/+10 over the 1982/1964 HEAD baseline; the earlier +6 is `sprite-capacity.test.cjs` from `b224816`, landed after the P01 receipt — delta verified, not contamination).
- **Stage 1.5 (remaining):** abort-while-queued cancellation (bridge `onAbort` is a no-op before the epoch arrives via a notification), stale-drop surfacing to the host, renderer queued-state display.
- **Stage 2 (only with owner approval):** durable/restart-surviving admission queue — would be a new authority.