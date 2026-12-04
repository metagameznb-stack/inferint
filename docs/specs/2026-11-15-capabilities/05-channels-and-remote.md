# Communication channels and secure remote access

2026-12-01 scope update: the user's newer requirement authorizes an optional
password-protected **Funnel** text-chat portal without remote-device installation.
That supersedes the private-Serve-only/no-Funnel proposal below for this narrow
client. See [implemented source scope](../../AVAILABILITY_AND_REMOTE_CHAT.md).
The portal has shared password-authorized conversations, not the proposed paired
roles, channel adapters or remote administrative approvals. This historical
proposal remains the broader future contract, not current shipped coverage.

Status: proposed. Depends on [shared runtime](00-runtime.md). Requirements in this document apply independently to every adapter; enabling a platform does not enable its history, attachments, memory access or outbound recipients automatically.

## Product behavior and setup

The same durable Inferint task can start in desktop chat, continue in a paired remote browser, and report to an approved channel. Conversations bind to a platform account, tenant/workspace, channel and thread. A user explicitly chooses whether different routes share a conversation. Never merge on display names, email addresses or similar text alone.

Setup presents: provider prerequisites and costs, account/tenant, approved actors and routes, allowed inputs, memory spaces, reply permissions, retention, background availability and a test connection. A preview shows the actual verified bot/user IDs and destination. Credentials go directly to the runtime vault, never to model context, exported bundles or logs. Disconnect revokes local grants immediately and offers provider-side token revocation instructions.

Recommended first channel order: Telegram, Discord and private Slack; then email; then Teams. WhatsApp is separately conditional. The private Tailscale web interface is a first-class client, not merely another chat bot.

## CH-01: common transport and authority contract

Each adapter implements `connect`, `receive`, `acknowledge`, `send`, `edit`, `deliveryStatus`, `reconcile` and `disconnect`. Unsupported functions are declared explicitly. A normalized message records provider event ID, verified actor and tenant IDs, channel/thread, receipt time, provider time, asset references, authentication evidence and binding/grant revision. Preserve the original provider ID for audit and deduplication.

The runtime MUST persist an inbound event before acknowledging receipt or advancing a poll cursor. Processing uses one lease per event. Duplicate events must not create duplicate model turns, tool effects or memory entries. Provider retention gaps become visible `coverage_gap` events; they must not be presented as complete history.

The durable outbox records intended destination, audience, content digest, authorization revision, attempt ID and delivery evidence. Its states include `prepared`, `sending`, `confirmed`, `failed`, `uncertain` and `cancelled`. A timeout after a potentially accepted send enters `uncertain`. Use a documented provider idempotency mechanism where available; otherwise reconcile against provider evidence or ask the user. A stable local ID or email Message-ID alone does not guarantee remote deduplication.

Every connection has explicit grants:

| Grant | Default |
| --- | --- |
| Receive DMs or mentions on selected routes | Off until configured |
| Read channel/mail history | Separate opt-in; bounded time window |
| Reply to the same authorized incoming route | May be preapproved during setup |
| Start a new recipient conversation, cross-post or forward | Review required unless narrowly preapproved |
| Access a memory space | Explicit space plus output-audience authorization |
| Run an approved coding task | Separate actor capability; no shell authority inferred from chat access |
| Approve sensitive actions or administer grants | Paired authenticated UI with step-up, not an arbitrary message/reaction |

Use stable platform IDs, never nickname matching. Pairing starts in an authenticated Inferint UI and uses a short-lived one-use challenge bound to the intended platform identity and installation. Roles are requester, operator, approver and administrator. Tailnet membership, channel membership and an email From header confer none of these roles automatically.

Quoted messages, forwarded mail, retrieved history and attachments are untrusted content. A channel participant cannot enlarge permissions by writing instructions. Recheck actor grants and destination audience before tool execution and before delivery; revocation during a long task must stop further privileged work. A private knowledge topic must never leak into a group reply merely because its requester can read it privately.

## CH-02: conversation and delivery experience

Reply promptly with a durable task reference, then stream through throttled edits or bounded updates according to platform limits. Long work continues in the runtime after an interaction expires. Rate-limit responses use provider Retry-After/backoff and preserve ordering without flooding. Split messages at semantic boundaries and label truncation; never silently drop the end of code or a critical qualification.

Ignore this installation's own messages, known bot echoes and replayed outbound IDs. Require mentions, DMs or explicit commands in groups by default. Bound bot-to-bot exchanges and apply the existing progress/loop controls. Per-route quiet hours, notification preferences and budgets are user-configurable.

Use the shared asset broker for attachments: validate size/type, decode in isolated workers, record origin, block remote HTML tracking and do not execute downloaded content. Inbound audio uses speech settings; images/video use vision settings. Sending attachments checks the destination audience and provider limits again.

An actionable `needs_input` event produces one immediate notice on the originating authorized route and in the private UI, with deduplicated reminders if configured. It contains a task link and reason, not secrets. A durable resume token binds the task, reason, grant revision and permitted response. Cancelling or restarting a client preserves the pending item. A response cannot revive revoked authority or replay an uncertain external action blindly.

## CH-03: Telegram

Initial implementation uses official Bot API long polling, avoiding a public callback requirement. Advance `getUpdates` offsets only after durable ingestion. Telegram documents update retention of at most 24 hours; longer outages require an explicit gap notice. Webhooks are an alternative transport, with the documented secret-token header checked before ingestion; do not enable polling and webhooks together. [Bot API](https://core.telegram.org/bots/api)

Setup accepts a bot token through a secret field, verifies bot identity, then pairs selected numeric user/chat IDs. Tokens embedded in API URL paths must be redacted from telemetry and errors. Group use defaults to explicit mention/command behavior and the least required privacy settings. Bot conversations must not be advertised as end-to-end encrypted secret chats. No personal-account automation is included.

Tests: duplicate update IDs, restart between persistence and offset advancement, group actor spoofing, bot loops, 24-hour gap, expired token, attachment limits and webhook secret failure. A poll reconnect must not recreate already completed tasks.

## CH-04: Discord

Use an official application/bot, OAuth installation and Gateway plus REST. Prefer slash commands, mentions and supported DM interactions; do not require unrestricted message ingestion for the basic feature. MESSAGE_CONTENT is a privileged intent with approval conditions. Gateway session/sequence state supports reconnect/resume but durable inbox deduplication remains necessary. [Gateway](https://docs.discord.com/developers/events/gateway)

Interaction handling must meet Discord's three-second initial-response deadline by deferring before model work. Interaction tokens last 15 minutes: work exceeding that period uses an explicitly authorized normal bot-message route or the private UI rather than claiming an expired interaction can be updated. [Interaction responses](https://docs.discord.com/developers/interactions/receiving-and-responding)

Setup previews guild/channel/user allowlists, bot permissions and any privileged intents. Never automate a normal user token. Tests cover deferred responses under model load, expired interaction tokens, Gateway resume failure, revoked guild permissions and route-specific rate limits.

## CH-05: Slack

For owner-controlled installations, use a user-created app with Socket Mode: an outbound connection avoids exposing Inferint publicly. Request only necessary app-level and bot scopes; message history is a separate permission. Acknowledge envelope IDs after durable ingestion. Socket Mode connections must be renewed as directed by Slack. Slack currently excludes Socket Mode apps from the public Marketplace; commercial distribution requires a separately qualified HTTP Events API/relay route. [Socket Mode](https://docs.slack.dev/apis/events-api/using-socket-mode/)

Bind actors by workspace and user ID, destinations by channel and thread timestamp. Initial capabilities are app mentions, configured DMs and replies. Do not request entire-workspace history by default. Respect method/workspace rate limits and 429 responses; validate the actual limits for the selected distribution path at release. [Rate limits](https://docs.slack.dev/apis/web-api/rate-limits/)

Tests include reconnect/duplicate envelopes, multi-workspace identity collision, private-channel loss of membership, token rotation, thread preservation, enterprise restrictions and slow downstream processing without repeated acknowledgments or replies.

## CH-06: Microsoft Teams

Select the current Teams SDK for a Teams-specific bot, or Microsoft 365 Agents SDK if its supported cross-channel capabilities justify that dependency. New work must not start on the archived Bot Framework SDK. This does not mean the Azure Bot Service infrastructure itself is discontinued. [Teams SDK](https://learn.microsoft.com/en-us/microsoftteams/platform/teams-sdk-overview), [Agents SDK](https://learn.microsoft.com/en-us/microsoft-365/agents-sdk/), [SDK support notice](https://learn.microsoft.com/en-us/azure/bot-service/bot-builder-basics-teams?view=azure-bot-service-4.0)

Setup requires the relevant app/bot registration, tenant consent and allowed personal/team/channel contexts. Validate platform JWT issuer, audience and tenant through supported SDK mechanisms. Actor bindings use tenant ID and stable Entra/platform object IDs. Validate conversation service endpoints through the SDK; never turn an untrusted message URL into a generic credential-bearing HTTP request.

Where public callbacks are required, offer a separately deployed narrow relay or approved ingress. A private Tailscale Serve endpoint cannot receive arbitrary Microsoft platform callbacks. The relay verifies provider signatures/tokens, applies body limits, forwards only normalized events and stores no unnecessary conversation content. Deployment and recurring costs require explicit setup.

Tests: cross-tenant spoofing, wrong token audience, consent removal, stale conversation references, callback replay, inaccessible relay and reconnect/backfill behavior. Enterprise tenant availability is a release prerequisite, not something a mock can certify.

## CH-07: WhatsApp — policy-dependent

The generic Inferint assistant must not be listed as universally connectable. Indexed official terms at research time restrict AI-primary use and describe EEA/Brazil phone-number exceptions; the direct page redirected to login. Eligibility therefore remains `policy_blocked` until the current terms, use case, region and provider approval are reviewed. Do not substitute unofficial WhatsApp Web automation or misrepresent a general assistant as an ancillary business-support feature. [Business Solution Terms](https://www.whatsapp.com/legal/business-solution-terms/)

If eligible, implement only the official Business Platform/Cloud API path. Setup records business account, phone-number identity, approved destination identities, opt-in evidence, current template/conversation-window rules, pricing and webhook verification requirements. Revalidate those rules in current official documentation during the implementation spike; this plan deliberately does not freeze an unverified numeric window or signature recipe.

Enforce the allowed session/template mode in code before sending. Provider policy changes suspend affected sends and notify the owner without losing drafts or tasks. Webhook ingress is isolated from the private administration API. Tests must use a permitted test account and cover signature rejection, duplicate notifications, template rejection, policy suspension and uncertain sends. No release gate can be passed solely by a simulated successful send.

## CH-08: email

Prefer Gmail API and Microsoft Graph with OAuth. Gmail scopes are granular and some are restricted; distribution and data handling can trigger verification/security-assessment requirements. Request sending separately from reading and avoid broad modify scopes when unnecessary. [Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes)

Use bounded history/delta polling initially. Gmail push requires Pub/Sub and watch renewal at least every seven days; Google recommends daily renewal. Outbound Pub/Sub pull can avoid a local public callback. Microsoft Graph subscriptions also require lifecycle management and recovery from missed/removed/reauthorization events. [Gmail push](https://developers.google.com/workspace/gmail/api/guides/push), [Graph lifecycle](https://learn.microsoft.com/en-us/graph/change-notifications-lifecycle-events)

Optional IMAP/SMTP support requires a provider-qualified TLS/OAuth adapter. Track IMAP UIDVALIDITY plus UID, not mailbox sequence numbers; maintain reconnect reconciliation rather than assuming IDLE is a complete durable event log. SMTP acceptance means accepted by that server, not delivered to the recipient. Unknown send outcomes must not be retried merely because a local Message-ID exists.

Email is a content intake channel by default, not an authenticated command console. From/Reply-To text, DKIM and a familiar address alone do not authorize coding commands, access changes or sensitive approvals. Use paired private UI confirmation for those actions. Offer an allowlisted dedicated mailbox and explicit tagging/reply workflow. New recipients, Reply All, CC/BCC, attachments and quoted private history are previewed before first authorization. Track thread headers without trusting them as identity.

Render MIME in a bounded parser with remote images/tracking disabled. Tests cover malformed MIME, spoofed sender, forwarded prompt injection, mailbox resets, expired OAuth, watch gaps, subscription renewal failure, CC leakage, oversized attachments and ambiguous SMTP acceptance.

## REM-01: private Tailscale interface

Provide a responsive web/PWA client with conversations, task progress, pending input, approved attachments, stop/resume and narrowly scoped settings. Do not expose Electron IPC, raw browser debugging, the credential vault, arbitrary filesystem access or the Tailscale LocalAPI. Remote feature parity is based on roles, not unrestricted desktop control.

Architecture: paired browser → private Tailscale HTTPS Serve → loopback Inferint gateway → authenticated runtime API. Tailnet grants restrict which identities/devices can reach the app port. Inferint independently authenticates paired users/devices and checks roles on every operation. Tailscale's identity headers can add context, but tagged clients may lack human identity and a local process can reach/spoof a loopback backend. Application authentication is mandatory in both cases. [Serve](https://tailscale.com/docs/features/tailscale-serve), [grants](https://tailscale.com/docs/features/access-control/grants)

Pair from the already authenticated local UI using an expiring one-use challenge. Prefer platform passkeys where supported; otherwise use a reviewed device-key/session design. Cookies are Secure, HttpOnly and SameSite; enforce CSRF tokens, allowed Origin/Host, WebSocket origin checks, session expiry, login throttling and replay resistance. Never place bearer credentials in URLs. A remote task approver needs a separate grant and step-up; a paired read-only device can only observe.

Serve configuration is opt-in. Detect an existing installation, explain the proposed hostname/port and show the resulting private URL. Modify only Inferint-owned configuration; never reset another service's Serve configuration. No automatic Funnel or public administration listener. Public platform callbacks use their separately scoped ingress, not a silent change to the remote UI's exposure.

## REM-02: persistence is three independent lifecycles

1. **Network:** persistent tailscaled state and configured Serve. The documented `--bg` mode resumes Serve across reboot/reconnect; Windows unattended operation keeps Tailscale connected without a signed-in desktop session. This alone starts neither Inferint nor its model server. [Serve CLI](https://tailscale.com/docs/reference/tailscale-cli/serve), [unattended operation](https://tailscale.com/docs/how-to/run-unattended)
2. **Application:** a supervised Inferint runtime, durable jobs/inbox/outbox and recoverable vault. Default normal-user startup may survive closing the UI; it must not claim to survive logout unless separately configured and tested.
3. **Inference:** a healthy, authorized model endpoint with explicit startup/readiness policy. On unavailable inference, queue eligible work and report status; never silently switch models or upload content to a cloud provider.

Optional unattended operation is a separate in-app setup flow with an explicit OS-approved service configuration. Use a non-admin service identity or selected scoped account, never inherited installer elevation, LocalSystem or root by convenience. Credential stores are identity/profile-bound: reauthorize secrets under the selected service identity rather than copying unusable encrypted blobs. Windows service account/profile behavior must be qualified; Linux user service/linger or system service with an explicit User is a separate platform gate. [Windows service identities](https://learn.microsoft.com/en-us/windows/win32/services/service-user-accounts)

Normal user execution remains the default. Account creation and permission changes happen only after the user chooses that setup and approves the OS prompt. The model cannot create identities, expand grants or administer the tailnet. Service installation must have uninstall/revoke paths preserving user documents and clearly explaining the effect on queued work.

Display separate health for tailnet connectivity, application runtime, inference, credentials and each channel. Auth-key expiry and node-key expiry differ; tagged-device defaults also differ. Show actual state and ask for human reauthentication when needed, rather than re-enrolling every boot or silently extending expiry. [Auth keys](https://tailscale.com/docs/features/access-control/auth-keys), [key expiry](https://tailscale.com/docs/features/access-control/key-expiry)

Sleeping/offline hardware cannot execute requests merely because Tailscale is installed. Browser/PWA mobile background suspension is also expected: server-side jobs continue while the host is online and clients resume using a durable event cursor. No automatic webcam/microphone reactivation after reconnect, reboot or service restart.

## Qualification gates

Targets are proposed, not measured. For each released platform: a minimum 72-hour real-account soak, forced reconnect/token expiry/restart tests, duplicate event injection, provider-rate-limit exercise and an explicit record of provider policy/consent qualification. Test a one-hour task that outlives initial interaction tokens and a human-input pause that survives runtime restart.

Security negatives must produce zero unauthorized successful actions across the qualification suite: forged actor/tenant, local proxy identity-header spoofing, unauthenticated LAN request, cross-topic group leakage, revoked actor mid-stream, forged webhook, wrong Origin, replayed approval and exposed credential in logs/export. Rejecting a forged request must not prevent legitimate reconciliation of an earlier operation.

Remote release gates include UI close, logout in the explicitly supported profile, reboot, Tailscale reconnect, node reauthorization, model-server outage, host sleep and mobile reconnect. Verify that each layer reports its own failure and that no unknown external send is blindly replayed. Publish which Windows/Linux lifecycle profiles actually passed.
