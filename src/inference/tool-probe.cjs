'use strict';
// Item 4 / debt D2 (requirement R3): advisory tool-surface probe. Offers a
// trivial tool and verifies the engine returns a STRUCTURED tool_call — the
// one measured fact that separates "this model+template surfaces tool calls"
// from "it does not". Advisory only, never prohibitive (R6): the result feeds
// diagnostics, discovery and recommendations as evidence; no probe result
// blocks anything. Transport problems prove nothing and stay unknown (C1
// evidence model, inference/evidence.cjs): a timeout, cancellation or
// transport error is not a finding — only a completed round can support
// "unsupported".
const { classifyPlainStall } = require('../tasks/failure-taxonomy.cjs');
const { fact } = require('./evidence.cjs');

const PROBE_TOOL = Object.freeze({
  type: 'function',
  function: {
    name: 'probe_surface_answer',
    description: 'Answer with a short string.',
    parameters: {
      type: 'object',
      properties: { answer: { type: 'string' } },
      required: ['answer'],
    },
  },
});

const PROBE_PROMPT = Object.freeze([
  {
    role: 'user',
    content:
      'Call the probe_surface_answer tool with answer="ok". Do not write prose.',
  },
]);

// `complete` mirrors the host completion seam (core.complete):
// (connection, key, messages, options) -> { content, tool_calls, ... }.
// Outcomes:
//   { supported: true,  attempts, evidence }
//   { supported: false, attempts, failureClass, evidence } — the D1 taxonomy
//     says whether the template/parser/engine failed to surface tools or the
//     model chose text.
//   { supported: null,  attempts, reason } — unknown; proves nothing.
async function probeToolSurface({
  complete,
  connection,
  key,
  messages,
  options = {},
  signal,
  attempts = 2,
} = {}) {
  if (typeof complete !== 'function')
    throw Error('A complete() seam is required');
  let lastText = '';
  const total = Math.max(1, attempts);
  for (let i = 1; i <= total; i++) {
    let result;
    try {
      result = await complete(connection, key, messages || PROBE_PROMPT, {
        ...options,
        maxTokens: options.maxTokens || 256,
        tools: [PROBE_TOOL],
        signal,
      });
    } catch (e) {
      // A transport error proves nothing about the capability (C1): stay
      // unknown rather than claiming the surface is unsupported.
      return { supported: null, attempts: i, reason: String(e?.message || e) };
    }
    const calls = result?.tool_calls || [];
    if (calls.some((c) => c?.function?.name === PROBE_TOOL.function.name))
      return { supported: true, attempts: i, evidence: { tool: PROBE_TOOL.function.name } };
    lastText = result?.content || '';
  }
  const stall = classifyPlainStall({
    offeredTools: [PROBE_TOOL],
    lastText,
  });
  return {
    supported: false,
    attempts: total,
    failureClass: stall.class,
    evidence: stall.evidence,
  };
}

// Convert a probe result into a C1 evidence fact (evidence.cjs): a completed
// probe is first-hand harness knowledge (origin "harness") — verified when it
// confirmed the surface, unsupported when the engine completed every attempt
// without surfacing a structured call, unknown when the probe could not
// complete. The failure class rides along as diagnostic context, never as a
// gate.
function probeEvidenceFact(
  probe,
  { at = new Date().toISOString(), source = 'tool-surface-probe' } = {},
) {
  const status =
    probe?.supported === true
      ? 'verified'
      : probe?.supported === false
        ? 'unsupported'
        : 'unknown';
  return fact({
    origin: 'harness',
    source,
    status,
    value: probe?.supported ?? null,
    at,
    failureClass: probe?.failureClass || null,
    reason: probe?.reason || null,
  });
}

module.exports = { PROBE_TOOL, PROBE_PROMPT, probeToolSurface, probeEvidenceFact };