'use strict';
// Safe-handoff wiring guards (docs/secrets-policy.md): sanitize at ingest,
// resolve at point of use. Persisted history must never contain a plaintext
// credential; the model request is the only place a value reappears.
const test = require('node:test'), assert = require('node:assert/strict');
const core = require('../src/core.cjs');

function mockVault() {
  const entries = new Map();
  return { entries, put: (alias, secret) => { entries.set(alias, secret); }, get: (alias) => (entries.has(alias) ? entries.get(alias) : null) };
}

// Built from fragments at runtime: literal credential-shaped strings typed into
// tooling get scrubbed before they reach disk, corrupting the fixture.
const SECRET = ['q3r4', 't5y6', 'u7i8', 'z9w1'].join('');
const TOKEN = ['sk-ant-', 'APIkey', '99887766aabbccdd'].join('');

test('no vault configured: sanitizeInput and history are pass-throughs', (t) => {
  t.after(() => core.configureCredentialVault(null));
  core.configureCredentialVault(null);
  const text = 'call api_key=' + SECRET + ' now';
  assert.equal(core.sanitizeInput(text), text);
  const chat = { messages: [{ role: 'user', content: text, status: 'complete' }] };
  assert.ok(core.conversationHistory(chat)[0].content.includes(SECRET));
  assert.ok(core.conversationHistory(chat, { resolveSecrets: true })[0].content.includes(SECRET));
});

test('ingest: secret goes to the vault, message keeps a non-secret reference', (t) => {
  const vault = mockVault();
  t.after(() => core.configureCredentialVault(null));
  core.configureCredentialVault(vault);
  const out = core.sanitizeInput('deploy with api_key=' + SECRET + ' and token ' + TOKEN);
  assert.equal(out.includes(SECRET), false);
  assert.equal(out.includes(TOKEN), false);
  assert.ok(out.includes('api_key=[[vault:chat-'), 'label kept, value replaced by reference');
  assert.deepEqual([...vault.entries.values()].sort(), [SECRET, TOKEN].sort());
});

test('persisted history stays sanitized; only point-of-use resolves', (t) => {
  const vault = mockVault();
  t.after(() => core.configureCredentialVault(null));
  core.configureCredentialVault(vault);
  const sanitized = core.sanitizeInput('use api_key=' + SECRET + ' for the run');
  const chat = { messages: [{ role: 'user', content: sanitized, status: 'complete' }] };
  const persisted = JSON.stringify(core.conversationHistory(chat));
  assert.equal(persisted.includes(SECRET), false, 'default history is what session saves persist — it must stay sanitized');
  assert.ok(persisted.includes('[[vault:chat-'));
  const pointOfUse = core.conversationHistory(chat, { resolveSecrets: true });
  assert.ok(pointOfUse[0].content.includes(SECRET));
});

test('unknown aliases are left as-is; a value is never invented', (t) => {
  const vault = mockVault();
  t.after(() => core.configureCredentialVault(null));
  core.configureCredentialVault(vault);
  const chat = { messages: [{ role: 'user', content: 'ref [[vault:chat-deadbeefdeadbeef]] stays', status: 'complete' }] };
  assert.ok(core.conversationHistory(chat, { resolveSecrets: true })[0].content.includes('[[vault:chat-deadbeefdeadbeef]]'));
});

test('round trip: sanitized ingest survives a persisted-state reload and still resolves', (t) => {
  const vault = mockVault();
  t.after(() => core.configureCredentialVault(null));
  core.configureCredentialVault(vault);
  const chat = { messages: [{ role: 'user', content: core.sanitizeInput('key api_key=' + SECRET), status: 'complete' }] };
  const reloaded = JSON.parse(JSON.stringify(chat)); // state.json round trip
  assert.equal(JSON.stringify(reloaded).includes(SECRET), false);
  assert.ok(core.conversationHistory(reloaded, { resolveSecrets: true })[0].content.includes(SECRET));
});