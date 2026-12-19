"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const {
  startInferenceServer,
  models,
  answer,
} = require("./fixtures/inference-server.cjs");
const core = require("../src/core.cjs");
const { ControlService } = require("../src/control/service.cjs");
const model = models[1];
const messages = [{ role: "user", content: "private input" }];
async function server(t, anthropic = false) {
  const f = await startInferenceServer({ captureSampling: true, anthropic });
  t.after(f.close);
  return f;
}
for (const protocol of ["openai", "anthropic"]) {
  test(
    "B3 " + protocol + " sends supported controls only and explains omissions",
    async (t) => {
      const f = await server(t, protocol === "anthropic");
      const connection = { ...(await core.inspect(f.base)), model };
      assert.equal(connection.protocol, protocol);
      const reply = await core.complete(connection, "", messages, {
        maxTokens: 37,
        generation: {
          temperature: 0,
          top_p: 0.8,
          top_k: 25,
          seed: 5,
          parallel: 16,
          context_tokens: 4096,
        },
      });
      const request = f.requests.at(-1);
      assert.equal(reply.content, answer);
      assert.deepEqual(request.sampling, {
        temperature: 0,
        top_p: 0.8,
        max_tokens: 37,
      });
      assert.equal(request.hasLifecycleFields, false);
      assert.deepEqual(
        reply.omittedSettings.map((s) => s.id),
        ["top_k", "seed"],
      );
      assert(reply.omittedSettings.every((s) => s.reason.includes("mapping")));
      assert(!JSON.stringify(f.requests).includes("private input"));
    },
  );
}
test("B3 sampler chain, vocabulary and context constrain actual requests", async (t) => {
  const f = await server(t);
  const c = {
    base: f.base,
    model,
    kind: "llama.cpp",
    version: "b11960",
    context: 1024,
    models: [{ id: model, metadata: { n_vocab: 512 } }],
  };
  for (const maxTokens of [0, -1, 1.5, NaN]) {
    await assert.rejects(core.complete(c, "", messages, { maxTokens }), /allowed range/);
  }
  for (const generation of [
    { temperature: 2.1 },
    { top_p: 0 },
    { top_k: 513 },
    { top_k: 1.5 },
    { repeat_last_n: 1025 },
    { seed: -2 },
    { min_p: NaN },
  ]) {
    await assert.rejects(
      core.complete(c, "", messages, { maxTokens: 50, generation }),
      /allowed range/,
    );
  }
  assert.equal(f.requests.length, 0);
  c.props = {
    default_generation_settings: {
      params: { samplers: ["temperature", "top_k"] },
    },
  };
  const reply = await core.complete(c, "", messages, {
    maxTokens: 50,
    generation: {
      temperature: 0.5,
      top_k: 512,
      top_p: 0.4,
      repeat_penalty: 1.1,
      seed: 0,
    },
  });
  assert.deepEqual(f.requests.at(-1).sampling, {
    temperature: 0.5,
    top_k: 512,
    seed: 0,
    max_tokens: 50,
  });
  assert.deepEqual(
    reply.omittedSettings.map((o) => o.id),
    ["top_p", "repeat_penalty"],
  );
  assert.match(reply.omittedSettings[1].reason, /penalties/);
});
test("B3 previews have no effect, failed request saves and mixed restarts preserve the prior wire settings", async (t) => {
  const f = await server(t),
    base = f.base;
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-b3-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new core.Store(root);
  let context = 4096,
    starts = 0,
    restores = 0;
  const driver = {
    scope: "Verified local process restart",
    actions: ["reload"],
    defs: [
      {
        id: "context_tokens",
        label: "Context",
        scope: "reload",
        min: 512,
        max: 8192,
        type: "integer",
      },
    ],
    authorize: async () => ({ mode: "fixture" }),
    read: async () => ({
      context,
      loaded: true,
      values: { context_tokens: context },
    }),
    execute: async (b, before, changes) => {
      starts++;
      context = changes.context_tokens;
      throw Error("Restart failed");
    },
    restore: async (b, before) => {
      restores++;
      context = before.context;
    },
    verify: async (c, b, before) => {
      assert.equal(context, before.context);
      return { context };
    },
  };
  const inspect = async () => ({
    ...(await core.inspect(base)),
    kind: "lmstudio",
    context,
  });
  const service = new ControlService({
    store,
    inspect,
    drivers: { lmstudio: driver },
  });
  await service.enable(base, model);
  const preview = (patch) => service.preview({ base, model, patch });
  async function actual() {
    const generation = service.generation(base, model);
    const { maxTokens } = core.chatBudget(
      [],
      "",
      context,
      "",
      generation.max_tokens,
    );
    const response = await core.complete(
      { ...(await inspect()), model },
      "",
      messages,
      { maxTokens, generation },
    );
    assert.equal(response.content, answer);
    return f.requests.at(-1).sampling;
  }
  await assert.rejects(preview({ max_tokens: 4096 }), /allowed range/);
  const patch = { temperature: 0.25, max_tokens: 99 };
  const first = await preview(patch);
  assert.equal(first.disruptive, false);
  assert.deepEqual(await actual(), { max_tokens: 1024 });
  await service.apply(first.token);
  assert.deepEqual(await actual(), patch);
  const binding = service.binding(base, model),
    previous = binding.lastTransaction;
  const next = await preview({ temperature: 0.75 });
  const save = store.save.bind(store);
  store.save = () => {
    if (binding.overrides.temperature === 0.75) throw Error("Save failed");
    save();
  };
  await assert.rejects(service.apply(next.token), /Previous state restored/);
  assert.equal(starts, 0);
  assert.equal(restores, 0);
  assert.equal(binding.lastTransaction, previous);
  assert.deepEqual(await actual(), patch);
  const mixed = await preview({ context_tokens: 8192, temperature: 1 });
  assert(mixed.disruptive);
  assert.match(mixed.scope, /restart/);
  assert.deepEqual(mixed.changes, { context_tokens: 8192 });
  assert.deepEqual(mixed.generation, { temperature: 1 });
  await assert.rejects(service.apply(mixed.token), /Previous state restored/);
  assert.equal(starts, 1);
  assert.equal(restores, 1);
  assert.equal(context, 4096);
  assert.deepEqual(await actual(), patch);
  assert.deepEqual(
    new core.Store(root).state.runnerControls[binding.id].overrides,
    patch,
  );
  const clear = await preview({ temperature: null, max_tokens: null });
  await service.apply(clear.token);
  assert.deepEqual(await actual(), { max_tokens: 1024 });
});
