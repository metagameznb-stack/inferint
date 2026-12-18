'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { search, TOOL, INDEX } = require('../src/chat/ui-guide.cjs');
const { AnswerGrounding, TOOLS } = require('../src/chat/grounding.cjs');
const { AttachmentAnswerGrounding } = require('../src/chat/attachment-grounding.cjs');

test('cap_ui_help tool schema is well-formed and read-only', () => {
  assert.equal(TOOL.type, 'function');
  assert.equal(TOOL.function.name, 'cap_ui_help');
  assert.ok(TOOL.function.description.length > 20);
  assert.deepEqual(TOOL.function.parameters.required, ['query']);
  assert.equal(TOOL.function.parameters.additionalProperties, false);
});

test('index covers panels, controls and fields from the shipped help copy', () => {
  const kinds = new Set(INDEX.map((e) => e.source));
  assert.ok(kinds.has('panel') && kinds.has('control') && kinds.has('field'));
  assert.ok(INDEX.some((e) => e.id === 'theme-mode'));
});

test('search finds the theme control for a theme question', () => {
  const r = search('how do I change the theme');
  assert.equal(r.schema, 'inferint.ui-help/1');
  assert.equal(r.insufficient, false);
  assert.ok(r.matches.some((m) => m.id === 'theme-mode'));
});

test('search finds named panels and fields by their plain wording', () => {
  assert.ok(search('where are the connections').matches.some((m) => m.id === 'view-servers'));
  assert.ok(search('create a memory space').matches.some((m) => /memory space/i.test(m.id)));
  assert.ok(search('enable web research').matches.some((m) => /web research/i.test(m.text + m.id)));
});

test('search reports insufficient for undocumented features instead of guessing', () => {
  const r = search('xyzzy frobnicator');
  assert.equal(r.insufficient, true);
  assert.equal(r.matches.length, 0);
  assert.match(r.coverage, /not documented/);
});

test('grounding offers cap_ui_help and validates its arguments', () => {
  assert.ok(TOOLS.some((t) => t.function.name === 'cap_ui_help'));
  const g = new AnswerGrounding({ id: 'c', messages: [] }, 'how do I change the theme');
  assert.ok(g.tools([]).some((t) => t.function.name === 'cap_ui_help'));
  const r = g.uiHelp({ query: 'theme' });
  assert.equal(r.schema, 'inferint.ui-help/1');
  assert.throws(() => g.uiHelp({ query: '' }));
  assert.throws(() => g.uiHelp({ query: 'x', extra: 1 }));
});

test('attachment grounding delegates cap_ui_help to its base', () => {
  const a = new AttachmentAnswerGrounding([], { chat: { id: 'c', messages: [] }, question: 'q', sourceTools: true });
  assert.ok(a.has('cap_ui_help'));
  assert.equal(a.uiHelp({ query: 'theme' }).schema, 'inferint.ui-help/1');
});