'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { corroborate } = require('../src/web/corroboration.cjs');

const src = (id, text) => ({ id, text });

test('figures and quotes appearing in 2+ sources are reported with the source ids that contain them', () => {
  const r = corroborate([
    src('s1', 'The benchmark reached 42% accuracy and cost $5 million.'),
    src('s2', 'Analysts confirmed 42% accuracy; total spend was $5 million.'),
    src('s3', 'Only a single source says 99% and nothing else.'),
  ]);
  const pct = r.facts.find((f) => f.text.includes('42%'));
  assert.ok(pct, 'the shared figure is reported');
  assert.deepEqual(pct.sources, ['s1', 's2'], 'citation-bound to the sources that contain it');
  const money = r.facts.find((f) => f.text.toLowerCase().includes('$5 million'));
  assert.ok(money);
  assert.deepEqual(money.sources, ['s1', 's2']);
  assert.equal(r.singleSource, 1, 'the 99% appears in only one source and is not corroborated');
  assert.ok(!r.facts.some((f) => f.text.includes('99%')), 'single-source facts are excluded from the corroborated list');
});

test('quoted phrases are matched across sources', () => {
  const r = corroborate([
    src('a', 'She said "the launch date is confirmed" at the event.'),
    src('b', 'At the event, "the launch date is confirmed" was stated.'),
  ]);
  const q = r.facts.find((f) => f.kind === 'quote');
  assert.ok(q, 'the shared quote is reported');
  assert.equal(q.text, 'the launch date is confirmed');
  assert.deepEqual(q.sources, ['a', 'b']);
});

test('normalization matches equivalent figures (separators, spacing, case) without over-claiming', () => {
  const r = corroborate([
    src('x', 'Memory is 1,000 GB in one report.'),
    src('y', 'Memory is 1000 GB in another.'),
    src('z', 'Speed hit 60 ms here.'),
    src('w', 'Speed hit 60MS elsewhere.'),
  ]);
  assert.ok(r.facts.some((f) => f.text.includes('1,000 GB') || f.text.includes('1000 GB')), 'thousands-separator variants match');
  assert.ok(r.facts.some((f) => f.text.toLowerCase().includes('60 ms')), 'case/spacing variants of 60 ms match');
  for (const f of r.facts) assert.ok(f.sources.length >= 2);
});

test('the honesty note is always present and states lexical-not-verification', () => {
  const r = corroborate([src('s1', '42% here'), src('s2', '42% there')]);
  assert.match(r.note, /lexical, not factual verification/);
  assert.match(r.note, /open each source to confirm/);
});

test('output and scanning are bounded', () => {
  // Many distinct shared figures -> reported facts capped.
  const a = [], b = [];
  for (let i = 0; i < 60; i++) { a.push(`${i}% metric`); b.push(`${i}% metric`); }
  const r = corroborate([src('s1', a.join(' ')), src('s2', b.join(' '))]);
  assert.ok(r.facts.length <= 20, 'reported facts capped at 20');
  assert.ok(r.corroborated >= 60, 'count reflects all corroborated facts even when display is capped');
  // A source far beyond the scan budget sets truncated honestly.
  const big = 'x'.repeat(200001) + ' 42%';
  const r2 = corroborate([src('s1', big), src('s2', '42% somewhere early')]);
  assert.equal(r2.truncated, true, 'over-budget scan is flagged, not hidden');
});

test('empty or missing text is handled honestly', () => {
  const r = corroborate([src('s1', ''), src('s2', null), src('s3', '42%')]);
  assert.equal(r.scannedSources, 1, 'only sources with text are scanned');
  assert.equal(r.corroborated, 0);
  assert.equal(r.singleSource, 1);
  assert.deepEqual(r.facts, []);
});

test('the module never invents content: every reported fact string comes from an input source', () => {
  const inputs = [
    src('s1', 'Reached 42% and said "ready for launch" today.'),
    src('s2', 'Also 42%, and "ready for launch" again.'),
  ];
  const r = corroborate(inputs);
  const allText = inputs.map((s) => s.text).join('\n');
  for (const f of r.facts) assert.ok(allText.includes(f.text), 'reported fact is verbatim from a source');
});