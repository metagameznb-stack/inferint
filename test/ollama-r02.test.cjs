"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { inventory } = require("../src/inference/ollama-state.cjs");
const adapters = require("../src/runner-adapters.cjs");
const { modelProfile } = require("../src/inference/model-profile.cjs");
const { createDrivers } = require("../src/control/drivers.cjs");
const model = "small:latest";
function fixture() {
  return {
    tags: {
      models: [
        { name: model, digest: "a" },
        { name: "large", digest: "b" },
      ],
    },
    running: {
      models: [
        { name: "large", context_length: 8192, size_vram: 0, size: 120 },
      ],
    },
    shows: {
      [model]: {
        details: { family: "qwen3", quantization_level: "Q4_K_M" },
        model_info: { "qwen3.context_length": 40960 },
        capabilities: ["tools", "thinking"],
        parameters: 'temperature 0\nnum_ctx 2048\nstop "private"\nfoo 1',
      },
      large: { capabilities: ["completion"] },
    },
  };
}
test("R02 installed, resident and unknown models use distinct evidence", async () => {
  const native = fixture();
  const c = await adapters.inspect(async (route, body) => {
    if (route === "/api/version") return { version: "0.40.21" };
    if (route === "/v1/models")
      return { data: [{ id: model }, { id: "large" }] };
    if (route === "/api/show") return native.shows[body.model];
    if (route === "/api/tags") return native.tags;
    if (route === "/api/ps") return native.running;
    throw Error("HTTP 404");
  });
  assert.equal(c.kind, "ollama");
  const [small, large] = c.models;
  assert.deepEqual(modelProfile(c, model), { context: null, tools: true });
  assert.deepEqual(modelProfile(c, "large"), { context: 8192, tools: false });
  assert.equal(small.ollama.installed, true);
  assert.equal(small.loaded, false);
  assert.equal(small.ollama.modelLimit, 40960);
  assert.equal(adapters.runtime(c, { model }).modelLimit, 40960);
  assert.deepEqual(small.ollama.configured, { temperature: 0, num_ctx: 2048 });
  assert.equal(large.ollama.vramBytes, 0);
  delete native.running;
  assert.equal(inventory(native, model).loaded, null);
  assert.equal(inventory(native, model).context, null);
});
test("R02 reload verifies eviction before loading, retains context and never touches another model", async () => {
  const native = fixture(),
    c = { kind: "ollama", native, version: "test" };
  const b = { model, base: "http://127.0.0.1:1234", authority: {} };
  const resident = { name: model, context_length: 3072 };
  native.running.models.push(resident);
  const events = [];
  let pending = false;
  const driver = createDrivers({
    store: { root: "." },
    inspect: async () => {
      if (pending) {
        pending = false;
        events.push("old");
        return structuredClone(c);
      }
      if (events.at(-1) === "old") {
        native.running.models.pop();
        events.push("evicted");
      }
      return c;
    },
    request: async (base, route, body) => {
      assert.equal(route, "/api/generate");
      assert.equal(body.model, model);
      if (body.keep_alive === 0) {
        pending = true;
        events.push("unload");
      } else {
        assert.equal(events.at(-1), "evicted");
        assert.equal(body.options.num_ctx, 3072);
        events.push("load");
        native.running.models.push(resident);
      }
    },
  }).ollama;
  const before = await driver.read(c, b);
  await driver.execute(b, before, {}, "reload");
  await driver.verify(c, b, before, {}, "reload");
  assert.deepEqual(events, ["unload", "old", "evicted", "load"]);
  assert.equal(native.running.models[0].name, "large");
  b.lastKnown = before;
  native.running.models.pop();
  const cold = await driver.read(c, b);
  assert.equal(cold.context, null);
  assert.equal(cold.resumeContext, 3072);
  native.tags.models[0].digest = "replacement";
  assert.equal((await driver.read(c, b)).resumeContext, null);
  await assert.rejects(driver.restore(b, before), /digest changed/);
  native.running = null;
  await assert.rejects(driver.read(c, b), /runtime state unavailable/);
});
