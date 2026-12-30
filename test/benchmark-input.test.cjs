'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const load = require('../scripts/benchmark-input.cjs');

test('benchmark originals can live outside the checkout and empty inputs fail early', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-inputs-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = 'topic-memory-mtg/development.json';
  assert.throws(() => load(file, root), /INFERINT_BENCHMARK_INPUTS/);
  fs.mkdirSync(path.join(root, 'topic-memory-mtg'));
  fs.writeFileSync(path.join(root, file), '{"questions":[]}');
  assert.throws(() => load(file, root), /Invalid development/);
  const data = { questions: [{ query: 'fixture', supportingRules: [] }] };
  fs.writeFileSync(path.join(root, file), JSON.stringify(data));
  assert.deepEqual(load(file, root), data);
});
