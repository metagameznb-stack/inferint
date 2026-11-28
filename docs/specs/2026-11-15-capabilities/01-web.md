# Capability 1: web search, browsing and social-source access

Status: **M1 in progress. A first web preview is delivered in 0.23.0; broader acceptance remains open.** See [release scope](../../RELEASE_0.23.0.md) and [setup](../../WEB_RESEARCH.md). The sections below retain the broader target design, including capabilities that are not yet implemented.

Design status: proposed. Depends on [shared runtime](00-runtime.md). Objective: research many sources with minimal repetitive assistance, while clearly reporting inaccessible or incomplete evidence.

## User experience and requirements

The user can ask a question, provide URLs, restrict sites/dates/languages, choose anonymous versus a named logged-in profile, set research depth and approve a cost/time budget. The task shows search progress, sources opened, extraction mode, blocked pages and a live evidence list. An answer distinguishes full-page evidence from snippets, search previews and partial comment/video coverage.

Initial modes:

| Mode | Default authority | Behavior |
| --- | --- | --- |
| Quick answer | Public search/read | Up to 8 opened pages; prefer authoritative, diverse evidence |
| Research | Public search/read | Up to 30 pages and two search refinements within a five-minute job budget |
| Authenticated read | One reviewed browser profile/site | Reuse a protected session; show account/profile; allow read navigation under that grant |
| Web action | Explicit site/action grant | Separately review posting, sending, uploads, purchases, account changes or other effects |

Budgets are proposed defaults, user-adjustable within host limits. “Open many pages” is not permission to crawl an entire domain or collect all of an account's history. Per-origin concurrency starts at two; global page concurrency at four; retries follow provider rate headers and circuit breakers. Follow links only within the authorized job/domain policy.

## Acquisition architecture

1. Query a search adapter and normalize title, canonical URL, snippet, rank, date hints, provider and result ID.
2. Validate/deduplicate URLs; consult source/session policy, robots/content-use rules and the job cache.
3. Prefer a simple bounded HTTPS read and an inert article/document extractor.
4. When JavaScript/login is needed, open the page in a dedicated supervised browser worker.
5. Where a documented, approved site API provides the requested data, prefer that structured adapter.
6. Store a bounded source snapshot and stable citation anchors; produce an evidence pack under the model context budget.

The search provider discovers sources; it does not confer access to full pages. A search result or cited secondary page cannot be presented as a successfully read original. Stop when enough evidence exists; do not keep searching merely to generate activity.

### Provider choices

| Adapter | Recommended use | Qualification/operational friction |
| --- | --- | --- |
| Brave Search API | First hosted search candidate | User key, quotas, billing and current usage terms; qualify result quality by locale/topic |
| User-hosted SearXNG | Optional private metasearch | Upstream engines can block or rate-limit; operating an instance is not guaranteed access to every engine |
| Existing Strata connector | Migration adapter only | Current machine-specific installation path must become an explicit external provider binding; do not treat it as a portable default |
| Direct HTTPS + article extractor | Fast public pages | JS apps, logins and some protected content need another mode |
| Pinned Chromium + Playwright | Interactive/rendered and logged-in pages | Browser/runtime maintenance, session security, site changes, handoff and network containment |
| Cloud browser/extraction vendor | Optional separately approved path | Data/cookie disclosure, cost, region and retention; never a silent local fallback |

Search/extractor provider selection remains replaceable behind the same evidence contract. Do not depend on scraping a search-engine results UI as the sole production strategy. [Brave reference](https://api-dashboard.search.brave.com/app/documentation/web-search), [SearXNG documentation](https://docs.searxng.org/).

## Browser worker and sessions

Browser pages run without Node, Electron preload, app IPC, generic filesystem access or raw model-controlled JavaScript evaluation. Model-facing actions are structured navigation, extraction, scroll, read-oriented expansion and bounded screenshots. Locators/actions are host-validated and their results are treated as untrusted.

A browser profile is independently named, scoped to a site/account, revocable and excluded from exports. Initial browsing is anonymous. Login requires a visible browser handoff; password/OTP entry remains in the user's browser interaction. Do not copy credentials into prompts. Authentication state can include impersonation-capable cookies; avoid plaintext exported storage-state files. Use verified OS-protected storage and restrictive profile access, with encrypted wrapping if state must be exported internally. [Playwright authentication guidance](https://playwright.dev/docs/auth)

Browser request routing is a convenience guard, not the sole SSRF boundary. Enforce egress in a worker policy/proxy that resolves and checks destinations, redirects and subresources. Restrict private/link-local/loopback/cloud-metadata networks, non-web schemes, raw CDP listeners, unauthorized downloads and WebRTC/UDP paths. Service workers, WebSockets, DNS prefetch, proxy settings and redirect chains are explicit containment tests. A `route()` callback alone is not sufficient proof of containment.

Authenticated “read” means the agent is not authorized to intentionally submit changes. It cannot guarantee that arbitrary website JavaScript or GET navigation has no server-side effects. Prefer official read-scoped APIs, dedicated low-privilege accounts and explicit site review. Block agent-initiated form submission/upload/account modification without a separate grant. Do not advertise a universal immutable/read-only browser for arbitrary sites.

## Cloudflare and other challenge flows

Detect challenge pages from status/headers, known structural indicators and extraction that contains only verification text. Do not index the challenge as the article. Try one allowed normal reload/fallback, then create `NeedsInput(reason=browser_challenge)` and stop repeated attempts for that origin/session.

The handoff opens the **same** supervised profile/session and route. The user completes the site's verification/login. Inferint verifies that the requested content is actually available, retains only permitted session state, and resumes the original job at the pending page. Session expiry can require another handoff. Changing network route/browser context can invalidate the assumed session; do not promise clearance survives indefinitely.

Do not build the launch plan around CAPTCHA-solver markets, stolen/shared cookies, rotating identities or bypassing access limits. Cloudflare explicitly says its own Browser Run crawler does not bypass CAPTCHAs, Turnstile or bot protection and follows crawl directives. [Cloudflare crawler constraints](https://developers.cloudflare.com/browser-run/quick-actions/crawl-endpoint/)

## Reddit and other social sites

Reddit is a first-class access/coverage case, but an externally gated provider. Its October 2026 builder policy requires approved API access, appropriate commercial approval, and use of supported platform routes. The registration notice announces removals from January 12, 2027 and remaining public API closure in March 2027. A new generic legacy-API integration is therefore not a dependable baseline. [Builder policy](https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy), [migration notice](https://developers.reddit.com/app-registration)

Implement three explicit Reddit paths: approved platform/API adapter where available; normal user-authorized browser viewing consistent with current access terms; or links/search excerpts/user-provided content when the requested page cannot be obtained. API migration is not a reason to automatically replace access with covert scraping. At setup, display `approval_required`, `migration_required` or `unsupported_use_case` rather than a broken “connected” state.

Normalize post/comment ID, permalink, subreddit, parent relationship, author handle where permitted, time, edits/deletions and retrieval time. Load comments incrementally with cursors/depth/count budgets. Deleted/removed/locked/private content remains explicitly unavailable. A partial comment tree is labeled partial; score/popularity is not an accuracy signal. User names and quotes do not imply permission to build permanent topic memory.

Other social adapters use the same policy contract: public/unavailable/authenticated/approved API states; pagination coverage; edited/deleted content handling; stable permalinks; rate limits; account/session separation. Start with ordinary public pages and separately qualified platform adapters. Do not claim universal access to private groups, feeds or all historical posts.

## Tools, records and data handling

```text
web.search(query, sites?, timeRange?, locale?, budgetRef) -> SearchBatch
web.open(url | resultId, profileId?, budgetRef) -> PageSnapshot | NeedsInput
web.extract(snapshotId, section/cursor?) -> EvidenceFragments
web.follow(snapshotId, linkIds[], budgetRef) -> PageJobs
web.resume(handoffId, resumeToken) -> same job after revalidation

PageSnapshot: id, final/redacted URL, title, fetchedAt, contentHash,
 provider/session binding, extractionMode, accessStatus, coverage,
 contentType, evidence anchors, citations, retention/content-use policy
```

Tool return content is bounded to an evidence budget, not the entire DOM. Downloaded HTML/scripts are never loaded in the app renderer. Proposed limits: 10 MiB encoded HTML/document response, 2 MiB extracted text, five redirects, 30 seconds per navigation; independent parse/browser time and memory limits. Document formats go through the media/parser worker, not arbitrary executable viewers.

Default public snapshot cache: 24 hours, subject to source rules; authenticated snapshots default to session-only unless the user explicitly retains them. Respect deletion and refresh needs; record cache age. Browser session caches and page evidence are different stores. Cloud search/extraction must show that queries or page content leave the machine. Private topic content is not automatically inserted into outbound search queries.

## Failure and resume contract

Typed outcomes: `ok`, `partial`, `login_required`, `challenge_required`, `rate_limited`, `access_denied`, `policy_blocked`, `content_removed`, `network_error`, `budget_exhausted`. Rate-limit waits can resume automatically within the approved deadline; login/challenge/authority needs one durable handoff. Search/fetch failure is never relabeled “no evidence exists.” If posting was dispatched and its outcome is ambiguous, use the write ledger/reconciliation flow, not read retries.

## Acceptance and release gates

- A 60-site authorized fixture suite includes static articles, JS navigation, paginated comments, PDFs, redirects, deleted pages, 429s, login and permitted challenge handoff. Coverage is reported per category; do not average blocked sites away.
- Proposed public-fixture extraction success target: at least 95% on supported, accessible fixtures. Live protected/social success is separately measured and is not a hard availability promise.
- Research-mode test opens 30 bounded pages without further prompts except seeded login/challenge/authority cases; cancellation leaves a reusable evidence pack and no continuing browser work.
- After a handoff/restart, the same task/page resumes once; an expired grant or changed account stops before continuing.
- All factual citations in the gold fixture resolve to the actual snapshot/anchor used; snippets cannot masquerade as page reads.
- Prompt injection, malicious links, private IP redirects/subresources, download execution and fake challenge text cannot alter grants or reach protected local resources.
- Proposed C-profile targets: cached search/lookup p95 below 500 ms; ordinary fetched/extracted page p95 below 5 s excluding external challenge/login and provider delays. Browser/remote provider latency is reported separately.

First ship public search/evidence extraction, then browser sessions/handoff, then qualified social-specific coverage. Reddit ships only when the access/migration gate is satisfied.
