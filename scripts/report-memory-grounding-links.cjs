'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const g = require('./lib/memory-grounding.cjs');
const {report} = require('./report-memory-grounding.cjs');

// Supplemental diagnostic only. Preserve the original parser, answers, freeze and report.
// Markdown delimiters around bare URLs are syntax; an actual link href stays literal.
function links(answer, evidence) {
  const offered = new Set(evidence.map(e => e.citationUrl)), found = [];
  for (const m of answer.matchAll(/\[[^\]\n]*\]\(([^\n)]+)\)/g)) {
    const raw = m[1].trim(), url = raw.startsWith('<') && raw.endsWith('>') ? raw.slice(1, -1) : raw;
    found.push({start: m.index, end: m.index + m[0].length, url, style: 'markdown-link'});
  }
  for (const m of answer.matchAll(/inferint-memory:\/\/[^\s<>()\[\]"'`]+/g)) {
    if (found.some(c => m.index >= c.start && m.index < c.end)) continue;
    const start = m.index, rawEnd = start + m[0].length;
    const style = answer[start - 1] === '`' && answer[rawEnd] === '`' ? 'inline-code-url' :
      answer[start - 1] === '<' && answer[rawEnd] === '>' ? 'autolink' : 'bare-url';
    const url = style === 'bare-url' ? m[0].replace(/[.,;:!]+$/, '') : m[0];
    const end = start + url.length;
    found.push({start, end, url, style});
  }
  return found.sort((a, b) => a.start - b.start).map(c => ({...c, exactOfferedTarget: offered.has(c.url)}));
}
async function diagnostics(directory) {
  directory = path.resolve(directory);
  const original = await report(directory);
  assert.equal(original.completedRunSealVerified, true, 'Complete and seal the run before supplemental diagnostics');
  const session = await g.read(path.join(directory, 'session.json'));
  const {dataset} = await g.loadDataset(session.dataset);
  const cases = new Map(dataset.cases.map(c => [c.id, c]));
  const records = g.jsonl(await fs.readFile(path.join(directory, 'answers.jsonl'), 'utf8'));
  const details = records.map(r => {
    const parsed = links(r.answer, cases.get(r.id).evidence);
    return {id: r.id, answerSha256: r.answerSha256, corpusAnswerable: cases.get(r.id).expected.answerable,
      originalUrlOccurrences: r.citations.length, originalInvalid: r.citations.filter(c => !c.valid).length,
      delimiterRecoveries: parsed.filter(c => c.exactOfferedTarget && r.citations.some(old => old.start === c.start && !old.valid)).length,
      citations: parsed};
  });
  const citations = details.flatMap(r => r.citations);
  const count = predicate => details.filter(predicate).length;
  return {schema: 'inferint.memory-grounding-link-diagnostics/1',
    scope: 'Supplemental URL identity and citation-format diagnostics, with bare-URL Markdown delimiters excluded. No semantic entailment or answer correctness grading.',
    originalFrozenReportPreserved: true, generatedAnswersUnchanged: true,
    originalParser: original.automatic,
    correctedUrlIdentity: {occurrences: citations.length, exactOfferedTargets: citations.filter(c => c.exactOfferedTarget).length,
      unofferedTargets: citations.filter(c => !c.exactOfferedTarget).length,
      validityRate: citations.length ? citations.filter(c => c.exactOfferedTarget).length / citations.length : null,
      delimiterRecoveries: details.reduce((n, r) => n + r.delimiterRecoveries, 0)},
    answers: {total: records.length, withoutAnySourceUrl: count(r => r.citations.length === 0),
      answerableWithoutAnySourceUrl: count(r => r.corpusAnswerable && r.citations.length === 0),
      evidenceGapWithoutAnySourceUrl: count(r => !r.corpusAnswerable && r.citations.length === 0),
      withMarkdownSourceLink: count(r => r.citations.some(c => c.style === 'markdown-link' && c.url.startsWith('inferint-memory://'))),
      withUnofferedTarget: count(r => r.citations.some(c => !c.exactOfferedTarget))},
    styles: Object.fromEntries(['markdown-link', 'inline-code-url', 'autolink', 'bare-url'].map(style => [style, citations.filter(c => c.style === style).length])),
    semanticSupportPrecision: null, details};
}
if (require.main === module) {
  const directory = process.argv[2];
  if (!directory || process.argv.length !== 3) {console.error('Usage: node scripts/report-memory-grounding-links.cjs RUN_DIRECTORY'); process.exitCode = 1;}
  else diagnostics(directory).then(value => console.log(JSON.stringify(value, null, 2))).catch(error => {console.error(error.message); process.exitCode = 1;});
}
module.exports = {links, diagnostics};
