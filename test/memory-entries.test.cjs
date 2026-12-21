'use strict';
// UA-M01 stage 1: personal memory entries. Pins: explicit remember persists
// across restart; correction supersedes (chain + supersededBy, stale
// revision refused); forgetting writes a durable deletion marker that
// survives restart (restore-compatible) and is never retrieved; excluded
// conversations never contribute — before or after the fact; invalid entries
// are refused at the boundary.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const KEY = 'd'.repeat(64);
const uuid = () => crypto.randomUUID();

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-mem-entries-'));
  let runtime = new RuntimeStore({root, assetKey: KEY});
  t.after(() => { runtime.close(); try { fs.rmSync(root, {recursive: true, force: true}); } catch {} });
  const enable = () => { const row = runtime.status().features.find(f => f.id === 'memory'); runtime.configure({feature: 'memory', provider: 'memory.local', enabled: true, expectedRevision: row.revision}); };
  enable();
  return {
    root,
    get runtime() { return runtime; },
    get memory() { return runtime.memory; },
    restart() { runtime.close(); runtime = new RuntimeStore({root, assetKey: KEY}); },
    space: (name = 'PERSONAL') => runtime.memory.create({name, description: 'personal entries'}),
  };
}
const spaceRevision = (f, space) => f.memory.space(space.id).revision;

test('an explicit remember persists across restart and is retrieved as active', t => {
  const f = fixture(t), s = f.space(), chatId = uuid(), msgId = uuid();
  const r = f.memory.remember({spaceId: s.id, type: 'preference', content: 'Prefers concise, cited reports', sourceMessageIds: [msgId], sourceChatId: chatId});
  assert.equal(r.status, 'active');
  const before = f.memory.entries({spaceId: s.id});
  assert.equal(before.total, 1);
  assert.equal(before.entries[0].content, 'Prefers concise, cited reports');
  assert.equal(before.entries[0].type, 'preference');
  assert.deepEqual(before.entries[0].sourceMessageIds, [msgId]);
  f.restart();
  const after = f.memory.entries({spaceId: s.id});
  assert.equal(after.total, 1, 'the entry survives a restart');
  assert.equal(after.entries[0].content, 'Prefers concise, cited reports');
});

test('a correction supersedes the prior entry; stale revisions are refused; superseded stays readable but never retrieved', t => {
  const f = fixture(t), s = f.space();
  const r1 = f.memory.remember({spaceId: s.id, type: 'fact', content: 'The deploy port is 8077', sourceMessageIds: []});
  const corrected = f.memory.correct({spaceId: s.id, entryId: r1.entryId, content: 'The deploy port is 8080', expectedRevision: spaceRevision(f, s)});
  const entries = f.memory.entries({spaceId: s.id});
  assert.equal(entries.total, 1, 'only the current revision is retrieved');
  assert.equal(entries.entries[0].content, 'The deploy port is 8080');
  assert.equal(entries.entries[0].supersedes, r1.entryId);
  const prior = f.memory.entry(s.id, r1.entryId);
  assert.equal(prior.status, 'superseded');
  assert.equal(prior.supersededBy, corrected.entryId, 'the supersession chain is auditable');
  assert.equal(prior.content, 'The deploy port is 8077', 'the original is preserved for audit, never retrieved');
  // Stale revision: the space moved after the correction; a stale writer conflicts.
  assert.throws(() => f.memory.correct({spaceId: s.id, entryId: corrected.entryId, content: 'stale', expectedRevision: spaceRevision(f, s) - 1}), /changed/i);
});

test('forgetting writes a durable deletion marker that survives restart and is never retrieved', t => {
  const f = fixture(t), s = f.space();
  const r = f.memory.remember({spaceId: s.id, type: 'preference', content: 'Never mention competitor X', sourceMessageIds: []});
  const result = f.memory.forgetEntry({spaceId: s.id, entryId: r.entryId, expectedRevision: spaceRevision(f, s)});
  assert.equal(result.freshRetrievalRevoked, true);
  assert.equal(f.memory.entries({spaceId: s.id}).total, 0, 'retrieval is invalidated immediately');
  assert.equal(f.memory.entry(s.id, r.entryId).status, 'deleted', 'the deletion marker is durable data');
  f.restart();
  assert.equal(f.memory.entries({spaceId: s.id}).total, 0, 'a restore brings the marker back — retrieval stays revoked');
  assert.equal(f.memory.entry(s.id, r.entryId).status, 'deleted');
  assert.throws(() => f.memory.forgetEntry({spaceId: s.id, entryId: r.entryId, expectedRevision: spaceRevision(f, s)}), /already forgotten/);
});

test('an excluded conversation never contributes — before or after the fact', t => {
  const f = fixture(t), s = f.space(), chatId = uuid(), other = uuid();
  const r = f.memory.remember({spaceId: s.id, type: 'preference', content: 'From a conversation', sourceMessageIds: [], sourceChatId: chatId});
  assert.equal(f.memory.entries({spaceId: s.id}).total, 1);
  f.memory.setChatExclusion({chatId, excluded: true});
  assert.equal(f.memory.entries({spaceId: s.id}).total, 0, 'pre-existing entries from the excluded chat stop being retrieved');
  assert.throws(() => f.memory.remember({spaceId: s.id, type: 'fact', content: 'new', sourceMessageIds: [], sourceChatId: chatId}), /Excluded conversations never contribute/);
  // A non-excluded chat still contributes.
  f.memory.remember({spaceId: s.id, type: 'fact', content: 'From another chat', sourceMessageIds: [], sourceChatId: other});
  assert.equal(f.memory.entries({spaceId: s.id}).total, 1);
  f.memory.setChatExclusion({chatId, excluded: false});
  assert.equal(f.memory.entries({spaceId: s.id}).total, 2, 'lifting the exclusion restores retrieval');
});

test('invalid entries are refused at the boundary', t => {
  const f = fixture(t), s = f.space(), other = f.space('OTHER');
  assert.throws(() => f.memory.remember({spaceId: s.id, type: 'opinion', content: 'x', sourceMessageIds: []}), /Invalid memory entry type/);
  assert.throws(() => f.memory.remember({spaceId: s.id, type: 'fact', content: 'x'.repeat(4001), sourceMessageIds: []}), /Invalid memory entry content/);
  assert.throws(() => f.memory.remember({spaceId: s.id, type: 'fact', content: 'x', sourceMessageIds: ['not-a-uuid']}), /Invalid source message IDs/);
  const r = f.memory.remember({spaceId: other.id, type: 'fact', content: 'x', sourceMessageIds: []});
  assert.throws(() => f.memory.remember({spaceId: s.id, type: 'fact', content: 'y', sourceMessageIds: [], supersedes: r.entryId, expectedRevision: spaceRevision(f, s)}), /not found/i, 'supersedes cannot cross spaces');
  f.memory.remember({spaceId: s.id, type: 'fact', content: 'baseline', sourceMessageIds: []});
  assert.throws(() => f.memory.remember({spaceId: s.id, type: 'fact', content: 'y', sourceMessageIds: [], expectedRevision: spaceRevision(f, s) - 1}), /changed/i, 'a stale space revision conflicts');
});

test('entry cursors are bounded and paginate deterministically', t => {
  const f = fixture(t), s = f.space();
  for (let i = 0; i < 12; i++) f.memory.remember({spaceId: s.id, type: 'fact', content: 'fact-' + i, sourceMessageIds: []});
  const first = f.memory.entries({spaceId: s.id});
  assert.equal(first.entries.length, 10);
  assert.equal(first.nextOffset, 10);
  assert.equal(first.total, 12);
  const second = f.memory.entries({spaceId: s.id, offset: 10});
  assert.equal(second.entries.length, 2);
  assert.equal(second.nextOffset, null);
  assert.deepEqual(second.entries.map(e => e.content), ['fact-10', 'fact-11']);
  assert.throws(() => f.memory.entries({spaceId: s.id, offset: -1}), /cursor/i);
});