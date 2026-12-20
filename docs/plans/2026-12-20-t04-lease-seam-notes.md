# UA-T04 seam notes — logical concurrency and resource leases

Date: 2026-12-20 · Depends on: UA-T02 (verified-source, `e4ffa19`)

## Existing seams (verified in source)

- `src/runtime/execution-service.cjs:24`: `active.size >= 2` hard cap — the
  spec explicitly says NOT to equate this with safe simultaneous inference.
- `src/runtime/model-idle.cjs`: idle-lease manager with owner priority
  (sprite < memory < speech < vision < chat), user-prompted unload, memory-
  pressure eviction, `need(owner)` cross-owner release. Stays as the idle
  eviction mechanism; leases are admission control, not a replacement.
- `src/runtime/memory-budget.cjs`: measured host-memory context (floor/critical
  thresholds) feeding idle notifications. Unknown capacity remains unknown.
- `src/runtime/queue.cjs`: claim/lease machinery with `worker_lease_expired`.
- `src/runtime/host-deadlines.cjs`: approved wait budgets (transport outlives
  work; never grants execution authority).

## Stage 4a (this commit): durable admission leases

`src/runtime/leases.cjs` + `admission_leases` table (additive, no version
bump), wired into RuntimeStore + worker RPC (`leaseAcquire/AcquireAll/
Release/ReleaseOwner/Heartbeat/Reclaim/Status`):

- Resource kinds: desktop_target, specialist_provider, model_endpoint,
  loaded_model, kv_allocation, device_memory (canonical KIND_ORDER).
- One held lease per (kind, resource_key) — partial unique index; same
  owner+epoch renews (heartbeat), others conflict with holder info.
- `acquireAll`: fixed-order all-or-nothing acquisition; conflict releases the
  already-acquired prefix (deadlock prevention).
- Owner epoch + heartbeat recorded; `reclaimDead` reclaims stale leases ONLY
  when the owner epoch is confirmed dead (aliveEpochs set). Unconfirmed
  aliveness (null) reclaims nothing — conservative default.
- `releaseOwner`: cancellation releases every lease the owner holds.
- `test/admission-leases.test.cjs` 5/5: hold/renew/conflict, canonical order +
  rollback, death-confirmed reclaim, cancellation release, restart durability.

## Remaining T04 surface (staged, documented)

- 4b: wire leases into execution-service admission (replace the bare `>=2`
  cap semantics with lease-based admission), release leases on typed waits
  (T02 blocked states) and cancellation; interactive priority + aging with
  bounded starvation; waiting tasks must not occupy inference slots.
- 4c: specialist handoff protocol — checkpoint, unload only owned/authorized
  models (via ModelIdle), verify memory release, run specialist, restore
  previous model, verify readiness.
- Tests still required: constrained memory, cancellation while waiting, failed
  unload, concurrent requests, starvation, stale leases at the service level.