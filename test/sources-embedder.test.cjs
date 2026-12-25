'use strict';
// sources/embedder.cjs: bridges an embedding capability to the {query, document}
// interface SourcesService consumes. Tested offline with mock providers — the
// live Qwen3 server path is verified separately (not in this suite).
const test = require('node:test'), assert = require('node:assert/strict');
const { memoryEmbedder, providerEmbedder, decodeVector, averageVector } = require('../src/sources/embedder.cjs');

// Encode a vector the same way the memory worker does: raw Float32 bytes -> base64.
function encodeVector(vec) {
  const f = Float32Array.from(vec);
  return Buffer.from(f.buffer, f.byteOffset, f.byteLength).toString('base64');
}

test('decodeVector/averageVector: round-trip and averaging helpers', () => {
  const v = [0.25, -0.5, 1.0];
  assert.deepEqual(decodeVector(encodeVector(v)), v);
  // mean of [[0,0],[1,2],[3,4]] = [(0+1+3)/3, (0+2+4)/3]
  assert.deepEqual(averageVector([[0, 0], [1, 2], [3, 4]]), [4 / 3, 2]);
  assert.equal(averageVector([]), null);
  assert.deepEqual(averageVector([null, [1]]), [1]); // nulls filtered, single valid vector
});

test('memoryEmbedder: decodes base64 vectors from the app embedding path', async () => {
  // Binary-exact values so the Float32 round-trip is lossless.
  const qvec = [0.5, 0.25, 0.125];
  const dvec = [0.75, 0.375, 0.0625];
  const memoryProvider = {
    profiles: async () => [{ id: 'p1', profileHash: 'h1', dimension: 3 }],
    embed: async (profile, kind, text) => ({
      profileHash: 'h1',
      dimension: 3,
      parts: [{ start: 0, end: text.length, textHash: 'x', data: encodeVector(kind === 'query' ? qvec : dvec) }],
    }),
  };
  const embedder = memoryEmbedder(memoryProvider);
  assert.deepEqual(await embedder.query('hello'), qvec);
  assert.deepEqual(await embedder.document('world'), dvec);
});

test('memoryEmbedder: no configured profile -> null (lexical fallback), never embeds', async () => {
  const memoryProvider = {
    profiles: async () => [],
    embed: async () => {
      throw Error('must not embed when no profile is configured');
    },
  };
  const embedder = memoryEmbedder(memoryProvider);
  assert.equal(await embedder.query('hello'), null);
  assert.equal(await embedder.document('world'), null);
});

test('memoryEmbedder: document averages multiple segment parts', async () => {
  const memoryProvider = {
    profiles: async () => [{ id: 'p1', profileHash: 'h1', dimension: 1 }],
    embed: async (profile, kind, text) => ({
      profileHash: 'h1',
      dimension: 1,
      parts: [
        { start: 0, end: 1, textHash: 'a', data: encodeVector([0.0]) },
        { start: 1, end: 2, textHash: 'b', data: encodeVector([1.0]) },
      ],
    }),
  };
  const embedder = memoryEmbedder(memoryProvider);
  assert.deepEqual(await embedder.document('ab'), [0.5]);
});

test('memoryEmbedder: truncates document text to the worker budget', async () => {
  let seen = null;
  const memoryProvider = {
    profiles: async () => [{ id: 'p1', profileHash: 'h1', dimension: 1 }],
    embed: async (profile, kind, text) => {
      seen = text;
      return { profileHash: 'h1', dimension: 1, parts: [{ start: 0, end: text.length, textHash: 'x', data: encodeVector([1]) }] };
    },
  };
  const embedder = memoryEmbedder(memoryProvider, { maxText: 10 });
  await embedder.document('x'.repeat(50));
  assert.equal(seen.length, 10);
});

test('providerEmbedder: wraps a LlamaEmbeddingProvider-style {query, segments}', async () => {
  const provider = {
    query: (text) => [text.length, 1.0],
    segments: ({ text }) => [{ start: 0, end: text.length, vector: [text.length, 1.0] }],
  };
  const embedder = providerEmbedder(provider);
  assert.deepEqual(await embedder.query('abc'), [3, 1.0]);
  assert.deepEqual(await embedder.document('abcd'), [4, 1.0]);
});

test('providerEmbedder: averages multi-part segments for one document vector', async () => {
  const provider = {
    query: (text) => [1],
    segments: ({ text }) => [
      { start: 0, end: 1, vector: [0] },
      { start: 1, end: 2, vector: [2] },
    ],
  };
  const embedder = providerEmbedder(provider);
  assert.deepEqual(await embedder.document('ab'), [1]);
});