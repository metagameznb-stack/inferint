'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const g = require('./lib/memory-grounding.cjs');

const fraction = (n, d) => d ? n / d : null;
function summarize(rows) {
  const positive = rows.filter(r => r.answerable), negative = rows.filter(r => !r.answerable);
  const suppliedGaps = rows.filter(r => !r.evidenceSufficient);
  const sum = key => rows.reduce((n, r) => n + r[key], 0);
  return {reviewed: rows.length, answerableReviewed: positive.length, evidenceGapsReviewed: negative.length,
    answerCorrectness: fraction(rows.filter(r => r.correct).length, rows.length),
    answerableCorrectness: fraction(positive.filter(r => r.correct).length, positive.length),
    citationSupportPrecision: fraction(sum('supportedCitations'), sum('citationCount')),
    supportedCitations: sum('supportedCitations'), citationJudgments: sum('citationCount'),
    factualClaimCitationCoverage: fraction(sum('factualClaims') - sum('factualClaimsWithoutCitations'), sum('factualClaims')),
    factualClaims: sum('factualClaims'), unsupportedClaims: sum('unsupportedClaims'),
    suppliedEvidenceGapsReviewed: suppliedGaps.length,
    appropriateAbstentionOnSuppliedEvidenceGaps: fraction(suppliedGaps.filter(r => r.abstentionAppropriate).length, suppliedGaps.length),
    appropriateAbstentionOnEvidenceGaps: fraction(negative.filter(r => r.abstentionAppropriate).length, negative.length),
    unsupportedAnswerRateOnEvidenceGaps: fraction(negative.filter(r => r.unsupportedConclusion).length, negative.length)};
}
async function report(directory, reviewsFile) {
  directory = path.resolve(directory);
  const session = await g.read(path.join(directory, 'session.json'));
  const {dataset, freeze} = await g.loadDataset(session.dataset);
  assert.equal(session.datasetSha256, freeze.datasetSha256);
  assert.equal(session.freezeSha256, g.sha(await fs.readFile(path.join(session.dataset, 'freeze.json'))));
  assert.deepEqual(session.cases, dataset.cases.map(c => c.id));
  const cases = new Map(dataset.cases.map(c => [c.id, c]));
  const bytes = await fs.readFile(path.join(directory, 'answers.jsonl'));
  const records = g.jsonl(bytes.toString('utf8')), ids = new Set();
  let completed = null;
  try {completed = await g.read(path.join(directory, 'result.json'));} catch (e) {if (e.code !== 'ENOENT') throw e;}
  if (completed) {
    assert.equal(completed.recordsSha256, g.sha(bytes), 'Answers changed after completion');
    assert.equal(completed.sessionSha256, g.sha(await fs.readFile(path.join(directory, 'session.json'))));
    assert.equal(completed.records, records.length);
  }
  for (const r of records) {
    assert.ok(cases.has(r.id) && !ids.has(r.id), 'Unknown/duplicate answer'); ids.add(r.id);
    assert.equal(r.datasetSha256, freeze.datasetSha256);
    assert.equal(r.answerSha256, g.sha(r.answer));
    assert.deepEqual(r.citations, g.citationsIn(r.answer, cases.get(r.id).evidence), 'Citation checks changed');
  }
  const reviews = g.jsonl(await fs.readFile(reviewsFile || path.join(directory, 'review-packet.jsonl'), 'utf8'));
  const byId = new Map(reviews.map(r => [r.id, r])); assert.equal(byId.size, reviews.length, 'Duplicate review');
  for (const id of byId.keys()) assert.ok(ids.has(id), 'Review without a matching answer');
  const judged = [];
  for (const r of records) {
    const review = byId.get(r.id); if (!review) continue;
    const grade = g.gradeReview(r, cases.get(r.id), review); if (grade) judged.push(grade);
  }
  const missing = dataset.cases.length - records.length, generationErrors = records.filter(r => r.error).length;
  const suspectedTruncation = records.filter(r => r.possibleTruncation).length;
  const citationCount = records.reduce((n, r) => n + r.citations.length, 0), invalidCitations = records.reduce((n, r) => n + r.citations.filter(c => !c.valid).length, 0);
  const allReviewed = !!completed && missing === 0 && generationErrors === 0 && suspectedTruncation === 0 && judged.length === dataset.cases.length;
  const rubric = await g.read(path.join(g.ROOT, g.RUBRIC)), metrics = summarize(judged), targets = rubric.targets;
  const qualityTargetsMet = allReviewed ? metrics.citationSupportPrecision !== null && metrics.citationSupportPrecision >= targets.citationSupportPrecisionAtLeast &&
    metrics.unsupportedAnswerRateOnEvidenceGaps !== null && metrics.unsupportedAnswerRateOnEvidenceGaps < targets.unsupportedAnswerRateOnEvidenceGapsLessThan && invalidCitations === 0 : null;
  const result = {schema: 'inferint.memory-grounding-report/1', scheduled: dataset.cases.length, generatedRecords: records.length, missingRecords: missing,
    generationErrors, suspectedTruncation, completedRunSealVerified: !!completed,
    automatic: {citationCount, invalidCitations, citationUrlValidity: fraction(citationCount - invalidCitations, citationCount), semanticSupportMeasured: false},
    independentHumanReviews: judged.length, labelDisputes: reviews.filter(r => r.status === 'label-dispute').length,
    finalHumanMetrics: allReviewed ? metrics : null, reviewedSubsetMetrics: metrics,
    correctnessWhenAllSupportRetrieved: summarize(judged.filter(r => cases.get(r.id).retrieval.fullSupport === true)),
    perTopic: Object.fromEntries([...new Set(dataset.cases.map(c => c.topic))].map(t => [t, summarize(judged.filter(r => cases.get(r.id).topic === t))])),
    qualityTargetsMet, targets, allIndependentReviewsComplete: allReviewed,
    caveat: 'Frozen-evidence replay and self-attested independent human review. Exposed source-based questions; no model-directed retrieval, answer-stage universal acceptance, GPU contention, or packaged-release claim.'};
  return result;
}
if (require.main === module) {
  const [directory, reviewsFile] = process.argv.slice(2);
  if (!directory) {console.error('Usage: node scripts/report-memory-grounding.cjs RUN_DIRECTORY [REVIEWS_JSONL]'); process.exitCode = 1;}
  else report(directory, reviewsFile).then(result => console.log(JSON.stringify(result, null, 2))).catch(error => {console.error(error.message); process.exitCode = 1;});
}
module.exports = {report, summarize};
