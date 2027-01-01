---
name: web-use
description: Browse and act on login-walled or anti-bot-protected sites (X, Reddit, and similar constructions) through the co-work browser, user handoff, and vault-stored secrets.
---
Use this workflow for general web use on sites that require a logged-in account or resist automated traffic — X/Twitter, Reddit, and other similarly constructed sites.

Principles:
- Read the real page, never guess. Open and read the actual page (cap_web_open / cap_web_read, or the co-work browser) before relying on it, and cite the URLs you opened.
- Authentication and consequential actions belong to the user. The co-work browser deliberately blocks sign-in, password, and pay/submit/checkout controls — hand those to the user instead of working around them.
- Never store, echo, or type raw credentials into an agent-controlled field. Secrets live in the vault under a non-secret alias and are surfaced only at the point of use.
- Prefer an official or public endpoint (for example a public syndication feed for a single X/Twitter post) over a browser when one exists; respect site rules and rate limits.

Steps:
1. Clarify the target and the goal: which site, what to read or do, and whether it needs a logged-in account.
2. For a public single item, try the official/public endpoint first; otherwise open the co-work browser and observe.
3. If a challenge, interstitial, or login wall appears, hand off to the user to complete it, then re-observe. Do not fabricate content past a wall you cannot clear.
4. For account-based access, use the user handoff path (the user signs in in their own session) or retrieve a stored credential from the vault at the point of use.
5. Act through observe→perform steps; the user performs authentication and any consequential control.
6. Verify against the source and cite the pages actually opened; prefer primary sources.

Verification: the answer must cite pages actually opened. If the web/browser capability is disabled, blocked, or needs the user to assist in their browser, say so plainly and answer only from what you can verify — never invent a source, date, quote, author, or URL.

Limitations: this skill grants no permissions. It does not bypass paywalls, solve CAPTCHAs on the user's behalf, or store credentials in plaintext. Flows that require the user to authenticate or approve cannot be completed autonomously.