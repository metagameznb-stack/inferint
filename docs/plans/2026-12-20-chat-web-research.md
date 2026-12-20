# Chat-native web research (Mike feedback, Issue 1 — 2026-12-20)

## Feedback
> Issue 1: Currently there is a web research page.... this should be a tool
> available in regular chat seamlessly. It should surface reference links after
> each web search it uses to allow for independent confirmation. If advanced
> features like assisted login or cloud flare captcha are needed then that
> should be presented as a pop up with an interactive screen that lets us
> complete the process for the Model.

## Implemented
1. **Seamless chat tool.** The `cap_web_*` tools were already offered in chat
   when the web capability gate is enabled; the page-centric experience is
   gone. The Web research page is repositioned (intro copy) as settings,
   saved evidence and manual research; research itself happens in the
   conversation.
2. **Reference links after each search.** `src/renderer/web-references.js`
   (new, UMD) summarizes every `cap_web_*` tool result into an inline chat
   card: search previews and opened pages render as clickable reference rows
   (`web-open-url` opens the validated public-HTTPS URL in the user's browser;
   `Read saved text` opens the persisted source with coverage notes). The
   grounding answer footer's `[title](url)` citations are linkified the same
   way. `src/chat/executor.cjs` stamps `toolName`/`webQuery` on web tool
   messages; `message-list.js` shows only `cap_web_*` tool results. The
   stamps are display metadata — `conversationHistory` maps tool messages to
   `{role, content, tool_call_id}`, asserted in `test/chat-grounding.test.cjs`
   that nothing leaks into model history.
3. **In-chat assistance popup.** Browser handoffs (login, captcha, Reddit,
   assisted search) no longer funnel to the Web research page. The waiting
   assistant message carries `webAssist` and an "Assist research" button; the
   chat-status banner opens the same popup; a pending handoff for the current
   chat auto-opens it once. The popup (open page in my browser → finish login
   or verification → paste page text → resume research in this conversation)
   reuses the existing `web-open-handoff` / `web-share` / `web-resume` IPC and
   mirrors the page flow, including the remote "Help from this device" button.

## New IPC
`web-open-url` — `network.redacted()` validation (public HTTPS only, sensitive
query params redacted) then `shell.openExternal`. Registered in
`src/preload.cjs` allowlist and `src/contracts/actions.cjs`
(`desktop portal`, `effect`, `web`) — the action-contracts deep-equal guard
covers both lists.

## Verification
- `test/web-references.test.cjs` — 6 tests: descriptor kinds (results /
  assistance / error / note), handoff details, graceful degradation on
  malformed payloads.
- `test/chat-grounding.test.cjs` assist test extended: tool-message stamps,
  `webAssist.jobId`, history-leak assertion.
- Full platform gate on pinned node v24.14.0 + `TMPDIR=/tmp`:
  **1779 tests / 1761 pass / 0 fail / 18 skip** (baseline 1773/1755 at
  `e128a69`).
- Pitfall found and fixed: `test/model-selection.test.cjs` slices app.js
  between `function initialSelection(` and the first
  `action('bootstrap').then` occurrence — any new helper using that exact
  literal before boot breaks the slice. Kept the literal unique to the boot
  line (async/await helper instead).
- `resources/parity/alpha-inventory.json` refreshed (+99 lines) for the new
  ui-help rows and the `view-web` copy change.