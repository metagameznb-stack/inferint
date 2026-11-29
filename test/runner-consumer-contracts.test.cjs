"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const adapters = require("../src/runner-adapters.cjs"),
  core = require("../src/core.cjs");
const { ContextService } = require("../src/context/service.cjs"),
  generation = require("../src/control/generation.cjs");
const S = require("../src/runner-settings.cjs"),
  { runnerDashboard } = require("../src/runner-dashboard.cjs");
const driver = {
  defs: [],
  actions: [],
  scope: "Fixture native operations",
  authorize: async () => ({}),
  read: async () => ({}),
  execute: async () => ({}),
  verify: async () => ({}),
  restore: async () => ({}),
};
function register(t) {
  const dispose = adapters.register({
    id: "future-core",
    probes: [],
    detect: () => false,
    control: () => driver,
    profile: {
      matches: (p) => p.command === "future-server",
      settings: [
        {
          id: "runner.workers",
          label: "Workers",
          type: "integer",
          flags: ["--workers"],
          min: 1,
          max: 16,
          default: null,
          resource: "Unknown resource impact",
        },
      ],
    },
    runtime: (_c, { model, binding }) => ({
      sampling: ["temperature", "top_p", "min_p"],
      contextSemantics: "total",
      slots: 2,
      modelLimit: 8192,
      modelAliases: [binding?.authority?.alias].filter(Boolean),
      targetModel: binding?.authority?.served || model,
      slotRequest: { field: "slot_handle", cacheField: "reuse_context" },
      dashboard: { flags: [["compute", "Worker count", ["--workers"]]] },
      tokenizer: {
        routes: ["/encode", "/decode", "/count"],
        encode: async (request, text) =>
          (await request("/encode", { text })).ids,
        decode: async (request, ids) =>
          (await request("/decode", { ids })).text,
        measure: async (request, messages) =>
          (await request("/count", { messages })).ids,
      },
    }),
  });
  t.after(dispose);
  return {
    kind: "future-core",
    base: "http://127.0.0.1:19991",
    model: "fixture",
    context: 2048,
    version: "1.0",
    models: [{ id: "fixture" }],
  };
}
test("one new descriptor supplies tokenizer, context, generation, control, profile and dashboard consumers", async (t) => {
  const c = register(t),
    requests = [];
  const service = new ContextService({
    request: async (_c, route, body) => {
      requests.push({ route, body });
      return route === "/decode" ? { text: "decoded" } : { ids: [41, 42] };
    },
  });
  assert.deepEqual((await service.encode(c, "hello")).tokens, [41, 42]);
  assert.equal((await service.decode(c, [41])).text, "decoded");
  assert.equal(
    (await service.measure(c, [{ role: "user", content: "hello" }])).estimated,
    false,
  );
  assert.deepEqual(
    requests.map((r) => r.route),
    ["/encode", "/decode", "/count"],
  );
  assert.deepEqual(
    generation.requestParams(c, {
      temperature: 0.5,
      min_p: 0.2,
      repeat_penalty: 1.1,
    }),
    { temperature: 0.5, min_p: 0.2 },
  );
  const budget = generation.decorate(
    generation.defs.find((d) => d.id === "max_tokens"),
    { version: "1.0", values: { context_tokens: 4096, parallel: 2 } },
    c.kind,
    { context_tokens: 8192 },
  );
  assert.equal(budget.max, 4095);
  assert.equal(
    require("../src/control/drivers.cjs").createDrivers({
      store: {},
      inspect() {},
      request() {},
    })[c.kind],
    driver,
  );
  const profile = {
    id: "future",
    command: "future-server",
    args: ["--workers", "1"],
    base: c.base,
  };
  assert.equal(S.kindOf(profile, c), c.kind);
  assert.ok(
    S.schema(profile, c).settings.some((d) => d.id === "runner.workers"),
  );
  assert.deepEqual(S.plan(profile, c, { "runner.workers": 2 }).next.args, [
    "--workers",
    "2",
  ]);
  const dashboard = runnerDashboard({
    runner: { kind: c.kind },
    process: { arguments: { value: ["--workers", "2"] } },
    observedRuntime: {},
  });
  assert.equal(
    dashboard.sections
      .flatMap((s) => s.rows)
      .find((r) => r.id === "launch.--workers").value,
    "2",
  );
});
test("generic chat transport uses adapter native-slot field names without widening guarded fields", async (t) => {
  const c = register(t),
    original = global.fetch;
  let sent;
  global.fetch = async (_url, options) => {
    sent = JSON.parse(options.body);
    return new Response(
      JSON.stringify({ choices: [{ message: { content: "ok" } }] }),
      { headers: { "Content-Type": "application/json" } },
    );
  };
  t.after(() => (global.fetch = original));
  assert.equal(
    (
      await core.complete(c, "", [{ role: "user", content: "hello" }], {
        slotId: 7,
        generation: { min_p: 0.2 },
      })
    ).content,
    "ok",
  );
  assert.equal(sent.slot_handle, 7);
  assert.equal(sent.reuse_context, true);
  assert.equal(sent.id_slot, undefined);
  assert.equal(sent.min_p, 0.2);
  await assert.rejects(
    core.complete({ ...c, kind: "openai-compatible" }, "", [], { slotId: 7 }),
    /Invalid native session slot/,
  );
});
test("control aliases and target model selection come from the adapter", (t) => {
  const c = register(t),
    binding = {
      kind: c.kind,
      base: c.base,
      model: "fixture",
      authority: { alias: "alias", served: "native-instance" },
    };
  const store = {
    root: require("node:fs").mkdtempSync(
      require("node:path").join(require("node:os").tmpdir(), "inferint-alias-"),
    ),
    state: { runnerControls: { entry: binding } },
    save() {},
    audit() {},
  };
  t.after(() =>
    require("node:fs").rmSync(store.root, { recursive: true, force: true }),
  );
  const service = new (require("../src/control/service.cjs").ControlService)({
    store,
    drivers: { [c.kind]: driver },
  });
  assert.equal(service.binding(c.base, "alias"), binding);
  assert.equal(service.targetModel(c.base, "alias"), "native-instance");
});
test("invalid and asynchronous runtime/control contracts fail without claiming support", () => {
  assert.throws(
    () =>
      adapters.createRegistry([
        { id: "bad", detect: () => false, probes: [], runtime: "script" },
      ]),
    /Invalid adapter runtime/,
  );
  const registry = adapters.createRegistry([
    { id: "bad", detect: () => false, probes: [], runtime: async () => ({}) },
  ]);
  assert.throws(() => registry.runtime({ kind: "bad" }), /synchronous/);
  const slots = adapters.createRegistry([
    {
      id: "bad",
      detect: () => false,
      probes: [],
      runtime: () => ({
        slotRequest: { field: "messages", cacheField: "cache" },
      }),
    },
  ]);
  assert.throws(() => slots.runtime({ kind: "bad" }), /native slot/);
  const controls = adapters.createRegistry([
    {
      id: "bad",
      detect: () => false,
      probes: [],
      control: () => ({ defs: [] }),
    },
  ]);
  assert.throws(() => controls.controls({}), /Invalid native control/);
  assert.equal(adapters.runtime({ kind: "unknown" }).tokenizer, null);
  assert.equal(
    adapters.runtime({ kind: "llama.cpp", version: "future" })
      .nativeSlotProtocol,
    null,
  );
});
