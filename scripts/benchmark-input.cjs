'use strict';
const fs = require('node:fs');
const path = require('node:path');

function benchmarkInput(relative, root = process.env.INFERINT_BENCHMARK_INPUTS ||
    path.resolve(__dirname, '../docs/benchmarks')) {
  const file = path.resolve(root, relative);
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    throw Error('Missing benchmark input ' + file +
      '. Restore the original ' + relative +
      ' under docs/benchmarks or set INFERINT_BENCHMARK_INPUTS to the benchmark input directory.');
  }
  if (relative.endsWith('/development.json')) {
    if (!Array.isArray(data?.questions) || !data.questions.length ||
        data.questions.some(q => typeof q?.query !== 'string' || !q.query.trim() || !Array.isArray(q.supportingRules)))
      throw Error('Invalid development questions in ' + file);
  } else if (!Number.isSafeInteger(data?.importSourceBytes) || data.importSourceBytes < 4) {
    throw Error('Invalid importSourceBytes in ' + file);
  }
  return data;
}

module.exports = benchmarkInput;
