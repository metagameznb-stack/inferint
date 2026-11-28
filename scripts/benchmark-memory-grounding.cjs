'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const g = require('./lib/memory-grounding.cjs');

function options(argv) {
  const out = {dataset: path.join(g.ROOT, '.cache/memory-grounding/brimstone-v2'), base: 'http://127.0.0.1:8082', maxTokens: 1024, timeoutMs: 180000};
  const allowed = new Map([['dataset', 'dataset'], ['out', 'out'], ['base', 'base'], ['model', 'model'], ['max-tokens', 'maxTokens'], ['timeout-ms', 'timeoutMs']]);
  for (let i = 0; i < argv.length; i += 2) {
    const key = allowed.get(argv[i]?.slice(2)); assert.ok(argv[i]?.startsWith('--') && key && argv[i + 1], 'Unknown or incomplete option: ' + argv[i]);
    out[key] = ['maxTokens', 'timeoutMs'].includes(key) ? Number(argv[i + 1]) : argv[i + 1];
  }
  assert.ok(Number.isSafeInteger(out.maxTokens) && out.maxTokens >= 128 && out.maxTokens <= 8192);
  assert.ok(Number.isSafeInteger(out.timeoutMs) && out.timeoutMs >= 1000 && out.timeoutMs <= 600000);
  g.localBase(out.base);
  out.out ||= path.join(g.ROOT, '.cache/memory-grounding/run-' + new Date().toISOString().replace(/[:.]/g, '-'));
  return out;
}
function stableIdentity(identity) { return {model: identity.model, modelPath: identity.modelPath, build: identity.build, context: identity.context}; }
async function run(config) {
  const {dataset, freeze} = await g.loadDataset(path.resolve(config.dataset));
  const key = process.env.INFERINT_GROUNDING_API_KEY || '';
  const {connection, identity} = await g.connect(config.base, config.model, key);
  const directory = path.resolve(config.out);
  await fs.mkdir(directory); // A failed or partial run is retained; never replace it or retry selectively.
  const instructions = await fs.readFile(path.join(g.ROOT, g.PROMPT), 'utf8');
  const session = {schema: 'inferint.memory-grounding-session/1', started: new Date().toISOString(),
    dataset: path.resolve(config.dataset), datasetSha256: freeze.datasetSha256, freezeSha256: g.sha(JSON.stringify(freeze, null, 2) + '\n'),
    cases: dataset.cases.map(c => c.id), endpoint: connection.base, identity, settings: {maxTokens: config.maxTokens, timeoutMs: config.timeoutMs, temperature: 0, reasoningEffort: 'none'},
    scope: 'Answer stage with frozen tool-result excerpts and fixed grounding instruction; same core completion and native context measurement as the app. Not a live model-directed tool loop.'};
  await g.write(path.join(directory, 'session.json'), session);
  const records = [], reviews = [];
  for (const item of dataset.cases) {
    const at = performance.now(); let result = {}, error = null;
    try { result = await g.generate(item, {connection, instructions, key, maxTokens: config.maxTokens, timeoutMs: config.timeoutMs}); }
    catch (e) { error = e.message; result.answer = e.partialAnswer || ''; }
    const answer = result.answer;
    const record = {id: item.id, datasetSha256: freeze.datasetSha256, answer, answerSha256: g.sha(answer),
      error, possibleTruncation: result.possibleTruncation || false, latencyMs: performance.now() - at,
      measurement: result.measurement || null, usage: result.usage || null, timings: result.timings || null,
      citations: g.citationsIn(answer, item.evidence)};
    records.push(record); reviews.push(g.reviewTemplate(record, item));
    await fs.appendFile(path.join(directory, 'answers.jsonl'), JSON.stringify(record) + '\n');
    await fs.appendFile(path.join(directory, 'review-packet.jsonl'), JSON.stringify(reviews.at(-1)) + '\n');
    console.log(JSON.stringify({done: records.length, total: dataset.cases.length, id: item.id, error, citations: record.citations.length}));
  }
  await g.loadDataset(path.resolve(config.dataset));
  const after = await g.connect(connection.base, connection.model, key);
  assert.deepEqual(stableIdentity(after.identity), stableIdentity(identity), 'Chat model/context/build changed during the run');
  const result = {schema: 'inferint.memory-grounding-run/1', finished: new Date().toISOString(),
    records: records.length, scheduled: dataset.cases.length, generationErrors: records.filter(r => r.error).length,
    suspectedTokenLimitAnswers: records.filter(r => r.possibleTruncation).length,
    recordsSha256: g.sha(await fs.readFile(path.join(directory, 'answers.jsonl'))), sessionSha256: g.sha(await fs.readFile(path.join(directory, 'session.json'))),
    baselineAndDatasetUnchanged: true, chatIdentityStable: true, humanReview: 'pending', semanticQualityPassed: null};
  await g.write(path.join(directory, 'result.json'), result);
  return {directory, ...result};
}
if (require.main === module) {
  Promise.resolve().then(() => run(options(process.argv.slice(2)))).then(result => {
    console.log(JSON.stringify(result, null, 2)); if (result.generationErrors || result.suspectedTokenLimitAnswers) process.exitCode = 1;
  }).catch(error => {console.error(error.message); process.exitCode = 1;});
}
module.exports = {options, run};
