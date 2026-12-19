"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const S = require("../src/inference/settings-discovery.cjs"),
  E = require("../src/inference/evidence.cjs"),
  { modelContext, modelProfile } = require("../src/inference/model-profile.cjs");

const model = "fixture",
  base = "http://127.0.0.1:1234",
  at = "2026-12-19T00:00:00.000Z";
const connection = (extra) => ({
  id: "c",
  base,
  kind: "openai-compatible",
  protocol: "openai",
  version: "b11960-8642541b2",
  checked: at,
  models: [{ id: model, metadata: null, loaded: null, context: null }],
  context: null,
  native: {},
  ...extra,
});
const factOk = (f) => {
  assert.ok(E.ORIGINS.includes(f.origin));
  assert.ok(E.STATUSES.includes(f.status));
  assert.equal(f.at, at);
  assert.equal(typeof f.source, "string");
  assert.ok(f.source.length > 0);
};

test("C2 identity carries server build, protocol and model ID as C1 facts", () => {
  const snap = S.discover(connection(), model);
  factOk(snap.identity.build);
  assert.equal(snap.identity.build.value, "b11960-8642541b2");
  assert.equal(snap.identity.build.origin, "server");
  assert.equal(snap.identity.build.status, "reported");
  factOk(snap.identity.protocol);
  assert.equal(snap.identity.protocol.value, "openai");
  assert.equal(snap.identity.protocol.origin, "harness");
  assert.equal(snap.identity.protocol.status, "verified");
  factOk(snap.identity.model);
  assert.equal(snap.identity.model.value, model);
  assert.equal(snap.identity.model.origin, "harness");
});

test("C2 identity reports model architecture and quantization from metadata", () => {
  const c = connection({
    models: [
      {
        id: model,
        metadata: {
          architectures: ["qwen3"],
          quantization_config: { quant_method: "Q4_K_M" },
        },
        loaded: null,
        context: null,
      },
    ],
  });
  const snap = S.discover(c, model);
  factOk(snap.identity.architecture);
  assert.equal(snap.identity.architecture.value, "qwen3");
  assert.equal(snap.identity.architecture.origin, "model");
  assert.equal(snap.identity.architecture.status, "reported");
  factOk(snap.identity.quantization);
  assert.equal(snap.identity.quantization.value, "Q4_K_M");
  assert.equal(snap.identity.quantization.origin, "model");
  assert.equal(snap.identity.quantization.status, "reported");
});

test("C2 identity omits unavailable fields instead of guessing", () => {
  const snap = S.discover(connection(), model);
  assert.equal(snap.identity.architecture, undefined);
  assert.equal(snap.identity.quantization, undefined);
  assert.equal(snap.identity.tokenizer, undefined);
});

test("C2 identity reads Ollama architecture and quantization from /api/show", () => {
  const c = connection({
    kind: "ollama",
    models: [{ id: model, metadata: null, loaded: true, context: null }],
    native: {
      tags: {
        models: [
          { name: model, details: { family: "qwen3", quantization_level: "Q4_K_M" } },
        ],
      },
      running: { models: [{ name: model, context_length: 8192 }] },
      shows: {
        [model]: {
          model_info: {
            "general.architecture": "qwen3",
            "qwen3.context_length": 131072,
          },
          details: { family: "qwen3", quantization_level: "Q4_K_M" },
        },
      },
    },
  });
  const snap = S.discover(c, model);
  factOk(snap.identity.architecture);
  assert.equal(snap.identity.architecture.value, "qwen3");
  assert.equal(snap.identity.architecture.source, "Ollama /api/show");
  assert.equal(snap.identity.quantization.value, "Q4_K_M");
  assert.equal(snap.identity.quantization.source, "Ollama /api/show");
});

test("C2 identity exposes the tokenizer only when the adapter contract declares routes", () => {
  const c = connection({
    kind: "tabbyapi",
    models: [{ id: model, metadata: null, loaded: null, context: null }],
    native: { tabbyModel: { id: model } },
  });
  const snap = S.discover(c, model);
  factOk(snap.identity.tokenizer);
  assert.equal(snap.identity.tokenizer.origin, "server");
  assert.equal(snap.identity.tokenizer.status, "reported");
  assert.ok(Array.isArray(snap.identity.tokenizer.value));
  assert.ok(snap.identity.tokenizer.value.includes("/v1/token/encode"));
});

test("a 128K model served at 8K shows both limits and profiles the active one", () => {
  const c = connection({
    models: [
      { id: model, metadata: { n_ctx_train: 131072 }, loaded: null, context: null },
    ],
    context: 8192,
  });
  const snap = S.discover(c, model);
  const byId = Object.fromEntries(snap.features.map((f) => [f.id, f]));
  assert.ok(
    byId["context.native_max"].evidence.some((e) => e.value === 131072),
    "training maximum must stay visible",
  );
  assert.ok(
    byId["context.active"].evidence.some((e) => e.value === 8192),
    "active served context must stay visible",
  );
  // Remaining space is computed from the ACTIVE limit, never the training maximum.
  assert.equal(modelContext(c, model), 8192);
  assert.equal(modelProfile(c, model).context, 8192);
});
