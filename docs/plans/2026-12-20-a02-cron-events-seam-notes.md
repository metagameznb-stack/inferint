# UA-A02 seam notes — cron/schedule semantics + event registry

Date: 2026-12-20. Baseline HEAD `e2fd99d` (main; UA-A01 stage 1).
Gate baseline 1911/1893/0/18 exit 0.

## Mandate (spec §4 A02)

Validated cron/schedule compatible with current semantics; supported fields
and minimum interval; timezone; DST gap/fold policy; missed-occurrence
coalescing; bounded catch-up. Persist occurrence identity in UTC plus local
schedule metadata. Event envelope: event ID/type/source/subject/revision/
time/causal parent; allowlist producers and filter fields. Deduplicate,
debounce, rate limit, cap causal depth, prevent a workflow from retriggering
itself by default. Event payload is data, never authorization. Tests: clock
jumps, DST, restart, event storm, causal cycles. Acceptance: DST and missed
runs tested; event storm bounded; self-trigger loop rejected.

## What already exists (verified — do not rebuild)

| Behavior | Where | Pinned by |
|---|---|---|
| Schedule kinds: once / interval (5min–30d) / daily / weekly | `schedule.cjs` `validate` | automations.test.cjs validate tests |
| DST gap: missing local time skipped (`fromLocal` throws /skipped/; `next` jumps to next valid day) | `schedule.cjs` `instants`/`fromLocal` | "named calendar schedules skip missing local times…" (gap 2027-03-14 02:30 → 03-15) |
| DST fold: repeated local time uses FIRST occurrence only | `schedule.cjs` `instants` | same test (fold 2027-11-07 01:30 → 05:30Z once, next day 06:30Z) |
| Fractional-offset zones (Asia/Kathmandu +05:45) | `schedule.cjs` parts/wall | "weekly and fractional-offset time zones…" |
| Missed-run coalescing: one catch-up per automation, older missed slots coalesced, claimed slots never replayed | `runtime.cjs` `claim` (next = S.next(schedule, max(now,due))) + active-fire guard | "sleep and forward/backward clock jumps coalesce…" |
| Restart settlement of claimed fires (interrupted + needs_review + no-replay output) | `runtime.cjs` `recover` + T06 reconcileClaims | "restart after claim marks a reviewable interruption…" |
| Fire occurrence identity in UTC | fire `slot` = `revision:scheduled:<dueUtc>` + `due` column | existing custody tests |

So the schedule half is substantially DONE and pinned. A02 stage 1 adds the
two real gaps: occurrence local metadata, and the event registry.

## Gaps this stage closes

1. **Occurrence local metadata**: fires persist UTC due/slot but not the local
   wall time + zone of the occurrence. Additive: the sealed fire body gains
   `occurrence: {utc, timeZone, local}` computed at claim from `S.parts(due,
   zone)`. Old bodies (no occurrence) stay readable — settle/recover paths
   never require it.
2. **Event registry** (new `src/automations/events.cjs`, wired as
   `runtime.automations.events`): durable, bounded, producer-allowlisted
   event ingestion for future automation triggers.
   - Table `automation_events` (additive CREATE IF NOT EXISTS in the existing
     AutomationRecords constructor — same pattern as jobs/fires/outputs):
     id PK, type, source, subject, revision, time, parent, dedupe_key UNIQUE
     (`source|type|subject|revision`), sealed body, created + two indexes
     (subject/time, source/type/time).
   - Envelope: id assigned by the REGISTRY (never caller-forged); type/source/
     subject/revision/time/parent/origin/data validated and bounded (data
     ≤16KB sealed with the queue key — fail-closed on keyless stores).
   - Producer allowlist: `registerProducer(id, types)` — host-owned call;
     `record` from an unregistered producer or for an unregistered type is
     rejected (`unregistered_producer` / `unknown_type`), never thrown.
   - Policy rejections are RETURNED (`{accepted:false, reason}`), not thrown:
     `duplicate` (unique dedupe_key), `debounced` (same source/type/subject
     within debounceMs, default 60s), `rate_limited` (≥ rateLimit, default
     10, per source/type within rateWindowMs, default 5min), `depth_exceeded`
     (causal chain > maxDepth, default 8), `cycle` (ancestor walk revisits —
     defensive; a cycle cannot form through the API since parent must pre-exist,
     but corrupted/legacy rows must not hang the walk), `self_trigger`
     (origin === subject — a workflow cannot retrigger itself by default),
     `unknown_parent`.
   - Causal walk: parent must exist; ancestor walk bounded by maxDepth with a
     visited set.
   - Bounded retention: prune beyond 5000 events (events are data, not effect
     receipts — T03 journals remain the effect authority).
   - Policy windows use the REGISTRY clock (`r.now()`), caller `time` is
     audit metadata — a backward clock jump can only make the rate window
     larger (more conservative), never unbound accepts.
   - `recent({subject, limit})` bounded diagnostic read; `stats()` counts.
   - Everything in one transaction per record (count+insert atomic); the
     UNIQUE dedupe_key is the race-safe backstop.

## Deliberate non-goals this stage

- No raw cron-expression schedule type: current kinds (once/interval/daily/
  weekly) ARE the supported schedule surface; a new expression parser would
  expand user-facing scope without a consumer. Revisit only with a ticket.
- No event→fire trigger wiring yet (that is stage 2, after this registry is
  qualified): Gate B requires duplicate-fire suppression + revocation
  demonstrated first — A01 stage 1 already pinned both.
- Natural-language drafting (INSTRUCTIONS) still offers reminder/report/
  check only; event-driven creation stays an explicit host action.

## Evidence plan

- `test/automation-events.test.cjs`: producer allowlist, happy path (sealed
  round-trip), dedupe (same revision → duplicate, one row), debounce (within
  window / after window), storm bounded (burst → rate_limited, row cap),
  causal depth + unknown parent + manual cycle row → cycle rejected,
  self-trigger rejected, restart persistence (duplicate survives reopen),
  keyless fail-closed, backward clock jump keeps storm bounded, occurrence
  metadata on a claimed fire (utc + timeZone + local wall time).
- Adjacent: automations, automations-host, automation-task suites.
- Full pinned gate; expect +N/+N exact; CI watcher after push; ledger in
  same commit.