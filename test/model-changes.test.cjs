"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  vm = require("node:vm");
const {
  startInferenceServer,
  models,
} = require("./fixtures/inference-server.cjs");
const core = require("../src/core.cjs");
const Primary = require("../src/remote/primary.cjs");
const { ControlService } = require("../src/control/service.cjs");
const { modelProfile } = require("../src/inference/model-profile.cjs");

async function setup(t) {
  const data = models.map((id, i) => ({
    id,
    context_length: i ? 16384 : 2048,
    capabilities: { tools: !!i },
  }));
  const f = await startInferenceServer({
    metadata: { "/v1/models": { data } },
    captureSampling: true,
  });
  t.after(f.close);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-b4-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new core.Store(root);
  const c = { ...(await core.inspect(f.base)), id: "server" };
  store.state.connections = [c];
  const driver = require("../src/control/request-driver.cjs").create();
  const create = (store) =>
    new ControlService({
      store,
      inspect: async () => c,
      drivers: { [c.kind]: driver },
    });
  return { f, store, c, driver, create };
}

test("B4 switch, send and reopen preserve each model's context, tools and settings", async (t) => {
  const { f, store, c, create } = await setup(t);
  const service = create(store);
  const chat = store.newChat(c.id, models[0]);
  for (const [i, model] of models.entries()) {
    await service.enable(c.base, model);
    const p = await service.preview({
      base: c.base,
      model,
      patch: { temperature: i ? 0.8 : 0.2, max_tokens: i ? 3000 : 128 },
    });
    await service.apply(p.token);
  }
  for (const i of [0, 1, 0]) {
    const model = models[i];
    Primary.select(store, { chatId: chat.id, connectionId: c.id, model });
    const reopened = new core.Store(store.root),
      controls = create(reopened);
    const selected = Primary.current(reopened).model;
    assert.equal(selected, model);
    const profile = modelProfile(c, selected, controls);
    assert.deepEqual(profile, { context: i ? 16384 : 2048, tools: !!i });
    const generation = controls.generation(c.base, selected);
    await core.complete(
      { ...c, model: selected, context: profile.context },
      "",
      [{ role: "user", content: "Hi" }],
      {
        tools: [
          {
            type: "function",
            function: { name: "fixture", parameters: { type: "object" } },
          },
        ],
        generation,
        maxTokens: generation.max_tokens,
      },
    );
    const sent = f.requests.at(-1);
    assert.equal(sent.hasTools, !!i);
    assert.deepEqual(sent.sampling, {
      temperature: i ? 0.8 : 0.2,
      max_tokens: i ? 3000 : 128,
    });
  }
});
test("B4 late success and failure cannot replace a newer observation", async (t) => {
  const { store, c, driver, create } = await setup(t);
  const service = create(store);
  await service.enable(c.base, models[0]);
  const b = service.binding(c.base, models[0]);
  for (const fail of [false, true]) {
    const delayed = Promise.withResolvers(),
      started = Promise.withResolvers();
    driver.read = () => {
      started.resolve();
      return delayed.promise;
    };
    const old = service.sync(b);
    await started.promise;
    driver.read = async () => ({ loaded: true, context: 8192, values: {} });
    await service.sync(b);
    if (fail) delayed.reject(Error("stale"));
    else delayed.resolve({ loaded: true, context: 256, values: {} });
    await old;
    assert.equal(service.view(c.base, b.model).observation.online, true);
    assert.equal(service.context(c.base, b.model), 8192);
    assert.equal(
      new core.Store(store.root).state.runnerControls[b.id].lastKnown.context,
      8192,
    );
  }
});
test("B4 unknown model does not inherit another model's active window or tool claim", () => {
  const c = {
    context: 8192,
    models: [{ id: "a", context: 8192, supports_tools: true }, { id: "b" }],
  };
  assert.deepEqual(modelProfile(c, "b"), { context: null, tools: null });
});
test("B4 an old preview and apply cannot overwrite a new panel even after switching back", async () => {
  const source = fs.readFileSync("src/renderer/app.js", "utf8");
  const pending = Promise.withResolvers(),
    applying = Promise.withResolvers();
  let button,
    writes = 0;
  const box = {
    replaceChildren() {
      writes++;
    },
    append(b) {
      button = b;
    },
  };
  const ctx = {
    controlPanelKey: "base|a",
    controlEpoch: 1,
    controlReviewId: 0,
    controlDraft: {},
    controlInvalid: new Set(),
    InferintControlActions: { preview: () => ({}) },
    action: (name) =>
      name === "control-preview" ? pending.promise : applying.promise,
    $: () => box,
    el: () => ({}),
    notice: assert.fail,
  };
  vm.createContext(ctx);
  vm.runInContext(
    source
      .slice(source.indexOf("async function reviewControl("))
      .split("\n\n")[0],
    ctx,
  );
  const old = ctx.reviewControl("base", "a", "apply");
  ctx.controlEpoch += 2;
  pending.resolve({});
  await old;
  assert.equal(writes, 0);
  await ctx.reviewControl("base", "a", "apply");
  assert.equal(writes, 1);
  const saving = button.onclick();
  ctx.controlEpoch++;
  ctx.controlPanelKey = "base|b";
  ctx.controlDraft = { temperature: 0.4 };
  applying.resolve({});
  await saving;
  assert.equal(ctx.controlDraft.temperature, 0.4);
});
