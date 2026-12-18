'use strict';
// Built-in web-research guidance — the "web-research skill". This is injected
// into the system prompt ONLY when the web capability gate has actually offered
// the cap_web_* / web_* tools, so it never promises a capability that is
// disabled. It teaches when to search, how to search, and how to cite — the
// methodology the tool descriptions do not carry.
const INSTRUCTIONS = [
  '',
  'Web research skill — when an answer depends on current events, recent releases, prices, laws, schedules, sports, or any fact you are not fully certain of, use the enabled web tools instead of guessing or answering from memory. Use cap_web_research for multi-source questions and cap_web_search for a quick check. Write short, specific queries and rephrase if results are thin. A search preview is not a page read: open and read the page (cap_web_open / cap_web_read) before relying on it. Cite the page URLs you actually opened, and prefer primary sources. If the web provider is unavailable, blocked, or needs the user to assist in their browser, say so plainly and answer only from what you can verify — never invent a source, date, quote, author or URL.',
].join('\n');
module.exports = { INSTRUCTIONS };