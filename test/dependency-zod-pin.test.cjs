'use strict';
// Disposition guard for GHSA-mrhx-c7xc-m3w5 / CVE-2023-54404 (zod <4.6.6, high).
// The only patched zod line (4.6.6+) is incompatible with @lmstudio/sdk@2.1.0
// (verified 2026-12-08: require-time TypeError '.innerType is not a function';
// zod-to-json-schema@3.25.2 also emits empty schemas for v4 objects).
// zod is therefore pinned to 3.25.76 via a direct dependency plus npm overrides.
// This test fails loudly if a future install drifts to a zod line the SDK cannot load.
const test = require('node:test');
const assert = require('node:assert/strict');

test('the pinned zod keeps @lmstudio/sdk loadable and instantiable', () => {
  assert.equal(require('zod/package.json').version, '3.25.76');
  const { LMStudioClient } = require('@lmstudio/sdk');
  assert.equal(typeof LMStudioClient, 'function');
  const client = new LMStudioClient({
    baseUrl: 'ws://127.0.0.1:1',
    logger: { info() {}, debug() {}, warn() {}, error() {} },
  });
  assert.equal(typeof client.llm.listLoaded, 'function');
  assert.equal(typeof client.llm.estimateResourcesUsage, 'function');
  assert.equal(typeof client.system.listDownloadedModels, 'function');
});

test('zod-to-json-schema renders real schemas for the pinned zod line', () => {
  const { default: zodToJsonSchema } = require('zod-to-json-schema');
  const z = require('zod');
  const schema = z.object({ a: z.string(), n: z.number().int().min(1) });
  const json = zodToJsonSchema(schema);
  assert.equal(json.type, 'object');
  assert.ok(json.properties && json.properties.a && json.properties.n);
});
