"use strict";
// Expanded-journey P3 (deep research pipeline): the Hermes daily-briefing
// "dedup against the previous run" layer. Detects stories that continue from a
// prior report — reused source URLs or headings — so a continuing story can be
// labeled instead of passed off as new. Pure analysis; no side effects. The
// report archiver annotates its frontmatter from the result, best-effort.
const URL_RE = /https?:\/\/[^\s)>\]"']+/g;

function extractUrls(text) {
  const out = new Set();
  for (const m of String(text == null ? "" : text).matchAll(URL_RE))
    out.add(m[0].replace(/[.,;:]+$/, ""));
  return [...out];
}

function extractHeadings(text) {
  const out = new Set();
  for (const line of String(text == null ? "" : text).split("\n")) {
    const m = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (m && m[1].trim()) out.add(m[1].trim().toLowerCase());
  }
  return [...out];
}

// Stories in `text` that also appeared in any previous report.
function continuationsAgainst(text, previousTexts = []) {
  const prevUrls = new Set(),
    prevHeadings = new Set();
  for (const prev of previousTexts) {
    for (const u of extractUrls(prev)) prevUrls.add(u);
    for (const h of extractHeadings(prev)) prevHeadings.add(h);
  }
  const urls = extractUrls(text).filter((u) => prevUrls.has(u)),
    headings = extractHeadings(text).filter((h) => prevHeadings.has(h));
  return {
    urls,
    headings,
    isContinuation: urls.length > 0 || headings.length > 0,
  };
}
module.exports = { extractUrls, extractHeadings, continuationsAgainst };