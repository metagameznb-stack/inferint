'use strict';
// Item 4 / debt D2 (R3): the tool-surface probe is advisory only (R6) and
// honest about what it cannot prove (C1): transport errors stay unknown —
// only a completed round can support "unsupported".
const test = require('node:test'),
  assert = require('node:assert/strict');
const {
  probeToolSurface,
  probeEvidenceFact,
  PROBE_TOOL,
} = require('../src/inference/tool-probe.cjs');

const structured = () => ({
  content: '',
  tool_calls: [
    {
      id: 'c1',
      type: 'function',
      function: {
        name: PROBE_TOOL.function.name,
        arguments: '{"answer":"ok"}',
      },
    },
  ],
});

test('a structured tool_call proves the surface (verified)', async () => {
  const r = await probeToolSurface({
    complete: async () => structured(),
    connection: {},
    key: 'k',
  });
  assert.equal(r.supported, true);
  const fact = probeEvidenceFact(r, { at: '2026-12-27T00:00:00.000Z' });
  assert.equal(fact.origin, 'harness');
  assert.equal(fact.status, 'verified');
  assert.equal(fact.value, true);
});

test('completed rounds without a structured call are unsupported, classified by D1', async () => {
  const toolish = await probeToolSurface({
    complete: async () => ({
      content:
        '```json\n{"name":"probe_surface_answer","arguments":{"answer":"ok"}}\n```',
      tool_calls: [],
    }),
    connection: {},
    key: 'k',
  });
  assert.equal(toolish.supported, false);
  assert.equal(toolish.failureClass, 'tool_surface_suspect');
  const prose = await probeToolSurface({
    complete: async () => ({ content: 'Sure! The answer is ok.', tool_calls: [] }),
    connection: {},
    key: 'k',
  });
  assert.equal(prose.failureClass, 'model_text_choice');
  assert.equal(
    probeEvidenceFact(toolish, { at: '2026-12-27T00:00:00.000Z' }).status,
    'unsupported',
  );
});

test('a transport error proves nothing — the probe stays unknown, never unsupported', async () => {
  const r = await probeToolSurface({
    complete: async () => {
      throw Error('ECONNREFUSED');
    },
    connection: {},
    key: 'k',
  });
  assert.equal(r.supported, null);
  assert.match(r.reason, /ECONNREFUSED/);
  const fact = probeEvidenceFact(r, { at: '2026-12-27T00:00:00.000Z' });
  assert.equal(fact.status, 'unknown');
  assert.equal(fact.value, null);
});

test('the probe offers exactly one trivial tool and runs the bounded attempts', async () => {
  let calls = 0;
  const r = await probeToolSurface({
    complete: async (_c, _k, messages, options) => {
      calls++;
      assert.equal(options.tools.length, 1);
      assert.equal(
        options.tools[0].function.name,
        PROBE_TOOL.function.name,
      );
      assert.ok(Array.isArray(messages) && messages.length);
      return { content: 'no tools here', tool_calls: [] };
    },
    connection: {},
    key: 'k',
    attempts: 2,
  });
  assert.equal(calls, 2);
  assert.equal(r.supported, false);
  assert.equal(r.attempts, 2);
});