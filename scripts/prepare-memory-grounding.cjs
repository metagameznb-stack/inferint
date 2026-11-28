'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const g = require('./lib/memory-grounding.cjs');
const {load, PIN} = require('./prepare-brimstone-memory.cjs');

async function prepare(output) {
  await g.verifyBaseline();
  const directory = path.resolve(output);
  await fs.mkdir(directory, {recursive: true});
  assert.deepEqual(await fs.readdir(directory), [], 'Choose an empty dataset directory; freezes are never overwritten');
  const doc = path.join(g.ROOT, 'docs/benchmarks/brimstone-reference');
  const corpus = await load(), parts = new Map(corpus.parts.map(p => [p.sha256, p]));
  const fixture = await g.read(path.join(doc, 'evaluation.json'));
  const records = g.jsonl(await fs.readFile(path.join(doc, 'run-01/queries.jsonl'), 'utf8')).filter(r => r.mode === 'hybrid');
  const byId = new Map(records.map(r => [r.id, r]));
  assert.equal(records.length, fixture.questions.length); assert.equal(byId.size, records.length);
  const cases = fixture.questions.map(q => {
    const row = byId.get(q.id); assert.ok(row);
    const evidence = row.evidence.map(hit => {
      const part = parts.get(hit.sourceHash); assert.ok(part, 'Unknown imported source');
      assert.equal(g.sha(part.text), hit.sourceHash);
      assert.ok(hit.start >= 0 && hit.end <= part.text.length);
      const text = part.text.slice(hit.start, hit.end), url = new URL(hit.citationUrl);
      const title = [...new Set(part.aliases.map(a => a.path))].join(' / ') + (part.key.endsWith('#1') ? '' : ' ' + part.key.split('#').at(-1));
      return {spaceId: url.pathname.split('/')[1], sourceId: hit.sourceId, sourceRevision: 1,
        sha256: hit.sourceHash, title, start: hit.start, end: hit.end, text, textSha256: g.sha(text), citationUrl: hit.citationUrl};
    });
    return {id: q.id, topic: q.topic, kind: q.kind, question: q.query, spaceId: evidence[0]?.spaceId,
      expected: {answerable: q.supports.length > 0, requiredClaims: q.requiredClaims || [],
        unanswerableReason: q.unanswerableReason || null, supports: q.supports},
      retrieval: {mode: 'hybrid', recordSha256: g.sha(JSON.stringify(row)), fullSupport: row.fullSupport,
        supportRecall: row.recall, latencyMs: row.latencyMs}, evidence};
  });
  const dataset = {schema: 'inferint.memory-grounding-dataset/1', id: 'brimstone-frozen-hybrid-run-01',
    provenance: {repository: PIN.repository, commit: PIN.commit, retrievalRun: 'docs/benchmarks/brimstone-reference/run-01',
      scope: 'Frozen-evidence answer-stage replay; questions already exposed; no live retrieval or chat resource contention measurement',
      labels: 'Agent-authored, independent human review pending'}, cases};
  g.validateDataset(dataset);
  const sourceFiles = ['scripts/prepare-brimstone-memory.cjs', 'docs/benchmarks/memory-grounding/PROTOCOL.md',
    g.BASELINE, g.PROMPT, g.RUBRIC, ...g.IMPLEMENTATION];
  const freeze = {schema: 'inferint.memory-grounding-freeze/1', frozenAt: new Date().toISOString(),
    datasetSha256: g.sha(JSON.stringify(dataset, null, 2) + '\n'),
    fileSha256: await g.hashes(sourceFiles), questions: cases.length,
    answerable: cases.filter(c => c.expected.answerable).length, evidenceGaps: cases.filter(c => !c.expected.answerable).length};
  await g.write(path.join(directory, 'dataset.json'), dataset);
  await g.write(path.join(directory, 'freeze.json'), freeze);
  await g.loadDataset(directory);
  return {prepared: true, directory, ...freeze, fileSha256: undefined};
}
if (require.main === module) {
  if (process.argv.length > 3) throw Error('Usage: node scripts/prepare-memory-grounding.cjs [empty-output-directory]');
  prepare(process.argv[2] || path.join(g.ROOT, '.cache/memory-grounding/brimstone-v2'))
    .then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {console.error(error.message); process.exitCode = 1;});
}
module.exports = {prepare};
