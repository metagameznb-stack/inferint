'use strict';
// Item 4 / debt D1 (requirement R9): failure taxonomy for "tools were offered
// but the engine never returned structured tool_calls". This separates a
// chat-template/parser/engine gap from a genuine model text choice — the
// conflation that made "Repeated plain responses produced no tool evidence"
// blame the model even when the template never surfaced a tool call (the
// Qwen2.5-Coder-7B-on-llama.cpp evidence in the debt record).
// Deterministic, dependency-free, diagnostic-only: a class never gates
// execution (R6 — capability findings inform recommendations, they never
// prohibit).
const CLASSES = Object.freeze([
  // No tools were offered to the engine — a host/config fact, not a model fact.
  'tools_not_offered',
  // Plain text shows tool-call intent (a fenced block, a call-like JSON key,
  // or an explicit mention of an offered tool name): the model tried to act
  // but the structured call never arrived — template/parser/engine gap likely.
  'tool_surface_suspect',
  // Plain prose with no tool intent — the model chose text.
  'model_text_choice',
]);

// Tool-call-shaped content in plain text. Deliberately conservative: a fenced
// block or a call-like key is strong intent; tool-name mentions are checked
// against the actually-offered names by the caller's data, not hardcoded here.
const TOOLISH = /```|"(?:name|arguments|parameters|function_call|tool_call|tool_calls)"\s*:/;

function classifyPlainStall({ offeredTools = [], lastText = '' } = {}) {
  const names = (Array.isArray(offeredTools) ? offeredTools : [])
    .map((t) => t?.function?.name)
    .filter((n) => typeof n === 'string' && n);
  if (!names.length) return { class: 'tools_not_offered', evidence: { offered: 0 } };
  const text = String(lastText || '');
  const mentions = names.filter((n) => text.includes(n));
  const toolish = TOOLISH.test(text);
  if (mentions.length || toolish)
    return { class: 'tool_surface_suspect', evidence: { offered: names.length, mentions, toolish } };
  return { class: 'model_text_choice', evidence: { offered: names.length } };
}

module.exports = { CLASSES, classifyPlainStall };