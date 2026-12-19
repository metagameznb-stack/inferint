"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { CATALOG } = require("../src/runner-adapters.cjs");
const cases = require("./fixtures/adapter-cases.cjs");
const { contract } = require("./fixtures/adapter-contract.cjs");
const core = require("../src/core.cjs");
test("B1 covers every catalog adapter and both generic protocols", () => {
  assert.deepEqual(
    Object.keys(cases).sort(),
    [
      ...Object.keys(CATALOG),
      "openai-compatible",
      "anthropic-compatible",
    ].sort(),
  );
});
for (const name of Object.keys(cases))
  test("B1 " + name, { timeout: 20000 }, () => contract(name));
test("B1 rejects a broken adapter that silently sends the first model", async () => {
  const broken = {
    inspect: core.inspect,
    complete: (c, ...args) =>
      core.complete({ ...c, model: c.models[0].id }, ...args),
  };
  await assert.rejects(
    contract("llama.cpp", broken),
    /selected model was not sent/,
  );
});
