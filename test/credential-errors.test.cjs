'use strict';
// Credential-failure taxonomy: each real adapter/service throw maps to an honest
// kind + recovery. Unknown failures keep the raw message (never fabricated).
const test = require('node:test'),
  assert = require('node:assert/strict');
const { classifyChannelFailure, KINDS, RECOVERY } = require('../src/channels/credential-errors.cjs');

test('missing vault credential classifies as missing', () => {
  const f = classifyChannelFailure(
    Error('Channel credential missing; store it in the vault under alias channel:abc-123'),
  );
  assert.equal(f.kind, 'missing');
  assert.match(f.recovery, /vault/i);
});

test('malformed credential JSON classifies as malformed', () => {
  for (const m of [
    'Email credential must be JSON {host, user, pass|oauth2, smtpHost?, smtpPort?}',
    'Email credential needs host and user',
    'Email credential needs pass (app password) or oauth2 (XOAUTH2 token)',
  ]) {
    assert.equal(classifyChannelFailure(Error(m)).kind, 'malformed', m);
  }
});

test('rotated credential classifies as rotated', () => {
  const f = classifyChannelFailure(Error('Channel credential rotated; reconnect before delivering'));
  assert.equal(f.kind, 'rotated');
  assert.match(f.recovery, /reconnect/i);
});

test('provider auth rejection classifies as auth-rejected', () => {
  for (const m of [
    'IMAP login rejected: a2 NO [AUTHENTICATIONFAILED] Invalid credentials',
    'IMAP XOAUTH2 rejected: a2 NO',
    'SMTP login rejected',
    'SMTP XOAUTH2 rejected',
  ]) {
    assert.equal(classifyChannelFailure(Error(m)).kind, 'auth-rejected', m);
  }
});

test('expired token classifies as token-expired', () => {
  const f = classifyChannelFailure(Error('IMAP XOAUTH2 rejected: token expired'));
  assert.equal(f.kind, 'token-expired');
  assert.match(f.recovery, /re-authorize/i);
});

test('transport failures classify as network', () => {
  for (const m of [
    'IMAP timeout: UID FETCH',
    'IMAP greeting timeout',
    'connect ECONNREFUSED 127.0.0.1:993',
    'getaddrinfo ENOTFOUND smtp.example.com',
  ]) {
    assert.equal(classifyChannelFailure(Error(m)).kind, 'network', m);
  }
});

test('unavailable channels classify as unavailable', () => {
  for (const m of [
    'No adapter registered for channel abc',
    'Adapter platform mismatch: configured email, adapter is telegram',
    'Channel is disabled',
    'Channel capability gate is off for email',
  ]) {
    assert.equal(classifyChannelFailure(Error(m)).kind, 'unavailable', m);
  }
});

test('unrecognised failures stay unknown and keep the raw message', () => {
  const raw = 'Channel is not connected';
  const f = classifyChannelFailure(Error(raw));
  assert.equal(f.kind, 'unknown');
  assert.equal(f.message, raw);
  assert.ok(f.recovery);
});

test('an explicit error.kind wins over message inference', () => {
  const err = Error('something odd');
  err.kind = 'network';
  assert.equal(classifyChannelFailure(err).kind, 'network');
});

test('an invalid explicit kind falls back to inference', () => {
  const err = Error('Channel credential rotated; reconnect');
  err.kind = 'not-a-kind';
  assert.equal(classifyChannelFailure(err).kind, 'rotated');
});

test('every kind has a non-empty recovery and the classifier never invents content', () => {
  for (const k of KINDS) assert.ok(RECOVERY[k] && RECOVERY[k].trim(), k);
  const f = classifyChannelFailure(Error('IMAP login rejected'));
  assert.deepEqual(Object.keys(f).sort(), ['kind', 'message', 'recovery']);
  assert.equal(f.message, 'IMAP login rejected');
});