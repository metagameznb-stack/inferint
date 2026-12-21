'use strict';
// UA-P01 stage 1: semantic diagnostics contract. Pins: baselines keyed to
// the source revision; stale fresh results discarded (never compared);
// introduced/resolved/persistent comparison with pre-existing errors
// distinguished (line shifts never change identity); bounded waits report
// INCOMPLETE coverage — never "zero errors"; language-service providers
// require explicit approval (opening a repo authorizes nothing).
const test = require('node:test'), assert = require('node:assert/strict');
const {normalizeDiagnostics, captureBaseline, analyze, withBoundedWait, LanguageServiceRegistry} = require('../src/projects/code/diagnostics.cjs');

const row = (file, code, message, line = 1, column = 1, severity = 'error') => ({file, line, column, severity, code, message});

test('a baseline is keyed to the source revision; stale fresh results are discarded', () => {
  const baseline = captureBaseline({sourceRef: 'src/app.ts', revision: 3, rows: [row('src/app.ts', 'T2345', 'Argument type mismatch')], now: () => 1000});
  assert.equal(baseline.revision, 3);
  assert.equal(baseline.coverage, 'complete');
  const fresh = {sourceRef: 'src/app.ts', revision: 4, rows: [], coverage: 'complete'};
  const stale = analyze({baseline, fresh, expectedRevision: 3});
  assert.equal(stale.stale, true);
  assert.equal(stale.discarded, true, 'a changed revision discards stale results instead of comparing them');
  const current = analyze({baseline, fresh: {...fresh, revision: 3}, expectedRevision: 3});
  assert.equal(current.stale, false);
});

test('introduced, resolved and persistent errors are compared; pre-existing are distinguished', () => {
  const baseline = captureBaseline({sourceRef: 'repo', revision: 1, rows: [
    row('src/a.ts', 'T2345', 'old error', 10),
    row('src/b.ts', 'E001', 'missing import', 3),
  ]});
  const fresh = {sourceRef: 'repo', revision: 1, coverage: 'complete', rows: [
    // Same error as the baseline but on a shifted line — identity is (file, code, message).
    row('src/a.ts', 'T2345', 'old error', 42),
    row('src/c.ts', 'T9999', 'brand new error', 7),
  ]};
  const result = analyze({baseline, fresh, expectedRevision: 1});
  assert.equal(result.introduced.length, 1);
  assert.equal(result.introduced[0].code, 'T9999');
  assert.equal(result.resolved.length, 1);
  assert.equal(result.resolved[0].code, 'E001');
  assert.equal(result.persistent.length, 1, 'the pre-existing error is distinguished, line shift or not');
  assert.equal(result.persistent[0].code, 'T2345');
});

test('bounded waits report incomplete coverage — never zero errors', async () => {
  const hanging = {analyze: () => new Promise(() => {})};
  const timedOut = await withBoundedWait(hanging, {file: 'src/app.ts'}, {timeoutMs: 40});
  assert.equal(timedOut.coverage, 'incomplete');
  assert.equal(timedOut.rows, null, 'an unfinished analysis makes no diagnostics claim');
  assert.match(timedOut.reason, /timed out/i);
  const quick = {analyze: async () => ({revision: 2, rows: [row('src/app.ts', 'T1', 'x')]})};
  const done = await withBoundedWait(quick, {}, {timeoutMs: 5000});
  assert.equal(done.coverage, 'complete');
  assert.equal(done.rows.length, 1);
  assert.equal(done.revision, 2);
  // Incomplete coverage flows through analyze() visibly.
  const baseline = captureBaseline({sourceRef: 'repo', revision: 1, rows: []});
  const result = analyze({baseline, fresh: {sourceRef: 'repo', revision: 1, coverage: 'incomplete', rows: []}, expectedRevision: 1});
  assert.equal(result.coverage, 'incomplete', 'incomplete coverage stays visible in the comparison');
});

test('language-service providers require explicit approval; opening a repo authorizes nothing', () => {
  const registry = new LanguageServiceRegistry();
  assert.throws(() => registry.register({name: 'tsc', languages: ['typescript'], analyze: async () => ({}), approved: false}), /explicit approval/);
  assert.throws(() => registry.register({name: 'tsc2', languages: ['typescript'], analyze: async () => ({})}), /explicit approval/);
  registry.register({name: 'tsc', languages: ['typescript', 'javascript'], analyze: async () => ({rows: []}), approved: true});
  const discovered = registry.discover();
  assert.equal(discovered.length, 1);
  assert.deepEqual(discovered[0].languages, ['typescript', 'javascript']);
  assert.throws(() => registry.register({name: 'tsc', languages: ['typescript'], analyze: async () => ({}), approved: true}), /already registered/);
  assert.throws(() => registry.register({name: 'py', languages: [], analyze: async () => ({}), approved: true}), /languages/);
  assert.throws(() => registry.register({name: 'py2', languages: ['python'], analyze: 1, approved: true}), /analyze adapter/);
});

test('diagnostic rows are bounded and validated', () => {
  const rows = Array.from({length: 500}, (_, i) => row('f' + i + '.ts', 'E' + i, 'm'));
  assert.equal(normalizeDiagnostics(rows).length, 500);
  assert.throws(() => normalizeDiagnostics([...rows, row('x.ts', 'E1', 'm')]), /rows/);
  assert.throws(() => normalizeDiagnostics([row('f.ts', 'E1', 'm'.repeat(501))]), /message/);
  assert.throws(() => normalizeDiagnostics([row('f.ts', 'E1', 'm', -1)]), /position/);
  assert.throws(() => normalizeDiagnostics([{...row('f.ts', 'E1', 'm'), severity: 'fatal'}]), /severity/);
  assert.throws(() => normalizeDiagnostics([{...row('f.ts', 'E1', 'm'), surprise: 1}]), /Unknown diagnostic field/);
});

test('a repair clears the fresh result; the pre-existing error stays visible', async () => {
  // Simulates: type error present at baseline; edit introduces a second error;
  // repair removes the new one — the fresh analysis shows only the persistent one.
  const baseline = captureBaseline({sourceRef: 'repo', revision: 1, rows: [row('src/a.ts', 'T2345', 'pre-existing', 5)]});
  const withNew = {sourceRef: 'repo', revision: 2, coverage: 'complete', rows: [row('src/a.ts', 'T2345', 'pre-existing', 5), row('src/a.ts', 'T7777', 'new from edit', 9)]};
  const repaired = {sourceRef: 'repo', revision: 3, coverage: 'complete', rows: [row('src/a.ts', 'T2345', 'pre-existing', 5)]};
  const first = analyze({baseline, fresh: withNew, expectedRevision: 2});
  assert.deepEqual(first.introduced.map(r => r.code), ['T7777']);
  const second = analyze({baseline, fresh: repaired, expectedRevision: 3});
  assert.equal(second.introduced.length, 0, 'the repair clears the fresh result');
  assert.equal(second.persistent.length, 1, 'the pre-existing error remains distinguished');
});