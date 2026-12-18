'use strict';
// Central artifact registry guards (workspace feature): one metadata index
// across all conversations, explicit project association, confined paths.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { ArtifactRegistry } = require('../src/storage/artifact-registry.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-artifacts-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'outputs'), { recursive: true });
  return { root, registry: new ArtifactRegistry({ root }) };
}
const uuid = () => crypto.randomUUID();

test('records, lists and persists output artifacts', (t) => {
  const { root, registry } = fixture(t);
  const chatId = uuid(), projectId = uuid();
  const entry = registry.record({ chatId, projectId, kind: 'output', name: 'report.md', relative: path.join('outputs', 'report.md'), bytes: 42 });
  assert.ok(entry.id);
  assert.equal(entry.relative, path.join('outputs', 'report.md'));
  assert.equal(registry.list().length, 1);
  assert.equal(registry.list({ chatId }).length, 1);
  assert.equal(registry.list({ projectId }).length, 1);
  // Reload from disk: the registry is durable metadata.
  const reloaded = new ArtifactRegistry({ root });
  assert.equal(reloaded.list().length, 1);
  assert.equal(reloaded.get(entry.id).projectId, projectId);
});

test('project association is explicit and reversible', (t) => {
  const { registry } = fixture(t);
  const chatId = uuid(), projectId = uuid();
  const entry = registry.record({ chatId, kind: 'input', name: 'doc.pdf', relative: path.join('chat-inputs', chatId, 'x', 'doc.pdf'), bytes: 7 });
  assert.equal(registry.list({ projectId }).length, 0);
  registry.associate({ id: entry.id, projectId });
  assert.equal(registry.list({ projectId }).length, 1);
  registry.associate({ id: entry.id, projectId: null });
  assert.equal(registry.list({ projectId }).length, 0);
  assert.throws(() => registry.associate({ id: entry.id, projectId: 'not-a-uuid' }), /Invalid project/);
});

test('paths are confined to the data root', (t) => {
  const { registry } = fixture(t);
  const chatId = uuid();
  for (const bad of ['../escape.md', 'outputs/../x', '/etc/passwd', 'outputs/']) {
    assert.throws(() => registry.record({ chatId, kind: 'output', name: 'x', relative: bad, bytes: 1 }), /valid relative filename|escapes|Invalid artifact path/i, `should reject ${bad}`);
  }
});

test('re-recording the same path updates instead of duplicating', (t) => {
  const { registry } = fixture(t);
  const chatId = uuid();
  const first = registry.record({ chatId, kind: 'output', name: 'a.txt', relative: path.join('outputs', 'a.txt'), bytes: 1 });
  const second = registry.record({ chatId, kind: 'output', name: 'a.txt', relative: path.join('outputs', 'a.txt'), bytes: 2 });
  assert.equal(first.id, second.id);
  assert.equal(registry.list().length, 1);
  assert.equal(registry.get(first.id).bytes, 2);
});

test('invalid kinds and identities are rejected', (t) => {
  const { registry } = fixture(t);
  const chatId = uuid();
  assert.throws(() => registry.record({ chatId, kind: 'bogus', name: 'x', relative: path.join('outputs', 'x'), bytes: 1 }), /Unknown artifact kind/);
  assert.throws(() => registry.record({ chatId: 'nope', kind: 'output', name: 'x', relative: path.join('outputs', 'x'), bytes: 1 }), /Invalid conversation/);
  assert.throws(() => registry.record({ chatId, kind: 'output', name: '', relative: path.join('outputs', 'x'), bytes: 1 }), /Invalid artifact name/);
  assert.throws(() => registry.record({ chatId, kind: 'output', name: 'x', relative: path.join('outputs', 'x'), bytes: -1 }), /Invalid artifact size/);
});

test('listing respects filters and bounds', (t) => {
  const { registry } = fixture(t);
  const a = uuid(), b = uuid();
  for (let i = 0; i < 5; i++) registry.record({ chatId: a, kind: 'output', name: `f${i}`, relative: path.join('outputs', `f${i}.txt`), bytes: i });
  registry.record({ chatId: b, kind: 'input', name: 'g', relative: path.join('chat-inputs', b, 'g.txt'), bytes: 9 });
  assert.equal(registry.list({ chatId: a }).length, 5);
  assert.equal(registry.list({ chatId: b }).length, 1);
  assert.equal(registry.list({ limit: 2 }).length, 2);
  assert.throws(() => registry.list({ limit: 0 }), /Invalid artifact list limit/);
});