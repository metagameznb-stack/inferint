'use strict';
// P3 slice 7 (benchmark research feed): compose an allowlisted search query from
// live platform facts + model settings, and read archived benchmark-research
// artifacts back as ADVISORY context for optimization suggestions.
//
// PRIVACY — composeQuery is the single choke point for what leaves the machine in
// a search. It reads ONLY allowlisted fields and sanitizes each one; it never
// spreads a settings object. Credentials, runner hosts, filesystem paths and user
// identity can never reach the query. If a stricter posture is ever wanted, this
// is the one function to gate.
//
// CUSTODY — feed() output is advisory context with citations. It is never
// evidence, never satisfies a gate, never triggers staging. The only path to a
// validated suggestion remains controlled local experiments (suggestions.cjs).
const fs = require('node:fs');
const path = require('node:path');

const MAX_TERM = 64;

// Reject anything that could be a secret, a URL, a filesystem path, an IP, or an
// overlong token. Allowlisted model ids (org/model-quant) and setting values pass.
function safeTerm(value) {
  if (typeof value !== 'string') return null;
  const s = value.trim();
  if (!s || s.length > MAX_TERM) return null;
  if (s.includes('\\')) return null; // windows path separators
  if (s.startsWith('/') || s.startsWith('~')) return null; // absolute/home paths
  if (/:\/\//.test(s)) return null; // URLs
  if (/\b\d{1,3}(?:\.\d{1,3}){3}\b/.test(s)) return null; // IPv4
  if (/(api[_-]?key|secret|token|passw(?:or)?d|bearer|credential|private[_-]?key)/i.test(s))
    return null;
  if (/[A-Za-z0-9+/]{32,}={0,2}/.test(s)) return null; // long base64/hex tokens
  return s;
}

// Round raw bytes to a clean, non-precise size class for search context.
function ramClass(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return null;
  const gb = Math.round(n / 1024 ** 3);
  return gb > 0 ? gb + ' GB' : null;
}

// Platform facts wrap readings in {value, source}; accept a bare value too.
function evidenceValue(field) {
  if (field && typeof field === 'object' && 'value' in field) return field.value;
  return field;
}

// Build the search query from allowlisted fields only. Never spreads inputs.
function composeQuery({ platformFacts = {}, connection = {}, settings = {} } = {}) {
  const parts = [];
  const push = (term) => {
    const t = safeTerm(term);
    if (t) parts.push(t);
  };

  // Engine family.
  push(connection.engineKind || connection.kind || settings.engine);

  // Model identity: name/id, quantization, context size — allowlisted only.
  push(connection.model || settings.model);
  push(settings.quant);
  const ctx = settings.context ?? settings.contextTokens ?? settings.nCtx;
  if (Number.isFinite(Number(ctx)) && Number(ctx) > 0)
    parts.push(Math.round(Number(ctx) / 1024) + 'k context');

  // Hardware class from observed platform facts (never host/path/identity).
  const gpus = Array.isArray(platformFacts.gpus) ? platformFacts.gpus : [];
  for (const g of gpus.slice(0, 2)) {
    if (!g || typeof g !== 'object') continue;
    push(g.vendor);
    if (evidenceValue(g.unifiedMemory) === true) parts.push('unified memory');
  }
  push(ramClass(evidenceValue(platformFacts.ramTotalBytes)));

  // Fixed dimension words — what we research, not machine-identifying.
  parts.push('benchmark', 'tokens per second', 'concurrency', 'quantization');

  return [...new Set(parts)].join(' ');
}

// Normalized identity key for matching archived artifacts to a live target.
function identityKey(identity = {}) {
  const model = safeTerm(identity.model) || '';
  const engine = safeTerm(identity.engine) || '';
  const hardware = safeTerm(identity.hardware) || '';
  return model + '|' + engine + '|' + hardware;
}

function parseFrontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---/.exec(text);
  if (!m) return {};
  const fm = {};
  for (const line of m[1].split('\n')) {
    const idx = line.indexOf(':');
    if (idx > 0) fm[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return fm;
}

// Read archived benchmark-research artifacts whose identity tag matches. Returns
// advisory entries only — never evidence. Untagged artifacts are not feed items.
function feed({ root, identity, maxAgeDays = 90, now = Date.now(), limit = 10 } = {}) {
  if (typeof root !== 'string' || !path.isAbsolute(root))
    throw Error('feed needs an absolute data root');
  const dir = path.join(root, 'reports');
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'latest.md');
  } catch {
    return [];
  }
  const want = identityKey(identity);
  const maxAgeMs = Number.isFinite(maxAgeDays) ? maxAgeDays * 86400000 : Infinity;
  const entries = [];
  for (const f of files) {
    let text;
    try {
      text = fs.readFileSync(path.join(dir, f), 'utf8');
    } catch {
      continue;
    }
    const fm = parseFrontmatter(text);
    let tag = null;
    try {
      tag = JSON.parse(fm.identity);
    } catch {
      tag = null;
    }
    if (!tag || typeof tag !== 'object') continue;
    if (identityKey(tag) !== want) continue;
    const at = Date.parse(fm.date + 'T00:00:00Z');
    const ageDays = Number.isFinite(at) ? Math.max(0, Math.floor((now - at) / 86400000)) : null;
    let title = fm.title;
    if (typeof title === 'string' && title.startsWith('"')) {
      try {
        title = JSON.parse(title);
      } catch {}
    }
    entries.push({
      file: f,
      title: safeTerm(title) || f,
      date: safeTerm(fm.date) || null,
      ageDays,
      stale: ageDays !== null && ageDays * 86400000 > maxAgeMs,
      path: path.join(dir, f),
    });
  }
  entries.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return entries.slice(0, limit);
}

// Compose the stable {model, engine, hardware} identity shared by the
// archive-time tag and the consumption-time lookup, so feed matching is exact.
function composeIdentity({ platformFacts = {}, connection = {} } = {}) {
  const model = safeTerm(connection.model) || '';
  const engine = safeTerm(connection.engineKind || connection.kind) || '';
  const gpus = Array.isArray(platformFacts.gpus) ? platformFacts.gpus : [];
  const g0 = gpus.find((g) => g && typeof g === 'object') || {};
  const vendor = safeTerm(g0.vendor) || 'unknown';
  const unified = evidenceValue(g0.unifiedMemory) === true;
  const ram = ramClass(evidenceValue(platformFacts.ramTotalBytes));
  const hardware = [vendor, unified ? 'unified' : null, ram].filter(Boolean).join(' ');
  return { model, engine, hardware };
}

// Consumption helper: compose the identity from live facts and read matching
// archived artifacts back as ADVISORY entries. Returns {identity, entries}.
function advisory({
  root,
  platformFacts = {},
  connection = {},
  maxAgeDays = 90,
  now = Date.now(),
  limit = 10,
} = {}) {
  const identity = composeIdentity({ platformFacts, connection });
  return { identity, entries: feed({ root, identity, maxAgeDays, now, limit }) };
}

// Template composition: build a reviewable benchmark-research report definition
// from live platform facts + a connection. This is the pre-made recurring research
// task — a template the creation flow stamps with a schedule and (optionally) a
// delivery channel before a reviewer approves it. Query terms stay allowlisted
// (composeQuery); identity is the {model, engine, hardware} tag that lets the
// archived artifact be matched back (composeIdentity). Empty identity fields are
// dropped so the definition passes the report-only identity gate.
function composeBenchmarkResearch({
  platformFacts = {},
  connection = {},
  sourceChatId,
  schedule,
  topic = 'inference benchmark',
  outputFormat = 'pdf',
} = {}) {
  const query = composeQuery({ platformFacts, connection });
  const composed = composeIdentity({ platformFacts, connection });
  const identity = {};
  for (const k of ['model', 'engine', 'hardware']) {
    const v = composed[k];
    if (typeof v === 'string' && v.trim()) identity[k] = v.trim();
  }
  const model = safeTerm(connection.model) || 'the connected model';
  const prompt = [
    'Research current benchmark data and inference-source documentation for: ' + query + '.',
    'Focus on decode throughput (tokens per second), first-token latency, concurrency, context headroom and quantization trade-offs for ' + model + ' on this engine and hardware.',
    'Summarize recommended settings (context size, quantization, concurrency) and cite sources. This research is advisory context for configuration guidance only; it must not drive autonomous staging, restarts or execution.',
  ].join(' ');
  const defaultSchedule = {
    type: 'weekly',
    time: '09:00',
    days: [1],
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  };
  const fragment = {
    title: ('Benchmark research — ' + (identity.model || topic)).slice(0, 100),
    kind: 'report',
    prompt,
    schedule: schedule || defaultSchedule,
    identity,
  };
  // User-selected output format; the research template defaults to PDF (the
  // "about right" shape). Omitted when falsy so the sealed definition stays
  // byte-identical to the legacy text shape if a caller opts out.
  if (outputFormat) fragment.outputFormat = outputFormat;
  if (sourceChatId !== undefined) fragment.sourceChatId = sourceChatId;
  return fragment;
}

module.exports = {
  composeQuery,
  composeIdentity,
  advisory,
  feed,
  identityKey,
  safeTerm,
  ramClass,
  composeBenchmarkResearch,
};