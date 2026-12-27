# P3 slice 6 — channel credential-failure taxonomy: seam notes

Date: 2026-12-27
Slice: Expanded-journey channel foundation, first piece. Owner direction (Mike,
2026-12-27): "credential failure should be handled gracefully based on the
issue." Confirmed as the start of the channel-foundation work (option a).

## User outcome

When a channel's credential is wrong, expired, rotated, missing, or the server is
unreachable, Inferint tells the owner *what kind of problem it is and what to do
about it* — instead of one flat error string where a bad password, an expired
OAuth token, and a dead network all look identical. Delivery and chat turns stay
alive: a credential failure is reported as data, never a crash.

## Current state (mapped from code, not guessed)

- `channels/service.cjs` `connect()`: throws raw strings — "Channel credential
  missing; store it in the vault under alias …", adapter-start errors propagate.
- `deliver()`: throws "Channel credential rotated; reconnect before delivering"
  on fingerprint mismatch; "Channel is not connected" otherwise.
- `channels/email.cjs`: `start()` throws "Email credential missing/needs …";
  IMAP/SMTP throw "IMAP login rejected", "IMAP XOAUTH2 rejected", timeouts.
- Net: descriptive but unclassified. No recovery guidance. No structured state.

## Design: classify, don't just throw

Add `channels/credential-errors.cjs` exporting `classifyChannelFailure(error)`,
mapping a thrown error to `{ kind, recovery }`. Kinds (the "issue"):

- `missing` — no vault credential for the alias.
  recovery: store it (Channels → Add channel → Credential).
- `malformed` — credential JSON invalid / missing required fields.
  recovery: expected shape `{host, user, pass|oauth2}` (never echo the secret).
- `rotated` — vault fingerprint changed since connect.
  recovery: reconnect this channel.
- `auth-rejected` — provider rejected login/token (bad app password, revoked).
  recovery: check the app password, or re-authorize.
- `token-expired` — OAuth2 token expired.
  recovery: re-authorize the account.
- `network` — timeout / connection refused / DNS.
  recovery: check host/port + connectivity, then reconnect.
- `unavailable` — adapter missing / platform mismatch / disabled / gate off.
  recovery: the specific reason (already honest).

Classification is message/pattern based against the adapters' real throws (the
strings above), plus an explicit `kind` tag adapters may attach. Unknown →
`unknown` with the raw message preserved (honest fallback, never fabricated).

## Wiring

- `connect()`/`deliver()` wrap adapter/vault errors: classify, then set channel
  state `{ phase:'error', failure:{ kind, message, recovery } }` and rethrow a
  structured error carrying `kind` + `recovery`. The chat/channel turn is not
  crashed — the failure is reported (same honesty rule as `respondToChat`).
- `view(id)` exposes `failure` (kind + recovery, never the secret).
- Renderer channels panel shows the failure kind + recovery line on the card.

## Honesty / security invariants (unchanged)

- The secret never leaves the vault; classification never echoes credential
  values — only the kind + a fixed recovery hint.
- Recovery guidance is actionable and true; no fake "retry fixed it".
- A credential failure is data, never fatal to a chat turn (matches existing
  `respondToChat` rule).

## Acceptance checks

- Each failure kind classifies from a real adapter throw (fixture per kind).
- `unknown` preserves the raw message (no fabrication).
- No credential value appears in any classified output (secret-leak test).
- connect/deliver failures set structured state and do not crash the turn.
- Renderer shows kind + recovery; gate green with exact delta; CI green.

## Out of scope (this slice)

- Changing WHO receives data (origin-scoping / delivery override — separate).
- Re-authorization flows (token acquisition stays owner-reviewed, per email.cjs).
- Non-credential channel errors (routing, target) — same pattern later if wanted.