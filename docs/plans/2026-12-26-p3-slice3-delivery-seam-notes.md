# P3 slice 3 — delivery-to-target: seam notes

Date: 2026-12-26
Slice: Expanded-journey P3 (deep research pipeline), slice 3 of 4.
Owner ruling (Mike, 2026-12-26): proceed with delivery-to-target **as long as
email can be a valid delivery channel**. This slice discharges that condition
with an end-to-end test through the exact production seam (see Acceptance).

## User outcome

A scheduled `report` automation whose definition carries a reviewed delivery
channel routes its completed report text to **that one channel** (e.g. an email
recipient, a Telegram/Discord/Slack/Matrix/IRC chat) after the fire settles in
the Automations inbox. Delivery is additive to automation custody: the sealed
inbox output and the dated archive remain the authority; a delivery outage is
data, never fatal to the settled fire and never replayed.

## Seams touched (all additive)

1. `src/automations/definition.cjs` — optional `delivery: { channelId }` field.
   - Added `"delivery"` to the `exact()` key list (additive; absent key leaves
     the sealed definition byte-identical to the legacy shape).
   - Validation: report-kind only; `channelId` must be a uuid; exact keys.
   - Only set on the validated object when present → legacy reduction holds.
2. `src/automations/service.cjs` — `Automations` gains an optional
   `deliverReport` seam (constructor param, default `null`).
   - In `run()`, after `automationFinish` succeeds, a best-effort leg fires when
     `(outcome.state || "completed") === "completed"` AND `kind === "report"`
     AND `definition.delivery` AND the seam is wired. Wrapped in its own
     try/catch so a delivery failure can never reach the outer catch (which
     would try to re-finish an already-settled fire).
3. `src/automations/desktop.cjs` — `register()` passes `deliverReport` through
   to the `Automations` service (default `null`).
4. `src/main.cjs` — wires `deliverReport` to `channelsDesktop.service.deliver`
   with the object-form payload `{ text, subject }` and journals the outcome
   (`automation.channel-delivery`) via the existing `audit()` redaction path.
   When `channelsDesktop` is null (no vault) it reports `delivered:false`
   honestly rather than throwing into the fire.
5. `src/renderer/automations.js` — a "Deliver report to" select in the schedule
   form (report-kind only, desktop-only), populated from `channels-list`; the
   choice flows into `definition()`; `fill()` restores it and surfaces an honest
   note when a stored channel is no longer configured; the review preview states
   the delivery. No `ui-help.js` entry → navigation-audit counts unchanged.

## Privacy rule (the reason this slice is sensitive)

Journey/report outbound legs are **origin-scoped**: delivery goes only through
the single explicitly chosen channel. It is never fanned out to every channel
bound to a conversation. The negative test proves this: one conversation bound
to two channels, delivery targeted at channel A → channel B's adapter receives
nothing. This mirrors the standing rule that a scope-less "report to all bound
channels" primitive may exist but the production caller must pass the recorded
/ chosen origin.

## Payload contract (defect found + fixed alongside)

Real channel adapters (telegram/discord/slack/matrix/irc/email) all read the
**object form** `payload.text` (email also `payload.subject`). A bare string
payload arrives as `payload.text === undefined` → real adapters throw "Empty
message". Verified by probe: `respondToChat(chatId, 'the real answer', id)`
through a real-shaped adapter returned `delivered:false, reason:'Empty message'`.

`src/channels/journey.cjs#respond` was the only production caller passing a
bare string (confirmed: sole `respondToChat` caller). Fixed to pass
`{ text: answer }`. This is a separate, independently revertable commit. The
report-delivery leg passes `{ text, subject: title }` from the start.

## Honesty / restart rules

- Best-effort: delivery failure (disconnected, rotated credential, no target,
  unavailable channels) is journalled as `delivered:false` with a reason and
  never affects fire settlement or the inbox authority.
- Nothing in flight is replayed across restart (same posture as channels and
  the journey leg). A fire settled while the app is down loses its delivery —
  a documented loss, consistent with the existing restart-honesty contract.
- `deliverReport` absent (not wired) → the leg is skipped; production always
  wires it (main.cjs), so a job with a delivery target still gets an honest
  `delivered:false` receipt when channels are unavailable.

## Known limitation

The service leg awaits the seam inside `run()`. Adapter I/O bounds are the
adapters' responsibility (the journey leg remains fire-and-forget because chat
turns are latency-sensitive; automation fires are batch work). A pathological
hang in a channel adapter could delay the next scheduler tick; tracked as a
follow-up candidate, not built here.

## Acceptance checks

- Definition: `delivery` accepted for report+uuid; rejected for non-uuid,
  extra keys, and non-report kinds; absent → legacy shape byte-identical.
- Service leg: completed report with delivery → seam called once with
  `{jobId, fireId, channelId, title, text}`; non-completed / no-delivery →
  not called; a throwing seam never breaks settlement.
- Negative fan-out (privacy): two channels on one conversation, deliver to A →
  B receives nothing.
- Email validity (owner condition): real email adapter + mock SMTP through
  `service.deliver` → SMTP conversation carries the recipient, subject and
  report body.
- Journey regression: `journey.respond` + a real-shaped adapter (reads
  `payload.text`, throws on empty) delivers successfully.
- Full pinned gate (node v24.14.0, `TMPDIR=/tmp`) with exact delta; CI green.