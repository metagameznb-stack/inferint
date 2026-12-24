# Channel Adapter Plan — API-first integration steps (item 6)

Research date: 2026-12-24. Every integration below uses the platform's **official
API** — no scraping, no reverse-engineered clients, no unofficial libraries with
platform-ToS risk. Facts verified against current platform docs; re-verify before
relying on a limit in production.

## The shape of the problem

Inferint is local-first: it may run with **no public HTTPS endpoint**. That
decides the transport for each platform:

**Tier 1 — outbound connections (no public URL needed). Build these first:**

| Platform | API | Inbound transport | Credential(s) |
|---|---|---|---|
| Telegram | Bot API | `getUpdates` long-polling (or webhook) | bot token (BotFather) |
| Discord | Bot API | Gateway WebSocket (bot connects OUT) | bot token; privileged intents |
| Slack | Web API + Events | Socket Mode WebSocket (out) | `xapp-` app token + `xoxb-` bot token |
| Email | IMAP/SMTP protocols | IMAP IDLE (outbound connection) | per-provider; OAuth2 increasingly required |

**Tier 2 — needs a public HTTPS endpoint or heavy approval. Build after Tier 1:**

| Platform | API | Inbound transport | Barrier |
|---|---|---|---|
| Teams | Bot Framework / Graph | Bot messaging endpoint (public HTTPS) | Azure bot registration; Graph sends are delegated-permission only |
| WhatsApp | Cloud API (Meta-hosted) | Webhook (public HTTPS) | Meta business verification; template approval; paid per message |

The existing Tessera Funnel could host Tier-2 webhooks, but funnel connections
flap; Tier-2 delivery must tolerate missed/delayed webhooks (retry + reconcile
on reconnect) or run only when a stable endpoint is available.

## Per-platform steps

All adapters plug into the existing framework (`src/channels/`): credentials in
the SecretVault under `channel:<id>` aliases, inbound events routed through the
reviewed `chat-input-add` catalog action (never arbitrary IPC), capability
flags enforced from `capabilities.cjs`, rotation-aware outbound delivery.

### 1. Telegram (simplest — do first)
- **Setup**: create a bot via @BotFather → single bot token. No verification,
  no approval process for personal use.
- **Inbound**: `getUpdates` long-polling loop (timeout-held connections; no
  public URL). Webhook optional later.
- **Outbound**: `sendMessage` / `sendDocument` / `sendPhoto` (50 MB upload cap).
- **Approvals**: inline-keyboard callback buttons (registry: supported).
- **Limits to honor**: ~30 msg/s global, ~1 msg/s per chat; no delivery receipts.
- **Live-verify needs**: one bot token.

### 2. Discord
- **Setup**: Discord Developer Portal → application + bot → bot token.
- **Inbound**: Gateway WebSocket — the bot connects OUT to Discord (identify →
  heartbeat → dispatch). No public URL. `MESSAGE_CONTENT` is a **privileged
  intent**: fine without verification below Discord's 10,000-user threshold
  (changed from the old 100-server rule; yearly re-authorization applies);
  above it, verification + audit required.
- **Outbound**: REST channel messages; attachments 8 MB default (25 MB with
  Boost); per-route rate limits (honor `X-RateLimit-*` headers).
- **Approvals**: message components (buttons) via interactions.
- **Live-verify needs**: one bot token + a test guild.

### 3. Slack
- **Setup**: create a Slack app → bot token scopes (`channels:history`,
  `chat:write`, `files:write`, …) + app-level token with `connections:write`.
- **Inbound**: Socket Mode — Slack delivers events over an outbound WebSocket
  (no public URL). Alternative: Events API HTTP (needs public endpoint).
- **Outbound**: `chat.postMessage`, `files.upload`; per-method rate limits.
- **Approvals**: Block Kit action buttons.
- **Caveats**: free/limited tiers have restricted event scopes; channel events
  need per-channel subscription or user-token scopes. No delivery receipts.
- **Live-verify needs**: one app installed in a test workspace (xapp + xoxb).

### 4. Email — handled differently (protocols, not a bot platform)
Email has no "bot API"; it is IMAP/SMTP plus provider REST APIs where offered.
- **Baseline (works everywhere)**: IMAP IDLE inbound + SMTP outbound, MIME
  attachments. Honest limits (already in the registry): no interactive approval
  controls — replies are plain text; read receipts server-dependent.
- **Auth reality (2025+)**: Google and Microsoft killed "less secure apps" —
  Gmail/Office365 IMAP/SMTP now require **OAuth2 (XOAUTH2)**; app passwords
  remain a fallback only where 2FA + provider policy still allow them. The
  adapter must support an OAuth2 flow with token refresh, stored in the vault
  (`channel:<id>` alias), never on disk in state.
- **Optional enhancement**: Gmail API / Microsoft Graph REST for push
  notifications and richer ops — same OAuth machinery, provider-specific
  endpoints.
- **Live-verify needs**: one mailbox credential (app password where allowed,
  or an OAuth client + refresh token).
- **STATUS (2026-12-24): BUILT** — `src/channels/email.cjs`: hand-rolled
  minimal IMAP4rev1 + SMTP over injectable sockets (no new dependencies),
  AUTH LOGIN + XOAUTH2, persistent inbound cursor (restart-safe, no
  double-routing), MIME text/plain extraction, base64 multipart attachments,
  approvals refused with the documented limit. `test/email.test.cjs` 9/9 with
  fully scripted protocol conversations. Live verification pending one mailbox
  credential. "Give inferint its own email" = provision a mailbox on a
  provider that allows app passwords (Fastmail) or a dedicated Gmail/Office365
  with an OAuth2 token in the vault — the adapter already speaks both.

### 5. Microsoft Teams (heaviest — do last of Tier 2)
- **Reality check (verified 2026)**: Graph chat/channel **send** endpoints are
  delegated-permission only — app-only/service-principal tokens cannot send
  live messages (only migration imports). So there are two real routes:
  - **Bot Framework**: Azure bot registration + public messaging endpoint;
    the bot must be added to each chat/channel. Consumer accounts limited.
  - **Delegated OAuth**: user context with admin-consented Graph permissions
    (`ChatMessage.Send`); messages appear as the user, not a bot.
- **Files**: Graph drive uploads; throttling applies. Approvals: adaptive cards.
- **Live-verify needs**: Azure tenant + bot registration (or a consenting
  work account) + a test team/chat.

### 6. WhatsApp (most gated — do last)
- **Reality check (verified 2026)**: Meta hosts the API exclusively as the
  **Cloud API** (On-Premises is EOL). Requirements: Meta business verification,
  a WhatsApp Business account, a phone number, and **pre-approved message
  templates** for anything outside the 24-hour customer-service window.
  Since 2026-10-01, in-window replies are paid beyond 1,000 free/month/number.
- **Inbound**: webhook only — needs a stable public HTTPS endpoint; missed
  webhooks must be reconciled (no polling fallback exists).
- **Approvals**: template buttons only (limited); sent messages cannot be
  edited; read receipts available via flag (registry: the only platform with
  receipts).
- **Live-verify needs**: verified Meta business + approved number + templates.

## Build order (recommended)

1. **Telegram** — single token, zero approval friction, proves the framework
   end-to-end (inbound routing, outbound, approvals, rate limits). ✅ built
2. **Discord** — proves Gateway WebSocket + privileged-intent handling. ✅ built
3. **Slack** — proves Socket Mode + dual-token auth. ✅ built
4. **Email** — proves protocol-based integration + OAuth2 vault machinery
   (the machinery also serves future provider-API integrations). ✅ built
5. **Teams** — needs Azure tenant decisions from the owner; delegated vs bot
   identity is a product choice.
6. **WhatsApp** — needs business verification + paid plan decisions from the owner.

## Additional platforms researched (2026-12-24)

Mike asked for other platforms that would make sense to connect. Researched
against the same rules: official API only, outbound connection preferred (no
public endpoint), no corporate gate for a small alpha.

### Matrix — BUILT 2026-12-24 (`src/channels/matrix.cjs`)
Open standard (spec.matrix.org), federated. A bot is a normal account on any
homeserver (Synapse/Dendrite/Conduit, or matrix.org) talking the Client-Server
API: inbound is `GET /_matrix/client/v3/sync` long-poll with a persisted
`next_batch` cursor — same shape as Telegram polling, no public endpoint, no
approval gate. Outbound is `PUT /rooms/{id}/send/m.room.message/{txnId}`.
Proven guardrails (all tested): drop first-sync history (never replay months
of backlog), room-scope filter (only answer the configured room), self-loop
guard (filter `sender === self`), txnId stable across 429 retries (spec
idempotency — a landed first attempt cannot duplicate). Documented limit:
E2EE rooms need the full crypto stack — plaintext rooms only; `m.room.encrypted`
events are skipped, never faked. Application services (push, no rate limits)
are the self-hosted scale-up path. Live-verify needs: one homeserver account
+ access token + a test room.

### Mattermost — Tier 1, only if a server exists
Self-hosted team chat. Bot account + token; inbound is the WebSocket
`/api/v4/websocket` (we connect OUT — no public endpoint), outbound is REST
`POST /api/v4/posts`. Interactive buttons require the *server* to reach an
integration URL, so approvals ride numbered-reply text instead (like the
registry's Slack note). Live-verify needs: one Mattermost server + bot token.

### IRC — cheap Tier 1 add — BUILT 2026-12-24
Outbound TCP, zero gatekeeping, no token bureaucracy. Niche for a human
audience but trivial to add and useful for logs/bots. No approvals beyond
text. Built as `src/channels/irc.cjs` (hand-rolled RFC 1459/2812 over an
injectable socket, no deps): registration handshake (NICK/USER → 001 →
NickServ IDENTIFY when a password is given → JOIN target → 366), PING/PONG
keepalive, bounded nick-collision retries (433), bounded KICK rejoins (2 per
connection generation — a 366 reset would loop forever), echo/CTCP/NOTICE
guards, serialized flood-aware sends. Documented limits enforced via the
registry (files/approvals/edit/receipts all false): IRC has no server-side
mailbox, so messages sent while disconnected are LOST — no cursor can recover
them; CTCP/DCC not implemented. `test/channels-irc.test.cjs` 11/11. Live
verification pending one network account + channel.

### Google Chat — Tier 2
Google API surface: OAuth client + push/HTTPS endpoint or long-poll; heavier
gate than Matrix/Mattermost for marginal alpha value. Defer.

Not worth it for the alpha: Facebook/X/Threads/Instagram (paid tiers, business
verification, page-scoped Graph — already documented in the registry as gated).

Each adapter's "done" = framework integration + capability-honest errors +
live verification against the real platform API with a real (test) credential,
recorded as evidence. No adapter publishes without owner approval.