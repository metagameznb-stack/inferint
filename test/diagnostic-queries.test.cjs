'use strict';
// UA-L02: bounded read-only diagnostic queries. Pins the query contract the
// desktop exposes (diagnostics-events / diagnostics-status): hard limits on
// page size and cursors, validated kind filters, evidence integrity that
// fails closed, and a read-only invariant — no query mutates the journal.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {Journal} = require('../src/observability/journal.cjs');
function root(t) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-diagq-')); t.after(() => { try { fs.rmSync(dir, {recursive: true, force: true}); } catch {} }); return dir; }
function seeded(t, count = 5) {
  const dir = root(t), j = new Journal(dir);
  for (let i = 0; i < count; i++) j.append('test.query', {i});
  return {dir, j};
}

test('page size is hard-bounded: 1..200, everything else refused', t => {
  const {j} = seeded(t, 3);
  assert.throws(() => j.events({limit: 201}), /cursor/);
  assert.throws(() => j.events({limit: 0}), /cursor/);
  assert.throws(() => j.events({limit: -1}), /cursor/);
  assert.throws(() => j.events({limit: 1.5}), /cursor/);
  assert.throws(() => j.events({limit: '10'}), /cursor/);
  assert.equal(j.events({limit: 1}).length, 1);
  assert.equal(j.events({limit: 200}).length, 3, 'bounded upper limit still returns everything available');
});

test('cursors are bounded and paginate deterministically', t => {
  const {j} = seeded(t, 5);
  assert.throws(() => j.events({after: -1}), /cursor/);
  assert.throws(() => j.events({after: 1.5}), /cursor/);
  assert.throws(() => j.events({after: '0'}), /cursor/);
  const first = j.events({after: 0, limit: 2});
  assert.equal(first.length, 2);
  const second = j.events({after: first.at(-1).seq, limit: 2});
  assert.equal(second.length, 2);
  assert.ok(second[0].seq > first.at(-1).seq, 'pagination moves strictly forward');
  const third = j.events({after: second.at(-1).seq, limit: 2});
  assert.equal(third.length, 1, 'cursor past the end yields the remainder, not an error');
});

test('kind filters are validated; unknown or malformed kinds are refused', t => {
  const {j} = seeded(t, 3);
  j.append('other.kind', {});
  assert.throws(() => j.events({kind: 'bad kind'}), /kind/);
  assert.throws(() => j.events({kind: 'x'.repeat(161)}), /kind/);
  assert.throws(() => j.events({kind: 42}), /kind/);
  // An empty kind is explicitly "no filter", not a malformed filter.
  assert.equal(j.events({kind: ''}).length, 4);
  assert.ok(j.events({kind: 'test.query'}).every(r => r.kind === 'test.query'));
  assert.throws(() => j.events({latest: 'DESC'}), /ordering/);
});

test('evidence queries are bounded, deduplicated and fail closed on damage', t => {
  const {dir, j} = seeded(t, 3);
  const ids = j.events({limit: 3}).map(r => r.id);
  assert.throws(() => j.evidence([]), /identifiers/);
  assert.throws(() => j.evidence([ids[0], ids[0]]), /identifiers/, 'duplicate ids refused');
  assert.throws(() => j.evidence(Array.from({length: 201}, (_, i) => i)), /identifiers/, 'over the bound refused');
  assert.equal(j.evidence(ids).length, 3);
  // Damage detection fails closed through the query path.
  j.db(db => db.prepare('UPDATE events SET record=? WHERE id=?').run('{}', ids[0]), {write: true});
  assert.throws(() => j.evidence(ids), /unavailable/);
  assert.equal(j.health().healthy, false, 'storage gap is surfaced, never hidden');
});

test('queries are read-only: repeated querying never changes the journal', t => {
  const {j} = seeded(t, 10);
  const before = {count: j.summary().events, healthy: j.health().healthy};
  for (let round = 0; round < 20; round++) {
    j.events({after: 0, limit: 200});
    j.events({latest: true, limit: 50, kind: 'test.query'});
    j.summary();
    j.health();
  }
  const after = {count: j.summary().events, healthy: j.health().healthy};
  assert.deepEqual(after, before, 'no query appended, removed or damaged evidence');
});