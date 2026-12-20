'use strict';
// UA-C03 stage 1: typed durable control cards. Pins the typed payload contract
// for the two native control surfaces (capability-operation-review dialog,
// recovery cards). These tests also pin that the contract mirrors the native
// guards (outcome enum, note bounds, revision guard) and never claims authority.
const test = require('node:test'), assert = require('node:assert/strict');
const {CARD_KINDS, OUTCOMES, PENDING_KINDS, buildCard, validateCard} = require('../src/control/cards.cjs');

const review = (over = {}) => ({
  jobId: 'job-1', feature: 'web', expectedUpdated: 'rev-3',
  outcome: 'completed', note: 'Verified the connector outcome by hand.', ...over,
});
const recovery = (over = {}) => ({
  chatId: 'chat-1', canContinue: false,
  pending: [{pendingId: 'p1', callId: 'c1', name: 'cap_x', kind: 'capability'}], ...over,
});

test('card kinds are the two native control surfaces', t => {
  assert.deepEqual([...CARD_KINDS], ['capability-operation-review', 'recovery']);
  assert.deepEqual([...OUTCOMES], ['completed', 'failed', 'cancelled']);
  assert.deepEqual([...PENDING_KINDS], ['task', 'capability']);
  assert.throws(() => buildCard('mystery', {}), /Unknown control card kind/);
});

test('operation-review card is typed, frozen, and mirrors the native guards', t => {
  const card = buildCard('capability-operation-review', review());
  assert.equal(card.kind, 'capability-operation-review');
  assert.equal(card.outcome, 'completed');
  assert.equal(card.expectedUpdated, 'rev-3', 'revision guard preserved');
  assert.ok(Object.isFrozen(card));
  // outcome enum (native: completed|failed|cancelled)
  assert.throws(() => buildCard('capability-operation-review', review({outcome: 'done'})), /outcome/);
  // note bounds (native: trimmed >= 20, raw <= 4000)
  assert.throws(() => buildCard('capability-operation-review', review({note: 'too short'})), /20-4000/);
  assert.throws(() => buildCard('capability-operation-review', review({note: 'x'.repeat(4001)})), /20-4000/);
  // expectedUpdated revision guard is required
  assert.throws(() => buildCard('capability-operation-review', review({expectedUpdated: undefined})), /expectedUpdated/);
  assert.throws(() => buildCard('capability-operation-review', review({expectedUpdated: null})), /expectedUpdated/);
  // identities required
  assert.throws(() => buildCard('capability-operation-review', review({jobId: ''})), /jobId/);
  assert.throws(() => buildCard('capability-operation-review', review({feature: ''})), /feature/);
});

test('recovery card is typed, frozen, and validates pending entries', t => {
  const card = buildCard('recovery', recovery());
  assert.equal(card.kind, 'recovery');
  assert.equal(card.canContinue, false);
  assert.equal(card.pending.length, 1);
  assert.ok(Object.isFrozen(card) && Object.isFrozen(card.pending));
  assert.throws(() => buildCard('recovery', recovery({canContinue: 'no'})), /canContinue/);
  assert.throws(() => buildCard('recovery', recovery({chatId: ''})), /chatId/);
  assert.throws(() => buildCard('recovery', recovery({pending: [{pendingId: 'p', callId: 'c', name: 'n', kind: 'shell'}]})), /pending kind/);
  assert.throws(() => buildCard('recovery', recovery({pending: 'not-a-list'})), /pending list/);
});

test('cardId is auto-assigned when absent and honored when supplied', t => {
  const a = buildCard('capability-operation-review', review());
  assert.ok(typeof a.cardId === 'string' && a.cardId.length > 0);
  const b = buildCard('recovery', recovery({cardId: 'card-fixed'}));
  assert.equal(b.cardId, 'card-fixed');
});

test('validateCard round-trips an inbound payload to a normalized frozen card', t => {
  const inbound = buildCard('capability-operation-review', review());
  const plain = JSON.parse(JSON.stringify(inbound)); // simulate portal -> desktop transport
  const out = validateCard(plain);
  assert.deepEqual({...out}, {...inbound});
  assert.ok(Object.isFrozen(out));
  assert.throws(() => validateCard({kind: 'capability-operation-review', jobId: 'j', feature: 'web', expectedUpdated: 'r1'}), /outcome/);
  assert.throws(() => validateCard(null), /Invalid control card/);
});

test('cards are durable: JSON round-trip preserves the typed contract', t => {
  for (const [kind, data] of [['capability-operation-review', review()], ['recovery', recovery()]]) {
    const card = buildCard(kind, data);
    const revived = validateCard(JSON.parse(JSON.stringify(card)));
    assert.deepEqual({...revived}, {...card}, kind + ' survives serialization');
  }
});