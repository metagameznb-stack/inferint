"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const os = require("node:os"),
  path = require("node:path"),
  fs = require("node:fs");
const { Store } = require("../src/core.cjs");
const { ControlService } = require("../src/control/service.cjs");
const { modelProfile } = require("../src/inference/model-profile.cjs");
function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-r01-test-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(root),
    base = "https://inference.example",
    model = "chat";
  const c = {
    base,
    id: "server",
    kind: "llama.cpp",
    version: "b11960",
    models: [
      {
        id: model,
        context: 2048,
        metadata: { n_vocab: 300, n_ctx_train: 40960 },
      },
    ],
    props: {
      model_alias: model,
      chat_template_caps: { supports_tools: true },
      default_generation_settings: {
        params: { samplers: ["temperature", "top_k"] },
      },
    },
  };
  store.state.connections = [c];
  let inspections = 0;
  const service = new ControlService({
    store,
    drivers: {
      "llama.cpp": { authorize: () => assert.fail("lifecycle driver invoked") },
    },
    inspect: async (endpoint) => {
      assert.equal(endpoint, base);
      inspections++;
      return c;
    },
  });
  return { service, store, base, model, c, count: () => inspections };
}
test("R01 request tuning is bound to a saved model and cannot grant remote lifecycle control", async (t) => {
  const { service, store, base, model, count } = setup(t);
  await assert.rejects(service.enable(base, model), /loopback/);
  await assert.rejects(
    service.enable(base, "other", { requestOnly: true }),
    /saved connection/,
  );
  await assert.rejects(
    service.enable("https://unknown.example", model, { requestOnly: true }),
    /saved connection/,
  );
  assert.equal(count(), 0);
  const view = await service.enable(base, model, { requestOnly: true });
  assert.deepEqual(view.actions, []);
  assert(view.settings.every((d) => d.scope === "next-request"));
  const field = (id) => view.settings.find((d) => d.id === id);
  assert.equal(field("max_tokens").max, 2047);
  assert.equal(field("top_k").max, 300);
  assert.equal(field("top_p").available, false);
  await assert.rejects(
    service.preview({ base, model, action: "reload" }),
    /Unsupported/,
  );
  await assert.rejects(
    service.preview({ base, model, patch: { threads: 8 } }),
    /Unsupported/,
  );
  await assert.rejects(
    service.preview({ base, model, patch: { top_p: 0.5 } }),
    /unavailable/,
  );
  const plan = await service.preview({
    base,
    model,
    patch: { temperature: 0.25, top_k: 30 },
  });
  await service.apply(plan.token);
  assert.deepEqual(service.generation(base, model), {
    temperature: 0.25,
    top_k: 30,
  });
  const n = count();
  store.state.connections = [];
  await service.refresh();
  assert.equal(count(), n);
});
test("R01 template tool support is scoped to the matching model, including explicit false", (t) => {
  const { c, model } = setup(t);
  assert.equal(modelProfile(c, model).tools, true);
  c.props.chat_template_caps.supports_tools = false;
  assert.equal(modelProfile(c, model).tools, false);
  c.models.push({ id: "other" });
  assert.equal(modelProfile(c, "other").tools, null);
  delete c.props.model_alias;
  assert.equal(modelProfile(c, model).tools, null);
});
