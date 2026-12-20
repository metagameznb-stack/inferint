'use strict';
// UA-T02: explicit lifecycle state machine for the canonical task projection.
// Storage vocabulary stays the existing one (see
// docs/plans/2026-12-20-t02-lifecycle-seam-map.md); `paused` and `verifying`
// are the only additions. Transitions are explicit, waiting states require
// typed wait reasons, wakes out of waiting/paused require authorization, and
// terminal states are final. Authorization policy is host-side; the runtime
// pins the shape so an unauthorized or duplicate wake can never mutate state.

const STATES = Object.freeze([
  'planned',
  'active',
  'blocked',
  'paused',
  'interrupted',
  'recovering',
  'needs_review',
  'verifying',
  'complete',
  'cancelled',
]);
const WAIT_REASONS = Object.freeze([
  'timer',
  'resource',
  'network',
  'user_approval',
  'gui_session',
  'uncertain_effect',
]);
const TERMINAL = Object.freeze(['complete', 'cancelled']);
// States whose only forward move is an authorized wake back to the queue.
const WAKE_STATES = Object.freeze(['blocked', 'paused']);

const TRANSITIONS = Object.freeze({
  planned: Object.freeze(['active', 'cancelled']),
  active: Object.freeze([
    'blocked',
    'paused',
    'interrupted',
    'verifying',
    'needs_review',
    'complete',
    'cancelled',
  ]),
  blocked: Object.freeze(['planned', 'cancelled']),
  paused: Object.freeze(['planned', 'cancelled']),
  interrupted: Object.freeze(['recovering', 'needs_review', 'cancelled']),
  recovering: Object.freeze([
    'active',
    'blocked',
    'interrupted',
    'needs_review',
    'complete',
    'cancelled',
  ]),
  needs_review: Object.freeze(['active', 'complete', 'cancelled']),
  verifying: Object.freeze([
    'complete',
    'planned',
    'blocked',
    'interrupted',
    'cancelled',
  ]),
  complete: Object.freeze([]),
  cancelled: Object.freeze([]),
});

function isTerminal(status) {
  return TERMINAL.includes(status);
}

function assertStatus(status) {
  if (!STATES.includes(status))
    throw Error('Unknown lifecycle state: ' + status);
  return status;
}

function assertWaitReason(reason) {
  if (!WAIT_REASONS.includes(reason))
    throw Error(
      'Typed wait reason required; allowed: ' + WAIT_REASONS.join(', '),
    );
  return reason;
}

// Legal transition check. Wakes out of waiting/paused states require an
// explicit authorization marker carrying a reason; a duplicate wake (no
// authorization) is refused rather than silently re-queueing work.
function assertTransition(from, to, {wake} = {}) {
  assertStatus(from);
  assertStatus(to);
  const allowed = TRANSITIONS[from];
  if (!allowed.includes(to))
    throw Error('Illegal lifecycle transition: ' + from + ' -> ' + to);
  if (WAKE_STATES.includes(from) && to === 'planned') {
    if (
      !wake ||
      wake.authorized !== true ||
      typeof wake.reason !== 'string' ||
      !wake.reason.trim()
    )
      throw Error(
        'Wakes out of waiting/paused require an authorized wake with a reason',
      );
  }
  return true;
}

module.exports = {
  STATES,
  WAIT_REASONS,
  TERMINAL,
  WAKE_STATES,
  TRANSITIONS,
  isTerminal,
  assertStatus,
  assertWaitReason,
  assertTransition,
};