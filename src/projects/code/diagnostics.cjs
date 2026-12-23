'use strict';
// UA-P01 stage 1: semantic coding diagnostics contract (Dec 4 Stage 1 scope,
// additive — the syntax-only mapper is untouched). Baselines are keyed to
// the source revision (the F03 revision-keying pattern); a fresh analysis
// whose revision differs is DISCARDED, never compared. Introduced/resolved/
// persistent errors are compared deterministically; pre-existing errors are
// distinguished from new ones. Waits are bounded: a timeout reports
// INCOMPLETE coverage — never a "zero errors" claim. Language-service
// providers are approved before execution; opening a repo authorizes nothing.
const SEVERITIES = Object.freeze(['error', 'warning', 'info', 'note']);
const MAX_ROWS = 500;

const boundedText = (value, max, label) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max || value.includes('\0'))
    throw Error('Invalid ' + label);
  return value.trim();
};

function normalizeDiagnostics(rows) {
  if (!Array.isArray(rows) || rows.length > MAX_ROWS)
    throw Error('Invalid diagnostics rows');
  return rows.map((row) => {
    if (!row || typeof row !== 'object') throw Error('Invalid diagnostic row');
    const allowed = new Set(['file', 'line', 'column', 'severity', 'code', 'message']);
    for (const key of Object.keys(row))
      if (!allowed.has(key)) throw Error('Unknown diagnostic field: ' + key);
    if (!SEVERITIES.includes(row.severity))
      throw Error('Invalid diagnostic severity');
    if (!Number.isSafeInteger(row.line) || row.line < 0 || !Number.isSafeInteger(row.column) || row.column < 0)
      throw Error('Invalid diagnostic position');
    return Object.freeze({
      file: boundedText(row.file, 1024, 'diagnostic file'),
      line: row.line,
      column: row.column,
      severity: row.severity,
      code: row.code === undefined || row.code === null ? '' : boundedText(row.code, 64, 'diagnostic code'),
      message: boundedText(row.message, 500, 'diagnostic message'),
    });
  });
}

// Deterministic comparison key: (file, code, message). Line numbers shift
// across edits, so they never define identity — only the error itself does.
const keyOf = (row) => row.file + '\u0000' + row.code + '\u0000' + row.message;

function captureBaseline({sourceRef, revision, rows, now = Date.now} = {}) {
  const normalized = normalizeDiagnostics(rows || []);
  if (typeof sourceRef !== 'string' || !sourceRef.trim() || sourceRef.length > 1024)
    throw Error('Invalid source reference');
  if (!Number.isSafeInteger(revision) || revision < 0)
    throw Error('Invalid source revision');
  return Object.freeze({
    sourceRef: sourceRef.trim(),
    revision,
    rows: Object.freeze(normalized),
    capturedAt: now(),
    coverage: 'complete',
  });
}

// Introduced / resolved / persistent, with pre-existing errors distinguished.
// A fresh result whose revision differs from the expected source revision is
// STALE: discarded, never compared.
function analyze({baseline, fresh, expectedRevision}) {
  if (!baseline || typeof baseline !== 'object') throw Error('Invalid baseline');
  if (!fresh || typeof fresh !== 'object') throw Error('Invalid fresh analysis');
  if (fresh.revision !== expectedRevision)
    return {stale: true, discarded: true, reason: 'Source revision changed; stale diagnostics discarded'};
  if (fresh.sourceRef !== baseline.sourceRef)
    return {stale: true, discarded: true, reason: 'Source reference changed; stale diagnostics discarded'};
  const before = new Map((baseline.rows || []).map((row) => [keyOf(row), row]));
  const after = new Map((fresh.rows || []).map((row) => [keyOf(row), row]));
  const introduced = [...after.values()].filter((row) => !before.has(keyOf(row)));
  const resolved = [...before.values()].filter((row) => !after.has(keyOf(row)));
  const persistent = [...after.values()].filter((row) => before.has(keyOf(row)));
  return Object.freeze({
    stale: false,
    introduced: Object.freeze(introduced),
    resolved: Object.freeze(resolved),
    persistent: Object.freeze(persistent),
    coverage: fresh.coverage === 'incomplete' ? 'incomplete' : 'complete',
  });
}

// Bounded waits: a timeout reports INCOMPLETE coverage with no diagnostics
// claim — an unfinished analysis is never evidence of a clean tree.
async function withBoundedWait(provider, request, {timeoutMs = 30000} = {}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600000)
    throw Error('Invalid analysis wait bound');
  if (!provider || typeof provider.analyze !== 'function')
    throw Error('Invalid language-service provider');
  let timer = null;
  try {
    const result = await Promise.race([
      provider.analyze(request),
      new Promise((resolve) => {
        // Deliberately ref'd: unref'ing the timeout would let the event loop drain
        // before it fires when analyze() is the only pending work, so a bounded wait
        // could hang instead of reporting incomplete coverage. The finally clears it.
        timer = setTimeout(() => resolve({timedOut: true}), timeoutMs);
      }),
    ]);
    if (result && result.timedOut)
      return {coverage: 'incomplete', rows: null, reason: 'Analysis timed out; coverage incomplete'};
    return {coverage: 'complete', rows: normalizeDiagnostics((result && result.rows) || []), revision: result && result.revision};
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

// Provider approval seam: opening a repo authorizes nothing. Providers are
// approved explicitly (a grant object); discovery reports availability
// honestly, exactly like the generation registry.
class LanguageServiceRegistry {
  constructor() {
    this.providers = new Map();
  }
  register({name, languages, analyze, approved}) {
    if (typeof name !== 'string' || !name.trim() || name.length > 128)
      throw Error('Invalid provider name');
    if (!Array.isArray(languages) || !languages.length || languages.some((l) => typeof l !== 'string' || !l.trim()))
      throw Error('Invalid provider languages');
    if (typeof analyze !== 'function')
      throw Error('Provider needs an analyze adapter');
    if (approved !== true)
      throw Error('Language-service providers require explicit approval; opening a repo authorizes nothing');
    if (this.providers.has(name))
      throw Error('Provider already registered: ' + name);
    this.providers.set(name, {name, languages: [...languages], analyze, approved: true});
    return {provider: name, registered: true, approved: true};
  }
  discover() {
    return [...this.providers.values()].map((provider) => ({
      provider: provider.name,
      languages: [...provider.languages],
      approved: true,
    }));
  }
  get(name) {
    return this.providers.get(name) || null;
  }
}

module.exports = {normalizeDiagnostics, captureBaseline, analyze, withBoundedWait, LanguageServiceRegistry, SEVERITIES, MAX_ROWS};