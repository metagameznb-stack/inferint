'use strict';
// Credential scanner — the detection + indirection half of the chat-credential
// safe handoff (docs/secrets-policy.md).
//
// scan(text, put): finds credential-shaped content in chat input, hands each
// secret to a vault callback as put(alias, secret), and rewrites the message to
// carry non-secret [[vault:<alias>]] references instead of the raw secret.
// resolve(text, get): turns those references back into secrets at point of use.
//
// The [[vault:...]] marker deliberately avoids every trigger keyword used below
// (and the query-param overlaps) so an inserted reference is never re-scanned.
// Pattern families mirror the audit-ledger redaction in observability/journal.cjs.
// Nothing here stores a secret; the caller supplies the OS-protected vault.
const crypto = require('node:crypto');

const ALIAS_PREFIX = 'chat-';
const REFERENCE = /\[\[vault:(chat-[A-Za-z0-9]+)\]\]/g;

// Whole-token secrets with a known provider prefix, plus JWTs.
const TOKENS = [
  /\b(?:sk-ant-|sk-|ghp_|gho_|ghu_|ghs_|ghr_|github_pat_|xox[baprs]-|AKIA|ASIA|AIza|ya29\.)[A-Za-z0-9._-]{8,}/g,
  /\bey[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/g,
];
// key=value / key: value credential assignments (keep the label, swap the value).
// Covers query-string secrets too, since "?api_key=<value>" matches "api_key=...".
// NOTE: no optional-quote backreference (\2) — it made the value group fail to
// match when the secret sat at end-of-string. Quoted values are handled by the
// alternation instead; the unquoted branch excludes whitespace/quotes/delimiters.
const ASSIGNMENT = /\b((?:api[_-]?key|apikey|token|secret|password|passwd|pwd|access[_-]?key|private[_-]?key|credential)\s*[:=]\s*)(?:"([^"\s]{6,})"|'([^'\s]{6,})'|([^\s"',;]{6,}))/gi;
// URL userinfo: swap the password between the user and the @.
const USERINFO = /\b(https?:\/\/[^/\s:@]+:)([^/\s@]+)(@)/g;

function newAlias() { return ALIAS_PREFIX + crypto.randomBytes(8).toString('hex'); }

// Scan text; for every detected secret call put(alias, secret) and replace it
// with a non-secret reference. Returns { text, findings:[{alias, secret}] }.
function scan(text, put) {
  let out = String(text);
  const findings = [];
  const stash = (secret, keep = '') => {
    if (typeof secret !== 'string' || !secret.length) return keep;
    const alias = newAlias();
    findings.push({ alias, secret });
    if (typeof put === 'function') put(alias, secret);
    return keep + '[[vault:' + alias + ']]';
  };
  // ASSIGNMENT first: a "api_key=<value>" pair is captured whole by the label rule;
  // if TOKENS ran first it would replace the token and leave ASSIGNMENT to match
  // the inserted reference (double-count). USERINFO last, nothing re-scans it.
  // Groups: 1=label, 2=double-quoted value, 3=single-quoted value, 4=unquoted.
  out = out.replace(ASSIGNMENT, (m, label, dq, sq, uq) => {
    const value = dq !== undefined ? dq : (sq !== undefined ? sq : uq);
    return stash(value, label);
  });
  for (const re of TOKENS) out = out.replace(re, (m) => stash(m));
  out = out.replace(USERINFO, (m, head, password, at) => stash(password, head) + at);
  return { text: out, findings };
}

// Point of use: turn [[vault:<alias>]] references back into secrets via
// get(alias). Unknown aliases are left as-is; a value is never invented.
function resolve(text, get) {
  return String(text).replace(REFERENCE, (m, alias) => {
    const value = typeof get === 'function' ? get(alias) : null;
    return typeof value === 'string' && value.length ? value : m;
    });
}

module.exports = { scan, resolve, newAlias, ALIAS_PREFIX };