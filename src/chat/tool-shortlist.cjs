'use strict';
// Tool/skill discovery shortlist (item 8 + item 10 presentation layer).
//
// This module ranks RELEVANCE only. It never grants, revokes, reorders or
// rewrites authority: exact schemas, permission kinds, parameter validation and
// execution stay on the existing deterministic path (src/tools/execute.cjs,
// capabilities gates). The shortlist can only REMOVE already-approved tools from
// the set offered in a turn's prompt; it can never add or alter a tool. A hidden
// tool is still callable through the deterministic authority (and is always
// findable via the lazy discovery trio, which is itself core).
//
// Hybrid retrieval: semantic cosine (active only when an embedding profile is
// configured) blended with lexical term overlap (always available, deterministic).
// When the best relevance score falls below a floor, the shortlist degrades to
// the FULL catalog (expanded-search fallback) instead of presenting a ranked
// guess — fail open to today's behavior, never fail closed on a low-confidence
// retrieval. Any embedder error degrades to lexical-only, never fails the turn.

const crypto = require('node:crypto');

const STOPWORDS = new Set([
  'the','a','an','and','or','of','to','in','on','for','with','is','are','was','were','be','been',
  'this','that','these','those','it','its','as','at','by','from','into','over','under','about','against',
  'your','you','my','me','mine','we','our','us','i','they','them','he','she','his','her','their',
  'please','can','could','would','should','do','does','did','not','no','yes','how','what','when','where',
  'who','whom','whose','why','which','all','any','some','there','here','then','than','but','if','so','just',
  'per','via','use','using','also','get','got','make','made','one','two','need','needs','want','wants',
]);

// Deterministic tokenizer: lowercase, split on non-alphanumerics, drop stopwords
// and single characters. Same input -> same token set, always.
function tokenize(text) {
  return String(text == null ? '' : text)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w));
}

// Overlap coefficient |A∩B| / min(|A|,|B|). Bounded [0,1], length-insensitive,
// deterministic. Used as the lexical relevance term.
function lexical(query, text) {
  const a = new Set(tokenize(query));
  const b = new Set(tokenize(text));
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const t of a) if (b.has(t)) inter += 1;
  return inter / Math.min(a.size, b.size);
}

// Cosine of two unit-normalized vectors. Inputs are already normalized by the
// embedding provider; we treat any equal-length numeric arrays as such.
function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
}

const DEFAULTS = Object.freeze({ k: 8, floor: 0.15, alpha: 0.7, cacheLimit: 512 });

// Tools that must always stay offered regardless of score. The lazy discovery
// trio keeps any hidden tool findable; the grounding/answer tools are injected
// per turn by the harness and are never a shortlist candidate in practice.
const CORE = Object.freeze(new Set([
  'cap_tool_search', 'cap_tool_describe', 'cap_tool_call',
  'cap_answer_check', 'cap_ui_help', 'cap_history_search',
]));

// The text we retrieve over for a tool: name + description + parameter names.
// Descriptions carry the skill's purpose ("...grants no tool permissions: X"),
// so approved skills are retrieved by their own description text.
function toolText(tool) {
  const f = (tool && tool.function) || {};
  const props = Object.keys((f.parameters && f.parameters.properties) || {}).join(' ');
  return `${f.name || ''} ${f.description || ''} ${props}`.trim();
}

function schemaKey(tool) {
  const f = (tool && tool.function) || {};
  return crypto.createHash('sha256')
    .update(JSON.stringify([f.name, f.description, f.parameters]))
    .digest('hex');
}

// embedder is the {query, document} seam from src/sources/embedder.cjs: both
// return null when no embedding profile is configured. A null embedder (or a
// throwing one) degrades to lexical-only retrieval; it never fails the turn.
function createToolShortlist({
  embedder = null,
  k = DEFAULTS.k,
  floor = DEFAULTS.floor,
  alpha = DEFAULTS.alpha,
  cacheLimit = DEFAULTS.cacheLimit,
  adaptive = false,
  beta = 0.6,
  maxK = null,
  onDecision = null,
} = {}) {
  const cache = new Map(); // schemaKey -> vector|null (FIFO-evicted)

  async function vectorFor(tool) {
    if (!embedder) return null;
    const key = schemaKey(tool);
    if (cache.has(key)) return cache.get(key);
    let v = null;
    try { v = await embedder.document(toolText(tool)); } catch { v = null; }
    if (cache.size >= cacheLimit) cache.delete(cache.keys().next().value);
    cache.set(key, v);
    return v;
  }

  async function queryVector(text) {
    if (!embedder) return null;
    try { return await embedder.query(String(text == null ? '' : text)); } catch { return null; }
  }

  // rank(query, tools) -> { offered, mode, scores }
  //   mode: 'passthrough' (catalog small enough) | 'lexical' | 'semantic' | 'expanded'
  async function rank(query, tools) {
    const list = Array.isArray(tools) ? tools : [];
    // Nothing to curate: a catalog at or below core+top-k is offered in full.
    if (list.length <= k + CORE.size) {
      if (onDecision) onDecision({ mode: 'passthrough', best: 1, kept: list.length });
      return { offered: list, mode: 'passthrough', scores: [] };
    }
    const qv = await queryVector(query);
    const mode = qv ? 'semantic' : 'lexical';
    const scored = [];
    for (const tool of list) {
      const name = (tool && tool.function && tool.function.name) || '';
      if (CORE.has(name)) { scored.push({ tool, name, core: true, score: 1 }); continue; }
      const lex = lexical(query, toolText(tool));
      let sem = 0;
      if (qv) {
        const tv = await vectorFor(tool);
        if (tv) sem = cosine(qv, tv);
      }
      // Lexical-only when no embedding is active: score is the overlap itself.
      const score = qv ? (alpha * sem + (1 - alpha) * lex) : lex;
      scored.push({ tool, name, core: false, score, lex, sem });
    }
    const rankable = scored.filter((s) => !s.core);
    const best = rankable.length ? Math.max(...rankable.map((s) => s.score)) : 0;
    // Expanded-search fallback: nothing clears the floor -> offer the full
    // catalog (today's behavior) rather than a low-confidence ranked guess.
    if (best < floor) {
      if (onDecision) onDecision({ mode: 'expanded', best, kept: list.length });
      return { offered: list, mode: 'expanded', scores: scored };
    }
    const ranked = rankable.slice().sort((a, b) =>
      b.score - a.score || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const keep = new Set(scored.filter((s) => s.core).map((s) => s.name));
    // Adaptive k: offer at least the fixed k, but scale up to however many
    // tools are close to the best score. The cutoff is RELATIVE to `best`, not
    // the raw fail-open floor: a focused query has one clear winner, so few
    // tools sit near it (lean shortlist); a broad query's relevance is spread
    // across many tools, so more sit near the top (offer more). Bounded by maxK.
    let effK = k;
    if (adaptive) {
      const cut = Math.max(floor, beta * best);
      const near = rankable.filter((s) => s.score >= cut).length;
      const cap = maxK == null ? rankable.length : Math.min(maxK, rankable.length);
      effK = Math.min(cap, Math.max(k, near));
    }
    for (const s of ranked.slice(0, effK)) keep.add(s.name);
    // Preserve the catalog's original order among kept tools: the shortlist
    // decides membership, not prompt ordering.
    const offered = list.filter((t) => keep.has((t && t.function && t.function.name) || ''));
    if (onDecision) onDecision({ mode, best, kept: offered.length });
    return { offered, mode, scores: scored };
  }

  return { rank, createToolShortlist: true };
}

// Coverage contract (requirement A: "never be missing a needed tool"). The
// shortlist may only ever REMOVE tools from the offered set. It must never
// introduce a tool absent from the input catalog, and it must consider the
// ENTIRE catalog as retrieval candidates (nothing silently outside scoring).
// `coverage` makes that contract explicit and testable:
//   - invented: offered tools absent from the catalog (must always be empty)
//   - hidden:   catalog tools the shortlist removed (informational; they stay
//               callable through the deterministic authority and findable via
//               the always-on discovery trio)
function coverage(offered, catalog) {
  const names = (t) => (t && t.function && t.function.name) || '';
  const inCatalog = new Set((Array.isArray(catalog) ? catalog : []).map(names));
  const offeredNames = (Array.isArray(offered) ? offered : []).map(names);
  const invented = offeredNames.filter((n) => !inCatalog.has(n));
  const hidden = [...inCatalog].filter((n) => !offeredNames.includes(n));
  return { complete: invented.length === 0, invented, hidden };
}

module.exports = { createToolShortlist, tokenize, lexical, cosine, toolText, schemaKey, coverage, CORE, DEFAULTS };
