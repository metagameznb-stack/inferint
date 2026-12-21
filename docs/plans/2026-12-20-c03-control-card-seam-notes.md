# UA-C03 — Typed durable control cards (desktop + portal) — seam notes

Date: 2026-12-20. Ticket: `docs/plans/unified-agent-ledger.md` UA-C03
(dependencies UA-C02, UA-T02 — both verified-source).

## What exists today (mapped, not re-implemented)

Two native control surfaces already exist; neither is a typed, durable,
portal-shareable payload:

1. **capability-operation-review** — `src/main.cjs:3176` `handle('capability-operation-review')`:
   loads the job via `capabilityControls.client.call('job', p.id)`, guards
   `p.expectedUpdated` against `job.updated` (revision guard), requires a typed
   outcome (`completed|failed|cancelled`) and a verified note (20–4000 chars),
   then shows a native `dialog.showMessageBox` and settles via
   `capabilityControls.reconcile(p)`. Desktop-only; the payload is the raw IPC
   params, not a typed card.
2. **recovery cards** — `src/execution/recovery-service.cjs` persists a recovery
   report (`recovery-report.json`) tracking pending runs and `needs_review`
   pending calls; the renderer (`src/renderer/app.js` `renderRecovery`,
   `recovery-panel.js`) draws them. Desktop renderer only.

The seam matrix (ledger §2) names the gap precisely: "typed durable card
payloads + portal parity". The native dialogs/reports stay the authority; this
ticket adds a typed transport contract, not a new permission authority.

## Stage 1 (this commit) — typed card contract

`src/control/cards.cjs` — a pure, platform-neutral module defining the two
control-card kinds as typed, validated, JSON-serializable (durable) payloads:

- `capability-operation-review`: `{cardId, jobId, feature, expectedUpdated,
  outcome, note}` — mirrors the native review's exact guards (outcome enum,
  note 20–4000, expectedUpdated revision guard).
- `recovery`: `{cardId, chatId, canContinue, pending[]}` — pending entries carry
  `{pendingId, callId, name, kind}`.

`buildCard(kind, data)` validates + freezes; `validateCard(card)` is the same
check for inbound payloads (portal → desktop). Cards are plain JSON, so they
persist through the existing stores (no new memory DB). This is the shared
language the desktop and the portal render from.

Guards deliberately mirror the existing native rules so the contract cannot
drift from the authority:
- outcome ∈ {completed, failed, cancelled}
- note: string, trimmed length 20–4000
- expectedUpdated: required (revision guard preserved)
- feature / chatId / jobId: non-empty strings
- pending[].kind ∈ {checkpoint, capability, task, journal, delivery} (the real
  recovery-service blocker kinds; callId/pendingId optional — see Stage 2a)

## Stage 2 — what landed (and one deliberate non-change)

- **Stage 2a — faithful contract + producer.** Mapped the real recovery surface
  first: `recovery-service.cjs` blockers carry kinds
  `checkpoint/capability/task/journal/delivery` with optional `callId`/`pendingId`.
  Corrected the Stage 1 pending schema to match, and added
  `fromRecoveryReport(report)` — maps a `status()` report to a validated typed
  card. (`test/control-cards.test.cjs` 8/8.)
- **Stage 2b — the exposed source.** `RecoveryService.cards()` (defensive typed
  projection; a malformed report never breaks the source) + additive desktop
  bootstrap `recoveryCards` field (`main.cjs`) alongside `recoveryReports`.
- **Stage 2c — portal parity, pinned.** `remote/projection.cjs` `bootstrap()`
  spreads the entire desktop state (`{...metadata(state)}`), so `recoveryCards`
  already reaches the portal. Pinned by an anti-drift test in
  `test/chat-view.test.cjs` (projection carries the typed source unchanged).

**Deliberate non-change — desktop recovery renderer.** `InferintRecovery.render`
consumes the FULL report (`restored`, `source`, `context`, `interrupted`,
`workspace`, `reportWarning`, `blockers`). The typed card is a deliberate SUBSET
(canContinue + pending ops). Rewiring the working desktop renderer onto the card
would DROP those fields — a regression, not parity. The desktop correctly keeps
using the rich report; the typed card is the shared control-card payload for the
portal/lightweight consumers, not a replacement for the desktop recovery view.

## Remaining (needs a live environment)

- Portal web-app rendering of recovery cards from the typed source.
- Native desktop + portal qualification — source tests are not equivalent to
  installed/native interaction (spec constraint).

## Tests

`test/control-cards.test.cjs` — kind discrimination, field typing, the exact
native guards (outcome enum, note bounds, expectedUpdated required), pending
kind enum, freeze/immutability, and JSON round-trip durability.