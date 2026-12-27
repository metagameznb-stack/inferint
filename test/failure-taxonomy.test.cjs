'use strict';
// Item 4 / debt D1 (R9): the plain-response stall taxonomy is deterministic,
// dependency-free and diagnostic-only — a class never gates execution (R6).
const test = require('node:test'),
  assert = require('node:assert/strict');
const {
  CLASSES,
  classifyPlainStall,
} = require('../src/tasks/failure-taxonomy.cjs');

const tool = (name) => ({ type: 'function', function: { name } });

test('no tools offered is a host/config fact, not a model fact', () => {
  const r = classifyPlainStall({
    offeredTools: [],
    lastText: 'write_file({"path":"a"})',
  });
  assert.equal(r.class, 'tools_not_offered');
  assert.deepEqual(r.evidence, { offered: 0 });
});

test('tool-call-shaped plain text is a template/parser/engine signal, never model reluctance', () => {
  for (const text of [
    'I will call it now:\n```json\n{"name": "write_file", "arguments": {"path": "a.txt"}}\n```',
    '{"name":"read_file","arguments":{}}',
    'Let me use write_file to do that.',
  ]) {
    const r = classifyPlainStall({
      offeredTools: [tool('write_file'), tool('read_file')],
      lastText: text,
    });
    assert.equal(r.class, 'tool_surface_suspect', text);
  }
  const mentions = classifyPlainStall({
    offeredTools: [tool('write_file')],
    lastText: 'using write_file now',
  });
  assert.deepEqual(mentions.evidence.mentions, ['write_file']);
});

test('plain prose with no tool intent is the model choosing text', () => {
  const r = classifyPlainStall({
    offeredTools: [tool('write_file')],
    lastText: 'I think the answer is 42 because the file says so.',
  });
  assert.equal(r.class, 'model_text_choice');
  assert.deepEqual(r.evidence, { offered: 1 });
});

test('the class vocabulary is pinned and every class is diagnostic, never a gate', () => {
  assert.deepEqual([...CLASSES], [
    'tools_not_offered',
    'tool_surface_suspect',
    'model_text_choice',
  ]);
});