"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const S = require("../src/inference/settings-discovery.cjs"),
  E = require("../src/inference/evidence.cjs");

const model = "fixture",
  at = "2026-12-19T00:00:00.000Z";
const connection = (extra) => ({
  id: "c",
  base: "http://127.0.0.1:1234",
  kind: "openai-compatible",
  protocol: "openai",
  version: "fixture-1",
  checked: at,
  models: [{ id: model, metadata: null, loaded: null, context: null }],
  context: null,
  native: {},
  props: {},
  ...extra,
});
const feature = (snap, id) => snap.features.find((f) => f.id === id);
const factOk = (f) => {
  assert.ok(E.ORIGINS.includes(f.origin));
  assert.ok(E.STATUSES.includes(f.status));
  assert.equal(f.at, at);
  assert.ok(typeof f.source === "string" && f.source.length > 0);
};

test("C4 parallel tool calls map from chat-template capabilities", () => {
  const c = connection({
    props: { chat_template_caps: { supports_parallel_tool_calls: true } },
  });
  const snap = S.discover(c, model),
    f = feature(snap, "generation.parallel_tools");
  assert.ok(f);
  assert.equal(f.value, true);
  assert.equal(f.status, "advertised");
  const fact = f.evidence.find((e) =>
    String(e.source).includes("chat_template_caps"),
  );
  assert.ok(fact);
  factOk(fact);
});

test("C4 structured output maps from the server settings schema", () => {
  const snap = S.discover(connection(), model, {
    catalog: { settings: [{ id: "response_format" }, { id: "seed" }] },
  });
  const f = feature(snap, "generation.structured");
  assert.ok(f);
  assert.equal(f.value, true);
  assert.equal(f.status, "advertised");
  const fact = f.evidence.find((e) => e.source === "Server settings schema");
  assert.ok(fact);
  factOk(fact);
  // Unrelated settings never trigger the structured fact.
  assert.equal(
    feature(
      S.discover(connection(), model, {
        catalog: { settings: [{ id: "seed" }] },
      }),
      "generation.structured",
    ).value,
    null,
  );
});

test("C4 unreported generation capabilities stay unknown, never false negatives", () => {
  const snap = S.discover(connection(), model);
  for (const id of ["generation.parallel_tools", "generation.structured"]) {
    const f = feature(snap, id);
    assert.ok(f, id + " skeleton exists");
    assert.equal(f.status, "unknown");
    assert.equal(f.value, null);
    assert.deepEqual(f.evidence, []);
  }
});
