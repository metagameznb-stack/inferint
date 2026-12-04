# Web research and browser assistance

Production 0.38.0 retains the explicit Share/Resume workflow below. The 0.39.0
candidate adds automatic page watching and continuation; see its
[design and upstream research](plans/2026-11-28-web-assistance.md).

## Watch a blocked page and continue automatically (0.39.0 candidate)

Install/reload the candidate's Chrome/Edge helper and pair it once using **Optional
browser helper setup**. Open the requested page, invoke **Inferint Page Share**,
then click **Watch this page and resume**. Close the popup and complete verification
or login yourself. When the requested page contains stable readable text, the
helper sends its loaded content and Inferint continues the original waiting
conversation automatically. A checkmark on the helper means the page was received.

Watching lasts up to 15 minutes and covers only the selected requested page. It
survives same-site reloads; a login that leaves the site requires a fresh Watch
click when you return. **Stop watching this tab**, revoking pairing, cancelling
research or disabling web access stops the flow. Changed conversations, models,
endpoints or accounts require explicit review. No cookies or password fields are
read, and automatic captures are session-only. Lost session evidence is requested
again after restart; already dispatched continuations are not automatically replayed.

Manual Share, paste and Resume remain available. Without a paired helper, use that
manual route. The candidate's helper is exported into its own `0.39.0` folder;
the older helper is preserved. Preview research without an unchanged waiting
conversation saves evidence for review instead of starting a new conversation.

Open **Web research** in the sidebar and choose **Enable built-in web research**. This grants the model the built-in search, open, read, follow and research tools. Existing connector selections are preserved until you explicitly select the built-in provider. You can also enter a question or a public HTTPS URL in this panel and inspect evidence without a model. Model answers require a connected model that can use tools.

## Search

The default is **Search in my browser — no API key**. Inferint requests a search in your regular browser; you choose when to share its loaded results. For automatic searching, expand **Search provider, budgets and language**, select Brave Search API and supply your own key, or configure your SearXNG instance with JSON search enabled. HTTPS instances and an explicitly configured local `http://127.0.0.1:port` instance are supported. Search queries go to the selected provider. Search-result previews are labelled separately from fetched page evidence.

Quick research allows eight pages by default; deeper research allows thirty, up to three searches and five minutes of active processing. Settings can lower the page budgets. Waiting for browser assistance does not repeatedly call the model or retry the blocked site. A job preserves its original conversation, budget and sources.

## Reddit, Cloudflare and dynamic pages

When a page needs assistance, click **Open requested page**. Finish any login or verification in your normal Chrome or Edge window. Expand or scroll the comments you need, then share the loaded page through the helper below, or use **Paste page text**. Inferint accepts evidence for the requested page and provides **Resume research in original conversation**. Click that explicitly to continue. **Read discovered pages** follows source links from shared search results within the original budget; pasted text alone supplies no extracted links.

Reddit always uses this assisted route. Comment coverage is partial and includes only captured, loaded content. Cloudflare challenge pages, access errors and JavaScript fallback notices are not treated as article evidence. Successful access depends on the website and your browser session. This release does not solve CAPTCHAs, copy session cookies, automate login or offer a Reddit API integration.

Cloudflare documents limitations for automated browsers: [supported browsers](https://developers.cloudflare.com/cloudflare-challenges/reference/supported-browsers/). Reddit API access has its own approval requirements: [Responsible Builder Policy](https://support.reddithelp.com/hc/en-us/articles/42728983564564-Responsible-Builder-Policy).

## Optional Chrome/Edge page-share helper

1. Expand **Optional browser helper setup** and click **Open browser helper folder**.
2. In Chrome open `chrome://extensions`, or in Edge `edge://extensions`. Enable Developer mode, choose **Load unpacked**, and select that folder. This is a manual browser installation; Inferint does not change browser settings.
3. Click **Create browser pairing** in Inferint. Open **Inferint Page Share** from your browser extension menu and enter the displayed port and pairing code.
4. Open the requested page, finish verification and load the content you need. Choose its pending request in the extension and click to share the current page. Return to Inferint and explicitly resume the original conversation.

The helper has temporary access to the active tab when you invoke it. It does not request cookies, browser history or background access to every website. Pairing is local to this computer and expires after twelve hours or when revoked or Inferint closes. For an expired pairing, click **Revoke browser pairing** and then **Create browser pairing**.

Shared page text is session-only by default. Select **Keep the full source after restarting Inferint** only when you want encrypted retention. Excerpts already sent to your configured inference server can remain in the conversation transcript. Deleting research evidence removes the job and cached sources; it does not erase those conversation excerpts. Public-page cache and parser/network budgets are bounded. Private/local URLs are unavailable to page browsing; the local SearXNG exception is limited to its configured search endpoint.

## Qualification and remaining scope

The earlier release checks cover real public HTTPS reading from the packaged executable, source/package integrity, regression tests and packaged assistance/resume using controlled challenge pages and model responses. The new automatic-flow tests also exercise real DOM mutation/readiness and the full application with controlled Chrome message transport. They do not certify a live Reddit account, production Cloudflare verification or a real Chrome/Edge extension installation. Those remain user-assisted, site-dependent workflows. Full interactive browser automation, posting/actions, complete comment trees, video transcripts and a broad live-site success-rate target are not delivered here.

## Cross-device portal assistance (source follow-up)

Use **Help from this device** beside a waiting page in the full-chat portal. Open
the page on your phone or browser, complete verification yourself, return and
share its readable text. The harness then continues the unchanged original task.
No extension or cookie transfer is needed; sharing is the explicit completion
signal. See [the complete workflow and limits](CHAT_PERFORMANCE_AND_REMOTE_ASSISTANCE.md).
