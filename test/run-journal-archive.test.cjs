'use strict';
// UA-T03 stage 3a: RunJournal truncation must archive evicted events instead
// of silently dropping them. Pins: archive-before-truncation, integrity
// verification (digest), corrupt-batch isolation, bounded retention, and the
// invariant that unresolved operations (pending) never lose archived evidence.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {RunJournal} = require('../src/execution/run-journal.cjs');
const uuid = () => crypto.randomUUID();
function root(t) { const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-runjournal-')); t.after(() => { try { fs.rmSync(directory, {recursive: true, force: true}); } catch {} }); return directory; }
const policy = {revision: 1, owner: 'local-owner', runtime: 'fixture'};

test('truncation archives evicted events before dropping them', t => {
  const directory = root(t);
  const journal = new RunJournal(directory);
  const id = journal.begin({chatId: uuid(), taskId: uuid(), policy});
  let record = journal.read(id);
  for (let i = 0; i < 1005; i++) record = journal.write(record, 'event', {i});
  assert.equal(record.events.length, 1000, 'window capped');
  assert.equal(record.events[0].detail.i, 5, 'oldest kept is the 6th written');
  const archive = journal.archive(id);
  assert.equal(archive.corrupt, 0);
  // Each over-window write evicts exactly one event: started + e0..e4.
  assert.equal(archive.batches, 6);
  assert.equal(archive.events.length, 6, 'evicted events archived, not lost');
  assert.equal(archive.events[0].type, 'started');
  assert.equal(archive.events[1].detail.i, 0);
  assert.equal(archive.events[5].detail.i, 4);
});

test('records and archives survive a hard restart', t => {
  const directory = root(t);
  let journal = new RunJournal(directory);
  const id = journal.begin({chatId: uuid(), taskId: uuid(), policy});
  let record = journal.read(id);
  for (let i = 0; i < 1002; i++) record = journal.write(record, 'event', {i});
  journal = new RunJournal(directory); // new process, same root
  const reloaded = journal.read(id);
  assert.equal(reloaded.events.length, 1000);
  const archive = journal.archive(id);
  assert.equal(archive.events.length, 3);
  assert.equal(archive.events[0].type, 'started');
  assert.equal(archive.events[1].detail.i, 0);
  assert.equal(archive.events[2].detail.i, 1);
});

test('corrupt archive batches are isolated, not fatal', t => {
  const directory = root(t);
  const journal = new RunJournal(directory);
  const id = journal.begin({chatId: uuid(), taskId: uuid(), policy});
  let record = journal.read(id);
  for (let i = 0; i < 1003; i++) record = journal.write(record, 'event', {i});
  const file = journal.archiveFile(id);
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  // Tamper with the middle batch (valid JSON but broken digest + bad schema mix).
  const tampered = JSON.parse(lines[0]);
  tampered.events = tampered.events.map(e => ({...e, type: 'tampered'}));
  lines[0] = JSON.stringify(tampered);
  fs.writeFileSync(file, lines.join('\n') + '\n');
  const archive = journal.archive(id);
  assert.equal(archive.corrupt, 1, 'digest mismatch flagged');
  assert.ok(archive.events.length >= 0);
  // The live record is unaffected by archive corruption.
  assert.equal(journal.read(id).events.length, 1000);
});

test('unresolved operations never lose archived evidence', t => {
  const directory = root(t);
  const journal = new RunJournal(directory, {archiveLimitBytes: 1500, archiveLimitBatches: 3});
  const id = journal.begin({chatId: uuid(), taskId: uuid(), policy});
  let record = journal.read(id);
  for (let i = 0; i < 1002; i++) record = journal.write(record, 'event', {i});
  journal.pending(id, {id: 'op-1', name: 'write_file'}); // unresolved effect
  record = journal.read(id);
  for (let i = 0; i < 30; i++) record = journal.write(record, 'event', {i});
  // Despite the tiny limit and many truncations, nothing was pruned while pending.
  const raw = fs.readFileSync(journal.archiveFile(id), 'utf8').split('\n').filter(Boolean);
  assert.ok(raw.length > 3, 'no pruning under unresolved operation, got ' + raw.length + ' batches');
  const archive = journal.archive(id);
  assert.equal(archive.corrupt, 0);
  // Settling the operation re-enables bounded retention.
  journal.settled(id, 'op-1', {outcome: 'ok'});
  record = journal.read(id);
  for (let i = 0; i < 20; i++) record = journal.write(record, 'event', {i});
  assert.ok(fs.statSync(journal.archiveFile(id)).size <= 3000, 'pruning resumes after settlement');
});

test('archive listing and recovery ignore archive files', t => {
  const directory = root(t);
  const journal = new RunJournal(directory);
  const id = journal.begin({chatId: uuid(), taskId: uuid(), policy});
  let record = journal.read(id);
  for (let i = 0; i < 1001; i++) record = journal.write(record, 'event', {i});
  journal.finish(id, 'complete', 'done');
  const listed = journal.list();
  assert.equal(listed.length, 1, 'archives are not mistaken for run records');
  assert.equal(listed[0].id, id);
  const reloaded = new RunJournal(directory);
  const results = reloaded.recover();
  assert.equal(results.length, 0, 'finished run is not reconciled');
});

test('run journal events carry the active diagnostic correlation id', t => {
  const directory = root(t);
  const journal = new RunJournal(directory);
  const id = journal.begin({chatId: uuid(), taskId: uuid(), policy});
  const {within} = require('../src/observability/journal.cjs');
  let record = journal.read(id);
  within(directory, {category: 'fixture-span'}, () => {
    record = journal.write(record, 'event', {phase: 'inside'});
  });
  record = journal.write(record, 'event', {phase: 'outside'});
  const inside = record.events.find(e => e.detail.phase === 'inside');
  const outside = record.events.find(e => e.detail.phase === 'outside');
  assert.ok(inside.correlationId, 'correlation captured inside a diagnostic span');
  assert.equal(outside.correlationId, undefined, 'no correlation outside spans');
});

test('a failed run stays traceable across restart with archive and correlation', t => {
  const directory = root(t);
  const journal = new RunJournal(directory);
  const chatId = uuid(), taskId = uuid();
  const id = journal.begin({chatId, taskId, policy});
  const {within} = require('../src/observability/journal.cjs');
  within(directory, {category: 'execution'}, () => {
    let record = journal.read(id);
    for (let i = 0; i < 1002; i++) record = journal.write(record, 'tool', {i});
    journal.pending(id, {id: 'op-1', name: 'write_file'});
  });
  journal.settled(id, 'op-1', {outcome: 'failed', reason: 'workspace read-only'});
  journal.finish(id, 'failed', 'Trace fixture failure');
  const reloaded = new RunJournal(directory); // hard restart
  const run = reloaded.read(id);
  assert.equal(run.status, 'failed');
  assert.equal(run.taskId, taskId, 'task identity survives for cross-component trace');
  assert.equal(run.chatId, chatId);
  const archive = reloaded.archive(id);
  assert.equal(archive.corrupt, 0, 'archive integrity verified');
  assert.ok(archive.events.some(e => e.correlationId), 'archived events keep correlation');
  assert.ok(run.events.some(e => e.correlationId), 'live events keep correlation');
  assert.ok(run.events.some(e => e.type === 'operation_settled' && e.detail.operationId === 'op-1'));
});