'use strict';
// Shared query layer over indexed items (vault notes, DB/CSV rows). Two modes
// compose: keyword/text ranking and property/field filters. Lexical only by
// design — vector/embedding retrieval can be layered on later via the memory
// layer without changing this interface. Dependency-free.

function tokenize(text) {
  return String(text ?? '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1);
}

function countOccurrences(haystack, needle) {
  if (!needle) return 0;
  let count = 0;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    count++;
    index = haystack.indexOf(needle, index + needle.length);
  }
  return count;
}

// Light suffix stripping for the common plural variants so a query for
// "butterfly" still matches "butterflies". Not a full Porter stemmer — enough
// for lexical recall; semantic matching is what embeddings are for.
function stem(term) {
  const s = String(term).toLowerCase();
  if (s.length > 4 && s.endsWith('ies')) return s.slice(0, -3) + 'y';
  if (s.length > 4 && s.endsWith('es') && /(s|x|z|ch|sh)es$/.test(s)) return s.slice(0, -2);
  if (s.length > 3 && s.endsWith('s') && !/(ss|us|is)$/.test(s)) return s.slice(0, -1);
  return s;
}

// Presence + frequency scoring: each matched query term contributes 1 + log(1+count).
// A term matches when a text token shares its stem, or (fallback) the term appears
// as a substring — so both plurals and prefixes/compounds are caught.
function scoreItem(terms, text) {
  const raw = String(text ?? '').toLowerCase();
  const stems = tokenize(text).map(stem);
  let score = 0;
  for (const term of terms) {
    const st = stem(term);
    let count = 0;
    for (const s of stems) if (s === st) count++;
    if (count === 0) count = countOccurrences(raw, term);
    if (count > 0) score += 1 + Math.log(1 + count);
  }
  return score;
}

// Property filters. A filter value is either:
//   - a scalar/array expectation  -> exact (case-insensitive) match, array = "any of"
//   - { contains: <string> }      -> substring match, array = "any element contains"
function matchesFilters(properties, filters) {
  if (!filters) return true;
  for (const [field, expected] of Object.entries(filters)) {
    const actual = properties ? properties[field] : undefined;
    if (
      expected &&
      typeof expected === 'object' &&
      !Array.isArray(expected) &&
      'contains' in expected
    ) {
      const needle = String(expected.contains).toLowerCase();
      if (Array.isArray(actual)) {
        if (!actual.some((v) => String(v).toLowerCase().includes(needle))) return false;
      } else if (!String(actual ?? '').toLowerCase().includes(needle)) return false;
    } else {
      const want = String(expected).toLowerCase();
      if (Array.isArray(actual)) {
        if (!actual.some((v) => String(v).toLowerCase() === want)) return false;
      } else if (String(actual ?? '').toLowerCase() !== want) return false;
    }
  }
  return true;
}

function excerpt(text, terms, span = 240) {
  const body = String(text ?? '');
  const lower = body.toLowerCase();
  let pos = -1;
  for (const term of terms) {
    const i = lower.indexOf(term);
    if (i !== -1 && (pos === -1 || i < pos)) pos = i;
  }
  if (pos === -1) return body.slice(0, span);
  const start = Math.max(0, pos - 60);
  return body.slice(start, start + span);
}

// Query a set of items. `text` ranks by keyword relevance (items with no match
// are dropped); `filters` narrow by properties; `limit` caps results. With no
// text, all filter-matching items are returned (list/filter mode).
function query(items, { text = '', filters = null, limit = 10 } = {}) {
  const terms = tokenize(text);
  const results = [];
  for (const item of items) {
    if (!matchesFilters(item.properties, filters)) continue;
    const score = terms.length ? scoreItem(terms, item.text) : 1;
    if (terms.length && score <= 0) continue;
    results.push({
      ref: item.ref,
      title: item.title,
      score,
      excerpt: excerpt(item.text, terms),
      properties: item.properties,
    });
  }
  results.sort((a, b) => b.score - a.score);
  return results.slice(0, Math.max(1, limit));
}

module.exports = { tokenize, scoreItem, matchesFilters, excerpt, query };