'use strict';
// Channel credential/transport failure taxonomy. Classifies a thrown failure
// into an honest { kind, recovery } pair so the owner sees WHAT went wrong and
// what to do — instead of one flat string where a bad password, an expired OAuth
// token and a dead network look identical. Never echoes credential values; only
// the kind and a fixed recovery hint. Unknown failures keep the raw message
// (honest fallback, never fabricated). Adapters may attach error.kind to be
// explicit; otherwise the message is pattern-matched against real adapter throws.
const KINDS = Object.freeze([
  'missing',
  'malformed',
  'rotated',
  'auth-rejected',
  'token-expired',
  'network',
  'unavailable',
  'unknown',
]);

const RECOVERY = Object.freeze({
  missing:
    'Store this channel’s credential in the vault (Channels → Add channel → Credential), then reconnect.',
  malformed:
    'The credential is not valid. It must be JSON like {host, user, pass} or {host, user, oauth2}. Re-enter it.',
  rotated:
    'The stored credential changed since this channel connected. Reconnect it to pick up the new one.',
  'auth-rejected':
    'The provider rejected the credential. Check the app password, or re-authorize the account.',
  'token-expired':
    'The access token expired. Re-authorize this account to get a fresh one.',
  network:
    'Could not reach the server. Check the host and port and your connectivity, then reconnect.',
  unavailable:
    'This channel cannot run right now. See the reason shown for details.',
  unknown: 'The channel failed. See the message for details.',
});

// Ordered, most-specific-first. Each pattern targets real adapter/service throws.
function inferKind(message) {
  const m = String(message || '').toLowerCase();
  if (/rotated/.test(m)) return 'rotated';
  if (/expired/.test(m)) return 'token-expired';
  if (/credential missing|no credential|credential.*missing|missing.*credential/.test(m))
    return 'missing';
  if (
    /must be json|needs host|needs pass|credential needs|missing required/.test(m)
  )
    return 'malformed';
  if (
    /rejected|unauthorized|forbidden|authentication failed|invalid token|invalid credentials|\b401\b|\b403\b|\b535\b/.test(
      m,
    )
  )
    return 'auth-rejected';
  if (
    /timeout|econnrefused|enotfound|econnreset|etimedout|eai_again|ehostunreach|connection refused|connection closed|greeting/.test(
      m,
    )
  )
    return 'network';
  if (/no adapter registered|platform mismatch|is disabled|gate is off/.test(m))
    return 'unavailable';
  return 'unknown';
}

function classifyChannelFailure(error) {
  const message = String((error && error.message) || error || '');
  const explicit =
    error && typeof error.kind === 'string' && KINDS.includes(error.kind)
      ? error.kind
      : null;
  const kind = explicit || inferKind(message);
  return { kind, message, recovery: RECOVERY[kind] || RECOVERY.unknown };
}

module.exports = { classifyChannelFailure, KINDS, RECOVERY };