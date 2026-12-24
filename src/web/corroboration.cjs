'use strict';
// Cross-source agreement detection (master doc item 13: "verify (cross-source)").
//
// Deterministic and citation-bound. It finds figures and quoted phrases that
// appear in two or more saved sources of one research job and reports each with
// the source ids that contain it, so the reader can jump to the originals.
//
// Honesty contract:
//  - This is LEXICAL agreement only. Two sources repeating a figure or quote is
//    a pointer for the reader to verify, never a verdict that the claim is true.
//    The returned `note` says so plainly and the GUI shows it verbatim.
//  - It never synthesizes, scores, or ranks truth; it only groups identical
//    normalized strings and counts how many distinct sources contain each.
//  - Pure function over already-saved evidence. It fetches nothing, executes
//    nothing, and treats every source string as untrusted data.
//  - Bounded: per-source scan length, per-source fact count, and reported facts
//    are all capped so a pathological job cannot blow memory or output size.

const MAX_TEXT_PER_SOURCE = 200000; // characters scanned from any one source
const MAX_FACTS_PER_SOURCE = 400; // candidate facts kept from any one source
const MAX_REPORTED = 20; // corroborated facts returned to the caller
const MAX_FACT_TEXT = 220; // display length of a reported fact

// A figure carries a unit/percent/currency so bare integers don't dominate.
// Normalization for matching: strip thousands separators, collapse whitespace,
// lowercase. ("42%" and "42 %" match; "42%" and "forty-two percent" do not —
// best-effort lexical matching, stated honestly rather than pretended perfect.)
const FIGURE =
  /(?<![\w.])(?:[$€£]\s?\d[\d,]*(?:\.\d+)?\s?(?:million|billion|trillion|[mbk]n?|k)?|\d[\d,]*(?:\.\d+)?\s?(?:%|percent|GB|MB|TB|KB|KiB|MiB|GiB|TiB|ms|sec|second|seconds|min|minute|minutes|hour|hours|day|days|km|miles?|kg|grams?|tokens?|params?|B))(?![A-Za-z])/gi;
const QUOTED = /["\u201C]([^"\u201D\n]{8,200})["\u201D]/g;

const normFigure = (s) => s.replace(/,/g, '').replace(/\s+/g, '').trim().toLowerCase();
const normQuote = (s) => s.replace(/\s+/g, ' ').trim();

function factsFrom(text) {
  const out = [];
  const body = text.length > MAX_TEXT_PER_SOURCE ? text.slice(0, MAX_TEXT_PER_SOURCE) : text;
  let m;
  FIGURE.lastIndex = 0;
  while (out.length < MAX_FACTS_PER_SOURCE && (m = FIGURE.exec(body))) {
    const norm = normFigure(m[0]);
    if (norm.length >= 2) out.push({ kind: 'figure', norm, raw: m[0].trim() });
  }
  QUOTED.lastIndex = 0;
  while (out.length < MAX_FACTS_PER_SOURCE && (m = QUOTED.exec(body))) {
    const norm = normQuote(m[1]);
    if (norm.length >= 8) out.push({ kind: 'quote', norm, raw: m[1] });
  }
  return out;
}

function corroborate(sources) {
  const byNorm = new Map();
  let scanned = 0;
  let truncated = false;
  for (const s of sources) {
    const text = typeof s.text === 'string' ? s.text : '';
    if (!text) continue;
    if (text.length > MAX_TEXT_PER_SOURCE) truncated = true;
    scanned++;
    for (const f of factsFrom(text)) {
      let e = byNorm.get(f.norm);
      if (!e) { e = { kind: f.kind, raw: f.raw, sources: new Set() }; byNorm.set(f.norm, e); }
      e.sources.add(s.id);
    }
  }
  const all = [...byNorm.values()].map((e) => ({ kind: e.kind, text: e.raw.slice(0, MAX_FACT_TEXT), sources: [...e.sources].sort() }));
  const corroborated = all
    .filter((f) => f.sources.length >= 2)
    .sort((a, b) => b.sources.length - a.sources.length || a.text.localeCompare(b.text));
  const singleSource = all.filter((f) => f.sources.length === 1).length;
  return {
    scannedSources: scanned,
    truncated,
    candidateFacts: all.length,
    corroborated: corroborated.length,
    singleSource,
    facts: corroborated.slice(0, MAX_REPORTED),
    note:
      'Figures and quoted phrases that appear in 2+ saved sources. Agreement here is lexical, not factual verification — open each source to confirm before relying on it.',
  };
}

module.exports = { corroborate };