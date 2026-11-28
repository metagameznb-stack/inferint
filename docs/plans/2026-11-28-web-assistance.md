# Automatic browser assistance and research continuation

Owner request: hand a blocked research page to the user, detect completion and
continue the original research conversation. This increment builds on the normal
Chrome/Edge page-share helper and the existing encrypted research jobs.

## Research and choice

Chrome's [activeTab permission](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)
provides temporary access after the user invokes the extension. It remains valid
through same-origin navigation, and is revoked on navigation to another origin or
tab closure. [Scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting)
can inject a fixed isolated-world reader under that grant. This permits a
per-request Watch click without adding all-site or cookie permissions.

[Session storage](https://developer.chrome.com/docs/extensions/reference/api/storage)
keeps pairing/watch metadata out of durable sync storage. The MV3 background
worker restores that metadata after suspension; the page observer, bounded timer
and tab events drive progress. [Navigation events](https://developer.chrome.com/docs/extensions/reference/api/webNavigation)
describe browser navigation timing, but navigation completion alone cannot prove
an article is available. This implementation uses existing tab events and stable
readable content, avoiding an additional webNavigation permission.

[Playwright authentication](https://playwright.dev/docs/auth) is an alternative
for a separately managed browser context. Such a context needs its own login,
protected state and lifecycle. Reusing the user's existing browser avoids copying
credentials or moving solved pages to another HTTP client. Cloudflare documents
[challenge loops and browser/session requirements](https://developers.cloudflare.com/cloudflare-challenges/troubleshooting/challenge-solve-issues/);
a successful navigation or isolated HTTP status does not establish clearance.
Site access remains conditional; this feature does not solve a CAPTCHA.

## Shipped implementation in the 0.39.0 candidate

1. A blocked page remains a durable handoff under its existing job, conversation,
   turn, authority and budget. The user opens it normally and clicks **Watch this
   page and resume** in the paired helper.
2. The host issues a 15-minute, single-use watch token for the exact HTTPS origin,
   path and query. Up to four tabs can be watched. Grant metadata lives in the
   encrypted runtime job; browser pairing/watch tokens stay in extension session
   storage and the local helper process, outside page DOM and model context.
3. A fixed isolated reader observes that page. Known challenge/login states,
   loading and insufficient text keep it waiting. Readable text must remain stable
   for one second before one bounded candidate is sent. No form values, cookies or
   credentials are extracted. Capture remains bounded by existing evidence limits.
4. The host revalidates URL, DNS, live authority, expiry and page classification.
   An accepted automatic capture is session-only. Challenge pages are rejected
   without creating evidence or repeatedly invoking the model.
5. Once pending pages are supplied and the original conversation is idle, the host
   checks its original turn/task, model, endpoint, mode and credential identity.
   A runtime claim consumes the continuation once. Ordinary Chat and browser-blocked
   Coding tasks reuse their existing execution and recovery paths. Host continuation
   messages are marked separately from the user's original request.
6. Revocation, changed context, cancellation or expiry stops automatic continuation
   and leaves explicit manual research controls. Local heartbeat checks observe
   revocation without fetching the website. A cross-origin login disarms the tab;
   the user clicks Watch again on return. Same-site reloads and SPA returns reattach.

Runtime restart reopens a pending page when its session-only captured evidence is
lost. Consumed continuation claims are never automatically replayed after a crash;
uncertain conversation execution uses the existing recovery flow. Preview jobs
without an unchanged waiting conversation save evidence for explicit review rather
than silently starting a new task.

## Acceptance

Tests cover challenge-to-article DOM transition, one continuation, authenticated
loopback helper requests, exact query identity, expiry/revocation, pending pages,
lost ephemeral evidence, changed turn/task/model/account, same-origin reload/SPA,
cross-origin disarm, worker suspension, duplicate events, manual fallback and the
existing queued tool-result delivery. The full-app fixture uses the actual main,
preload, renderer, utility process, encrypted uploads and real DOM observer; site,
model and Chrome message transport are controlled fixtures.

Real Chrome/Edge extension installation and live authenticated Cloudflare/Reddit
success remain separate user-assisted qualification. A completed fixture does not
prove universal access, a complete comment tree or persistent site credentials.
Production stays on 0.38.0 until this candidate is explicitly promoted.
