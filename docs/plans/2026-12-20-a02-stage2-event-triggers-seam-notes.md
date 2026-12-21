# UA-A02 stage 2 seam notes — event → fire trigger wiring

Date: 2026-12-20. Baseline HEAD `05bf6f6` (main; A01+A02 stage 1 CI-green).
Gate baseline 1920/1902/0/18 exit 0.

## Mandate

Gate B: "Automation fire → same task coordinator → checkpoint → restart →
reconcile → output inbox. Demonstrate duplicate fire suppression and
revocation BEFORE adding event triggers." Both prerequisites are pinned by
A01 stage 1 (duplicate tick refused; pause/definition-change invalidate
custody). Stage 2 adds the event triggers on top of the stage 1 registry.

## Design — triggers ride the EXISTING fire custody

The existing manual-request mechanism is exactly the needed shape:
`change({action:'request'})` sets `requested_at`; `due()` includes jobs with
`requested_at<=now`; `claim()` treats it as a manual fire (slot
`revision:manual:<requested_at>`, clears requested_at, leaves next_due
alone). Event triggers therefore do NOT invent a second dispatch path — they
set the same `requested_at`, so one-fire-per-slot, leases, encryption,
revocation (`valid()`), restart settlement (`recover()` + T06
reconcileClaims) and the output inbox all apply unchanged.

1. **definition.cjs**: optional `events` field on job definitions —
   `[{type: ≤64 chars, subject: ≤400 chars|null}]`, 1..8 entries, unique by
   `type|subject`. Validated in `validate()` (added to the exact() allowlist);
   included in the sealed definition (already covered by the 16000-byte
   definition budget). Natural-language drafting (INSTRUCTIONS) does NOT
   offer event subscriptions — explicit reviewed API only, same posture as
   A01 stage 1.
2. **events.cjs**: `EventRegistry` gains an `onAccepted` option; `record()`
   invokes it INSIDE the record transaction after the INSERT — event and
   trigger are atomic (a failing trigger rolls back the event). Callback is
   host/runtime-wired, never model-controlled.
3. **runtime.cjs**: `AutomationRecords` wires
   `onAccepted: (ev) => this.triggerFromEvent(ev)`. `triggerFromEvent` is
   NON-transactional (composed into the caller's transaction — nested BEGIN
   is illegal): scans enabled jobs (≤32, bounded), unseals each definition,
   matches `events[]` by type (+ subject when the subscription pins one),
   skips the event's origin job (self-trigger guard at the consumer — the
   registry guard only covers origin===subject), skips jobs with a pending
   `requested_at` (coalescing: N events between ticks = one fire), else sets
   `requested_at=now`. Returns the count of newly requested jobs.
   Standalone host use wraps it: `runtime.transaction(() => ...)`.

## Invariants pinned

- **Payload is data, never authorization**: the event's `data` never touches
  the job's sealed binding, grants or limits; the fire executes the pinned
  reviewed binding exactly like any manual/scheduled fire.
- **Coalescing**: one pending request per job; after a claim, the next event
  re-triggers (requested_at cleared by claim).
- **Self-trigger**: event origin === job id never triggers that job, even
  when type/subject match (defense in depth under the registry's
  origin===subject rejection).
- **Revocation**: paused/removed jobs are not scanned (state='enabled'
  filter); a pending requested_at on a paused job never fires (due() filters
  state).
- **Scheduled + manual coexist**: a job with next_due pending AND an event
  trigger gets one manual fire now and keeps its schedule.
- **Restart**: requested_at survives restart; due/claim/recover semantics
  unchanged; an event-requested fire interrupted by restart settles with the
  existing no-replay receipt.

## Deliberate non-goals this stage

- No host RPC/producer-registration wiring yet (desktop bootstrap registers
  producers and exposes automationEvent) — stage 3; the runtime mechanics
  are qualified first.
- No event→task direct admission beyond the job pipeline: event fires flow
  through jobs; a task-kind job then admits its canonical task exactly as
  A01 stage 1 does.

## Evidence plan

- `test/automation-events-trigger.test.cjs`: subscription validation (bounds,
  duplicates, unknown fields), matching event → job due → claim fires with
  existing custody (slot manual, task associated for kind task), non-matching
  type/subject no-op, coalescing (two events one fire), self-trigger skipped,
  pause revocation, inert payload (binding unchanged), restart persistence of
  requested_at, existing kinds unaffected (no events field → identical
  behavior).
- Adjacent: automations, automations-host, automation-task, automation-events.
- Full pinned gate; CI watcher; ledger in same commit.