'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const {links} = require('../scripts/report-memory-grounding-links.cjs');
const {citationsIn} = require('../scripts/lib/memory-grounding.cjs');
const url = 'inferint-memory://source/selected/source?offset=12', evidence = [{citationUrl: url, sha256: 'fixture'}];
test('bare URL code delimiters are not invented source characters, and the frozen parser is preserved', () => {
  const answer = 'Source: `' + url + '`';
  assert.equal(citationsIn(answer, evidence)[0].valid, false);
  const corrected = links(answer, evidence); assert.equal(corrected[0].exactOfferedTarget, true); assert.equal(corrected[0].style, 'inline-code-url');
  assert.equal(citationsIn(answer, evidence)[0].valid, false);
});
test('Markdown href characters remain literal rather than repairing invalid links', () => {
  assert.equal(links('[Source](' + url + '`)', evidence)[0].exactOfferedTarget, false);
  assert.equal(links('[Source](' + url + ')', evidence)[0].style, 'markdown-link');
});
test('bare trailing prose punctuation and autolinks are counted without double counting', () => {
  const parsed = links('See ' + url + '. Or <' + url + '>.', evidence);
  assert.equal(parsed.length, 2); assert.ok(parsed.every(c => c.exactOfferedTarget)); assert.equal(parsed[1].style, 'autolink');
});
test('unknown offsets, unselected sources and external citations stay invalid', () => {
  const parsed = links('`' + url.replace('offset=12', 'offset=13') + '` [' + 'other](https://example.org) `' + url.replace('selected', 'unselected') + '`', evidence);
  assert.equal(parsed.length, 3); assert.ok(parsed.every(c => !c.exactOfferedTarget));
});
test('punctuation inside an explicit code URL or autolink is not silently repaired', () => {
  assert.equal(links('`' + url + '.`', evidence)[0].exactOfferedTarget, false);
  assert.equal(links('<' + url + '.>', evidence)[0].exactOfferedTarget, false);
});
test('references without source URLs cannot become valid citations', () => {
  assert.equal(links('This is correct [1]. Source: reference.md.', evidence).length, 0);
});
