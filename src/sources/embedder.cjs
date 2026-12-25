'use strict';
// Bridges an embedding capability to the {query, document} interface that
// SourcesService expects. Two flavours:
//   - memoryEmbedder: the app's authorized project-memory embedding path
//     (projects/memory/runtime-provider.cjs). Routes through the real, policy-
//     gated worker embedding, so it activates automatically once an embedding
//     profile is configured; returns null when none exists.
//   - providerEmbedder: a LlamaEmbeddingProvider instance directly (duck-typed
//     via .query/.segments). Used for standalone/live verification.
// Both return null (never throw) when no profile is available, so the service
// falls back to lexical search instead of erroring the turn.
function decodeVector(base64) {
  const buf = Buffer.from(base64, 'base64');
  const f32 = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  return Array.from(f32);
}
function averageVector(vectors) {
  const valid = (vectors || []).filter((v) => Array.isArray(v) && v.length);
  if (!valid.length) return null;
  const dim = valid[0].length;
  const out = new Array(dim).fill(0);
  for (const v of valid) for (let i = 0; i < dim; i++) out[i] += v[i] / valid.length;
  return out;
}
// The app's embedding seam. `memoryProvider` is the runtimeProvider object
// ({profiles, embed}). The first configured profile is used. Profile lookups
// are cached on success; a failed lookup is not cached so a later-configured
// profile is picked up without a restart.
function memoryEmbedder(memoryProvider, { maxText = 1800 } = {}) {
  let cached; // undefined = not yet resolved; null = none configured; object = profile
  const getProfile = async () => {
    if (cached !== undefined) return cached;
    const profiles = await memoryProvider.profiles();
    cached = Array.isArray(profiles) && profiles.length ? profiles[0] : null;
    return cached;
  };
  return {
    async query(text, signal) {
      const profile = await getProfile();
      if (!profile) return null;
      const result = await memoryProvider.embed(profile, 'query', String(text), signal);
      return result && result.parts && result.parts[0] ? decodeVector(result.parts[0].data) : null;
    },
    async document(text, signal) {
      const profile = await getProfile();
      if (!profile) return null;
      const body = String(text).slice(0, maxText);
      const result = await memoryProvider.embed(profile, 'document', body, signal);
      if (!result || !Array.isArray(result.parts) || !result.parts.length) return null;
      return averageVector(result.parts.map((p) => decodeVector(p.data)));
    },
  };
}
// Providers (LlamaEmbeddingProvider) return Float32Array (TypedArray) vectors,
// which fail Array.isArray checks in cosine/averageVector. Normalize to plain
// arrays at this boundary so downstream ranking code stays simple.
function toArray(v) {
  if (Array.isArray(v)) return v;
  if (v && typeof v.length === 'number') return Array.from(v);
  return v;
}
// Wraps a LlamaEmbeddingProvider (or any {query, segments} provider) directly.
function providerEmbedder(provider) {
  return {
    async query(text, signal) {
      const v = await provider.query(text, signal);
      return v ? toArray(v) : v;
    },
    async document(text, signal) {
      const body = String(text);
      const parts = await provider.segments({ start: 0, end: body.length, text: body }, signal);
      return averageVector((parts || []).map((p) => toArray(p.vector)));
    },
  };
}
module.exports = { memoryEmbedder, providerEmbedder, decodeVector, averageVector };