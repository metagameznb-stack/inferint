'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { INSTRUCTIONS } = require('../src/chat/web-guide.cjs');

test('web-research skill guidance names the real web tools and forbids fabrication', () => {
  assert.ok(INSTRUCTIONS.includes('Web research skill'));
  assert.ok(INSTRUCTIONS.includes('cap_web_research'));
  assert.ok(INSTRUCTIONS.includes('cap_web_search'));
  assert.ok(/never invent a source/i.test(INSTRUCTIONS));
});

test('web-tool detection regex matches offered web tools and nothing else', () => {
  const isWeb = (name) => /^(cap_web_|web_(search|extract))/.test(name);
  assert.ok(isWeb('cap_web_search'));
  assert.ok(isWeb('cap_web_open'));
  assert.ok(isWeb('cap_web_read'));
  assert.ok(isWeb('cap_web_follow'));
  assert.ok(isWeb('cap_web_research'));
  assert.ok(isWeb('web_search_text'));
  assert.ok(isWeb('web_search_news'));
  assert.ok(isWeb('web_extract_content'));
  assert.ok(!isWeb('cap_memory_search'));
  assert.ok(!isWeb('cap_conversation_search'));
  assert.ok(!isWeb('cap_ui_help'));
  assert.ok(!isWeb('cap_answer_check'));
  assert.ok(!isWeb('create_file'));
});