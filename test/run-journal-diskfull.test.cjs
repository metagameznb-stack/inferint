'use strict';
// UA-T03 stage 3c: disk-full append injection. A full/failed disk must never
// corrupt the existing run journal, never silently drop the failure, and never
// settle an operation whose outcome is uncertain. These tests inject ENOSPC at
// the exact fs calls the journal uses (atomic fsync for the record, append for
// archive batches) and pin the safe behavior.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {RunJournal} = require('../src/execution/run-journal.cjs');
function root(t) { const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-diskfull-')); t.after(() => { try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} }); return directory; }
function withEnospc(method, fn) {
  const original = fs[method];
  fs[method] = () => { const error = Error('no space left on device'); error.code = 'ENOSPC'; throw error; };
  try { return fn(); } finally { fs[method] = original; }
}
const policy = {revision: 1, owner: 'local-user', runtime: 'test'};

test('a failed atomic write leaves the previous journal intact and surfaces the error', t => {
  const directory = root(t);
  const journal = new RunJournal(directory);
  const id = journal.begin({chatId: 'chat-1', taskId: 'task-1', policy});
  journal.observe(id, 'step', {n: 1});
  const before = journal.read(id);
  assert.throws(() => withEnospc('fsyncSync', () => journal.observe(id, 'step', {n: 2})), /ENOSPC|no space/);
  const after = journal.read(id);
  assert.equal(after.events.length, before.events.length, 'record unchanged after failed write');
  assert.ok(!after.events.some(e => e.detail?.n === 2), 'failed event never landed');
  assert.equal(after.status, 'running');
});

test('a failed settle keeps the operation unresolved; restart refuses to assume its outcome', t => {
  const directory = root(t);
  const journal = new RunJournal(directory);
  const id = journal.begin({chatId: 'chat-1', taskId: 'task-1', policy});
  journal.pending(id, {id: 'op-1', kind: 'external_write'});
  assert.throws(() => withEnospc('fsyncSync', () => journal.settled(id, 'op-1', {source: 'user'})), /ENOSPC|no space/);
  const disk = journal.read(id);
  assert.ok(disk.pending, 'pending operation survives the failed settle');
  assert.equal(disk.pending.id, 'op-1');
  // Restart reconciliation must not pretend the uncertain operation settled.
  const results = journal.recover();
  assert.equal(results.length, 1);
  assert.equal(results[0].status, 'interrupted');
  assert.match(results[0].reason, /unknown outcome/i);
  assert.ok(results[0].pending, 'uncertain operation reference preserved through recovery');
});

test('a failed archive append leaves the live journal window intact', t => {
  const directory = root(t);
  const journal = new RunJournal(directory);
  const id = journal.begin({chatId: 'chat-1', taskId: 'task-1', policy});
  // Fill the 1000-event window exactly (begin + 999 observes).
  for (let i = 0; i < 999; i++) journal.observe(id, 'step', {i});
  assert.equal(journal.read(id).events.length, 1000);
  // The next event would evict+archive the oldest; inject ENOSPC on append.
  assert.throws(() => withEnospc('appendFileSync', () => journal.observe(id, 'step', {i: 999})), /ENOSPC|no space/);
  const after = journal.read(id);
  assert.equal(after.events.length, 1000, 'window intact after failed archive append');
  assert.ok(!after.events.some(e => e.detail?.i === 999), 'failed event never landed');
  // After the disk recovers, the journal keeps working.
  journal.observe(id, 'step', {i: 1000});
  const recovered = journal.read(id);
  assert.equal(recovered.events.length, 1000);
  assert.ok(recovered.events.some(e => e.detail?.i === 1000));
});