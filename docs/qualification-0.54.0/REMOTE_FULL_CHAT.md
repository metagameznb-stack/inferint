# Full remote chat workspace: source acceptance

Date: 2026-12-01. Branch: `codex/alpha-0.54.0`. Parent commit:
`2e391e46eb105cc73f12304d7ad276bd928e6c27`.
Unshipped source 0.54.0; installed production remains 0.50.0. M4 has not started.
This expands the [earlier restricted portal](AVAILABILITY_REMOTE.md) in response
to the request to use the primary model and all normal chat workflows remotely.
See the [user-facing setup and workflow guide](../AVAILABILITY_AND_REMOTE_CHAT.md).

## Implementation

The full portal serves the existing renderer through a browser transport and
invokes the existing main-process action handlers. There is no second coding,
speech, vision or chat implementation to keep in sync. The concrete chat action
catalog includes the shipped workflow families, while startup, tunnel,
backup/deployment and installer administration remain local. Native IPC still
requires its original sender validation; browser dispatch has separate
session/origin/CSRF/catalog checks and retains the same downstream guards.

A version-2 full-chat grant explicitly shares desktop conversations, task state,
chat controls and enabled tools. This is shared owner access, not tenant
isolation. A new login revokes the previous full browser. Version-1 grants retain
their restricted text-only page, selected models and separate portal history;
upgrading requires a different password and renewed native exposure review.

Primary model selection is durable and shared from the desktop. Browser chat,
voice replies and coding use that primary selection; specialized speech,
embedding and vision services retain their normal configured routes. Unsupported
or disabled capabilities do not become available simply by opening the portal.

Browser-native file pickers stream uploads to bounded private staging. Native
chat importers persist attachments. Export/save operations return session-bound
expiring download tickets, generated tool files are scoped to the output folder,
and coding downloads use the approved workspace policy. Raw host paths are not
download endpoints. Native chat confirmations become browser/session-bound
prompts through asynchronous ownership context, including background coding.
No answer is inferred from a disconnect, timeout or retry.

Speech audio, camera requests and workflow events use authenticated SSE. Chat
state/delta traffic becomes coalesced snapshot refreshes to avoid duplicated
streamed text. Browser microphone/camera permissions and explicit screen sharing
feed the existing media components. Native host-window/managed-browser co-work
and sampled visiting-browser screen input are labelled separately. A visiting
browser cannot control arbitrary applications on its own PC without a native
agent. Host browser CAPTCHA/login interaction is still subject to the existing
handoff/access limitations; forwarding an independently interactive host browser
session through this portal is not qualified here.

Semantic RPC receipts persist before dispatch. Duplicate IDs do not execute a
second time, stale requests are rejected, restart makes unfinished receipts
uncertain, and an explicit evidence-backed review records an observation without
replaying effects. The protected runtime keeps its own authority and recovery
gates. Read-only polling does not renew inactivity; media resources have ownership
and disconnect cleanup so a stale browser cannot stop later desktop-owned work.

## Verification

| Check | Result and scope |
| --- | --- |
| Full regression | 1,233 passed, 0 failed/cancelled/skipped; 258,506.84 ms |
| Final focused checks | 73 passed, 0 failed/cancelled/skipped; 25,063.61 ms; 72 overlap the regression, one adds media-event transport |
| Full browser journey | Real Chromium login/shared renderer, primary propagation, streamed upload, durable native attachment, enabled file tool, verified downloaded bytes, browser approval, protected coding write and actual approved Node check; four scripted model requests |
| Restart | Durable attachment/completed task restored with zero inference replay; primary retained; shared chat visible |
| Layout | Desktop chat width and reachable Send checked; 390-pixel browser resize checked for horizontal overflow and reachable Send; desktop/restart/mobile screenshots inspected |
| Legacy compatibility | Restricted browser chat/runtime/revocation and restart/disable journeys passed; one scripted model request initially and zero after restart |
| Media transport | Real authenticated HTTP event stream preserves audio chunks/camera requests, forwards frame RPCs and replaces deltas with refresh hints; existing camera/composer/voice/runtime tests pass |
| Static checks | JavaScript syntax and Git whitespace checks passed |

The regression preceded the final event fixture, staging-reservation guard and
layout refinements; final focused checks and source-app journeys cover those
changes. The unit tests also cover grant separation/new-password upgrade,
authenticated assets, excluded admin actions, durable request deduplication,
interrupted receipts, browser-versus-native confirmations, session-bound files,
validation messages, inactivity and local takeover ownership.

The app journeys use real storage, HTTP/SSE, native importer/output tools and the
protected executor. Model replies and Tailscale mutation/readback are fixtures.
The isolated test browser treats a trustworthy loopback origin as the public
HTTPS-termination surrogate; it does not weaken a deployed portal. No actual
Internet Funnel, Tailscale account setup, startup policy or production profile is
changed. Live STT/TTS/vision inference quality and real remote-device permissions
are not established by these fixture results.

Repeat checks from the repository root:

```powershell
node --test --test-concurrency=4 --test-timeout=120000 test/*.test.cjs
node --test --test-concurrency=4 test/remote-full.test.cjs test/remote-portal.test.cjs test/availability-desktop.test.cjs test/runtime-chat.test.cjs test/camera.test.cjs test/composer-capture.test.cjs test/composer-renderer.test.cjs test/universal-composer.test.cjs
node scripts/check-remote-full.cjs
node scripts/check-availability.cjs
```

Run source-app journeys separately from HTTP model-fixture suites: automatic
local discovery can otherwise contact unrelated test listeners. The journeys
create marked disposable profiles under `.cache`, refuse packaged-app execution
and never point at the installed profile. Private profiles/logs/screenshots stay
ignored. Sanitized receipts and SHA-256 evidence are recorded in
[results.json → fullRemoteChat](results.json); older evidence objects are retained.

## Remaining release gates

- Exercise configured STT/TTS, conversational audio, image/video inference and
  camera/screen permissions from independent desktop/mobile browsers over HTTPS.
- Qualify real Internet Funnel latency/bandwidth, interrupted transfers and browser
  background/sleep/reconnect behavior on another computer. Model/resource limits
  and browser screen/audio features still vary by host and visiting platform.
- Test real website login/challenge handoff where a host browser needs human
  interaction; this implementation does not promise every such page is remotely
  interactive through the portal.
- Build and qualify a fresh expanded-alpha installer after review. The immutable
  `v0.54.0-alpha.1-source` tag is unchanged, and no `dist-0.54.0` was built.

Production `desktop-data/state.json` remains SHA-256
`9cfa0e039458d4d3e9852a6f678d14ce0c3196211f4add98ecb7e324070def30`.
No production update, GitHub push or public-tunnel publication was performed.

## Upstream documentation checked

The implementation reuses native browser permissions rather than adding a remote
agent. The [W3C Screen Capture working draft](https://www.w3.org/TR/screen-capture/)
describes user activation and fresh selection for display capture. Tailscale's
[Funnel documentation](https://tailscale.com/docs/features/tailscale-funnel) and
[CLI reference](https://tailscale.com/docs/reference/tailscale-cli/funnel) describe
public HTTPS and background tunnel behavior. Its [pricing page](https://tailscale.com/pricing)
limits the free Personal plan to non-commercial use. A tunnel does not keep a
signed-out/sleeping host or stopped inference service available.
