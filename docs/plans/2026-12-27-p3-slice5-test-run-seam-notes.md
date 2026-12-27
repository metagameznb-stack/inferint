# P3 slice 5 — pre-activation test run: seam notes

Date: 2026-12-27
Slice: Expanded-journey P3 (deep research pipeline), final remainder — the
"verified with a test run before activation" capstone. Owner ruling (Mike,
2026-12-27): a TRUE pre-approval test run — run the pipeline once from a draft
definition to verify the report before approving the schedule. Scoped as its own
careful slice because it touches the execute/approval machinery.

## User outcome

While creating/reviewing a `report` schedule, the owner can **test-run the
pipeline once before approving**: execute the research prompt through the real
model + tools + scope, get the actual report back, and decide whether to approve
the recurring schedule. No job is created, nothing is scheduled, archived, or
delivered by a test run.

## The custody constraint (why this needs care)

The real fire path enforces scope/budget through `guard`/`charge` (main.cjs),
which BOTH require `this.active` — a real in-flight fire — and `guard` also calls
`automationValid` against a real fire id/lease. A pre-approval test run has no
fire, so it MUST NOT carry the `automation` send-config (guard would throw
"Scheduled run requires its original active approval").

## Design: reuse `execute`, don't modify it

`host.execute(fire, { signal, check, config, setChat })` already takes `check`,
`config`, and `setChat` as injected parameters. The test run reuses the REAL
execute path (chat creation + scope setup + model send) with a test harness:

- Transient fire `{ id: <uuid>, jobId: null, definition, binding }` — binding
  comes from `inspect(definition)` (same as preview), so the test exercises the
  real model/tool/recall/memory scope.
- `config = undefined` → execute passes `automation: undefined` to send →
  guard/charge never fire. This is the key seam: no custody, no budget accounting.
- Test `check` = `signal.throwIfAborted()` only (no `automationValid` — there is
  no fire to validate).
- Test `setChat` records the result chat id (no `automationStarted` RPC).
- Timeout from `definition.limits.minutes` (same shape as run()).

`execute` is NOT modified — it is called with test parameters. Additive only.

## Service + IPC

- `Automations.testRun(definition)`: reject non-report kinds; reject if
  `this.active` (a scheduled fire is in flight); `inspect` the definition; run
  execute under the test harness; return `{ state, text, chatId, truncated }`.
- IPC `automations-test-run` (same handle mechanism/scope as preview/create).
- Renderer: a "Test run this now" control for report kind, before approval;
  loading state, then the report text + a link to the result conversation.

## Documented limitations (honest, not hidden)

- No budget accounting: a test run is a supervised one-off and uses the model's
  default round limit rather than the definition's `maxRounds`/`tokenBudget`,
  because budget enforcement requires an active fire. The definition's limits are
  still enforced once the schedule is approved and runs for real.
- The result conversation is persisted and marked `automationRun` (exactly as a
  real run's), titled "Scheduled: …". A test run therefore leaves a real,
  reviewable conversation behind — intentional, so the owner can inspect it.
- The test `check` skips fire-custody validation by design (there is no fire).
  Scope is still validated up front via `inspect` (the binding hash), so a test
  run cannot execute with a stale/changed model or tool scope.

## Privacy / restart

Local, owner-initiated, supervised. No credentials, no network beyond the model.
No new restart-honesty surface: a test run is synchronous from the owner's
click; nothing is queued or replayed.

## Acceptance checks

- testRun reuses execute (mock execute in the fixture): correct transient-fire
  shape, config omitted, test check/setChat used; result returned with chatId.
- Non-report kind rejected; concurrent active fire rejected.
- No job created / nothing scheduled by a test run (records unchanged).
- Renderer control present for report kind; gate green with exact delta; CI green.