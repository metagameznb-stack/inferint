"use strict";
// Qwen2 byte-level BPE. Only the selected local model's vocabulary is used.
// The daemon applies its own template, so request totals remain estimates.
const pieces =
  /(?:'[sSdDmMtT]|'[lL][lL]|'[vV][eE]|'[rR][eE])|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+/gu;
const alphabet = Array.from({ length: 256 }, (_, i) => i);
let next = 256;
for (let i = 0; i < 256; i++)
  if (i < 33 || (i > 126 && i < 161) || i === 173) alphabet[i] = next++;
const symbols = alphabet.map((n) => String.fromCodePoint(n));
function counter(info) {
  const merges = info?.["tokenizer.ggml.merges"],
    tokens = info?.["tokenizer.ggml.tokens"];
  if (
    info?.["tokenizer.ggml.pre"] !== "qwen2" ||
    info["tokenizer.ggml.model"] !== "gpt2" ||
    !Array.isArray(merges) ||
    merges.length > 300000 ||
    !Array.isArray(tokens) ||
    tokens.length > 350000
  )
    throw Error("Unrecognized tokenizer metadata");
  const vocab = new Set(tokens),
    ranks = new Map();
  if (!symbols.every((c) => vocab.has(c)))
    throw Error("Incomplete tokenizer vocabulary");
  for (const pair of merges) {
    if (
      typeof pair !== "string" ||
      pair.length > 1024 ||
      pair.indexOf(" ") <= 0 ||
      !vocab.has(pair.replace(" ", ""))
    )
      throw Error("Invalid tokenizer merge");
    ranks.set(pair, ranks.size);
  }
  return function count(text) {
    let total = 0;
    const cache = new Map();
    for (const [piece] of text.matchAll(pieces)) {
      if (cache.has(piece)) {
        total += cache.get(piece);
        continue;
      }
      const bytes = Buffer.from(piece);
      // Bound worst-case work on long identifiers and binary-looking input.
      if (bytes.length > 128) {
        total += bytes.length;
        continue;
      }
      const parts = Array.from(bytes, (b) => symbols[b]);
      while (parts.length > 1) {
        let best = Infinity,
          at = -1;
        for (let i = 0; i < parts.length - 1; i++) {
          const rank = ranks.get(parts[i] + " " + parts[i + 1]);
          if (rank < best) {
            best = rank;
            at = i;
          }
        }
        if (at < 0) break;
        parts.splice(at, 2, parts[at] + parts[at + 1]);
      }
      total += parts.length;
      if (cache.size < 8192) cache.set(piece, parts.length);
    }
    return total;
  };
}
function localEstimator() {
  let current;
  return async function estimate(c, serialized, request) {
    const tag = c.native?.tags?.models?.find(
      (t) => (t.name || t.model) === c.model,
    );
    const id = JSON.stringify([c.base, c.model, c.version, tag?.digest]);
    if (!tag?.digest || Buffer.byteLength(serialized) > 262144) return null;
    if (current?.id !== id || current.expires < Date.now()) {
      const promise = request(c, "/api/show", { model: c.model, verbose: true })
        .then((r) => counter(r.model_info))
        .catch(() => null);
      current = { id, promise, expires: Date.now() + 300000 };
    }
    const count = await current.promise;
    if (!count) return null;
    const input = count(serialized);
    return {
      tokens: Math.ceil(input * 1.12) + 192,
      estimated: true,
      source:
        "Model BPE from Ollama /api/show · template and tool overhead estimated",
    };
  };
}
module.exports = { counter, localEstimator };
