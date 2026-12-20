'use strict';
// UA-C03 stage 1: typed durable control cards. Inferint's two native control
// surfaces — the capability-operation-review dialog (main.cjs) and the recovery
// cards (recovery-service.cjs + renderer) — become typed, validated,
// JSON-serializable payloads so the desktop and the portal can render from one
// contract. Cards NEVER grant or replace authority: the native dialogs/reports
// remain the sole authority (spec constraint). The guards deliberately mirror
// the native rules so the contract cannot drift from the authority.
const crypto = require('node:crypto');

const CARD_KINDS = Object.freeze(['capability-operation-review', 'recovery']);
const OUTCOMES = Object.freeze(['completed', 'failed', 'cancelled']);
// Recovery blocker kinds, faithful to recovery-service.cjs blockers():
// checkpoint / capability / task / journal / delivery.
const PENDING_KINDS = Object.freeze(['checkpoint', 'capability', 'task', 'journal', 'delivery']);

const nonEmpty = (value, label) => {
  if (typeof value !== 'string' || !value.trim()) throw Error('Invalid ' + label);
  return value;
};

function pending(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry))
    throw Error('Invalid pending operation');
  const {kind, id, label, callId = null, pendingId = null} = entry;
  if (!PENDING_KINDS.includes(kind)) throw Error('Invalid pending kind');
  nonEmpty(id, 'id');
  nonEmpty(label, 'label');
  if (callId !== null) nonEmpty(callId, 'callId');
  if (pendingId !== null) nonEmpty(pendingId, 'pendingId');
  return Object.freeze({kind, id, label, callId, pendingId});
}

function buildCard(kind, data) {
  if (!CARD_KINDS.includes(kind)) throw Error('Unknown control card kind');
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw Error('Invalid control card data');
  const cardId =
    data.cardId !== undefined ? nonEmpty(data.cardId, 'cardId') : crypto.randomUUID();
  if (kind === 'capability-operation-review') {
    const {jobId, feature, expectedUpdated, outcome, note} = data;
    nonEmpty(jobId, 'jobId');
    nonEmpty(feature, 'feature');
    // expectedUpdated is the revision guard the native handler compares against
    // job.updated; it must be present and a primitive (string or number).
    if (
      expectedUpdated === undefined ||
      expectedUpdated === null ||
      (typeof expectedUpdated !== 'string' && typeof expectedUpdated !== 'number')
    )
      throw Error('Invalid expectedUpdated revision guard');
    if (!OUTCOMES.includes(outcome)) throw Error('Invalid outcome');
    // Mirror the native note rule exactly: trimmed length >= 20, raw length <= 4000.
    if (typeof note !== 'string' || note.trim().length < 20 || note.length > 4000)
      throw Error('Note must be 20-4000 characters');
    return Object.freeze({kind, cardId, jobId, feature, expectedUpdated, outcome, note});
  }
  // recovery
  const {chatId, canContinue, pending: list = []} = data;
  nonEmpty(chatId, 'chatId');
  if (typeof canContinue !== 'boolean') throw Error('Invalid canContinue');
  if (!Array.isArray(list)) throw Error('Invalid pending list');
  return Object.freeze({kind, cardId, chatId, canContinue, pending: Object.freeze(list.map(pending))});
}

// Same checks for an inbound payload (e.g. portal -> desktop). Rebuilds and
// returns the frozen card so callers get a normalized, immutable value.
function validateCard(card) {
  if (!card || typeof card !== 'object' || Array.isArray(card))
    throw Error('Invalid control card');
  return buildCard(card.kind, card);
}

// Producer: build a typed recovery card from a recovery-service status report
// ({chatId, canContinue, blockers}). Blockers map 1:1 to pending entries
// (kind/id/label required; callId/pendingId optional, faithful to
// recovery-service.cjs blockers()). This is the single typed source the desktop
// renderer and the portal read from, so both surfaces render identical cards.
function fromRecoveryReport(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report))
    throw Error('Invalid recovery report');
  const {chatId, canContinue, blockers = []} = report;
  if (!Array.isArray(blockers)) throw Error('Invalid recovery blockers');
  return buildCard('recovery', {
    chatId,
    canContinue,
    pending: blockers.map((b) => ({
      kind: b.kind,
      id: b.id,
      label: b.label,
      callId: b.callId ?? null,
      pendingId: b.pendingId ?? null,
    })),
  });
}

module.exports = {
  CARD_KINDS, OUTCOMES, PENDING_KINDS, buildCard, validateCard, fromRecoveryReport,
};