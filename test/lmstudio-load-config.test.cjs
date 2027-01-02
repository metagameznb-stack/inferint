"use strict";
// P1 — LM Studio load-config completion (docs/plans/2027-01-02-inference-server-control-surface.md).
// Drives the REAL lmstudio control driver through ControlService against a mocked
// LM Studio server (mocking the real injected interface signatures: inspect() and
// request(base, route, body)), proving parallel/num_experts are exposed, carried
// through the native unload/load round-trip, readback-verified, and rolled back
// when a build drops a field.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const core = require("../src/core.cjs");
const { ControlService } = require("../src/control/service.cjs");
const { createDrivers } = require("../src/control/drivers.cjs");
const { project } = require("../src/runner-adapters.cjs");

const MODEL = "qwen3-moe";
const BASE = "http://127.0.0.1:1234";
const fullConfig = () => ({
  context_length: 4096,
  eval_batch_size: 512,
  parallel: 4,
  num_experts: 8,
  flash_attention: true,
  offload_kv_cache_to_gpu: true,
});

function fixture(t, { onLoad = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-lm-p1-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new core.Store(root);
  const state = {
    models: [
      {
        key: MODEL,
        type: "llm",
        max_context_length: 32768,
        loaded_instances: [{ id: MODEL, config: fullConfig() }],
      },
    ],
  };
  const calls = [];
  const observed = () => ({
    base: BASE,
    kind: "lmstudio",
    version: "0.4.x-fixture",
    models: state.models.flatMap((m) =>
      m.loaded_instances.length ? m.loaded_instances.map((i) => ({ id: i.id })) : [{ id: m.key }],
    ),
    context: state.models[0]?.loaded_instances?.[0]?.config?.context_length ?? null,
    native: { lmModels: structuredClone(state) },
  });
  const inspect = async () => observed();
  const request = async (base, route, body) => {
    calls.push({ route, body: structuredClone(body) });
    assert.equal(base, BASE);
    if (route === "/api/v1/models/unload") {
      const m = state.models.find((x) => x.key === body.model || x.loaded_instances.some((i) => i.id === body.instance_id));
      if (m) m.loaded_instances = m.loaded_instances.filter((i) => i.id !== body.instance_id);
      return { instance_id: body.instance_id };
    }
    if (route === "/api/v1/models/load") {
      const { model, echo_load_config, ...config } = body;
      assert.equal(model, MODEL);
      assert.equal(echo_load_config, true);
      let m = state.models.find((x) => x.key === model);
      if (!m.loaded_instances.length) m.loaded_instances = [{ id: model, config: fullConfig() }];
      const inst = m.loaded_instances[0];
      // Server semantics: reload replaces the instance config; onLoad may drop fields
      // to simulate a build that does not preserve a setting.
      inst.config = onLoad ? onLoad(config, inst.config) : structuredClone(config);
      return { type: "llm", instance_id: inst.id, status: "loaded" };
    }
    throw Error("Unexpected route " + route);
  };
  const control = new ControlService({
    store,
    inspect,
    drivers: createDrivers({ store, inspect, request, audit: () => {} }),
    busy: () => false,
    assessPlan: async () => [],
  });
  return { store, control, calls, state, enable: () => control.enable(BASE, MODEL) };
}

test("lmstudio control defs expose concurrent predictions and MoE expert limits with policy bounds", async (t) => {
  const f = fixture(t);
  await f.enable();
  const view = f.control.view(BASE, MODEL);
  const parallel = view.settings.find((s) => s.id === "parallel"),
    experts = view.settings.find((s) => s.id === "num_experts");
  assert.ok(parallel, "parallel control must be exposed");
  assert.ok(experts, "num_experts control must be exposed");
  assert.deepEqual([parallel.min, parallel.max, parallel.type], [1, 16, "integer"]);
  assert.deepEqual([experts.min, experts.max, experts.type], [1, 512, "integer"]);
  for (const def of [parallel, experts]) {
    assert.equal(def.scope, "reload");
    assert.match(def.rangeSource ?? "", /policy|Inferint/);
  }
  // Observed current values come from the loaded instance config.
  const captured = view.observation?.captured;
  assert.ok(captured, "observation must exist after enable");
  assert.equal(captured.values.parallel, 4);
  assert.equal(captured.values.num_experts, 8);
});

test("lmstudio reload carries parallel and num_experts through the native load and verifies readback", async (t) => {
  const f = fixture(t);
  await f.enable();
  const plan = await f.control.preview({ base: BASE, model: MODEL, patch: { parallel: 8, num_experts: 16 } });
  assert.equal(plan.disruptive, true);
  const result = await f.control.apply(plan.token);
  assert.equal(result.ok, true);
  const load = f.calls.find((c) => c.route === "/api/v1/models/load");
  assert.ok(load, "reload must call the native load endpoint");
  assert.equal(load.body.parallel, 8);
  assert.equal(load.body.num_experts, 16);
  // Complete prior configuration is carried forward, not defaults.
  assert.equal(load.body.context_length, 4096);
  assert.equal(load.body.eval_batch_size, 512);
  assert.equal(load.body.flash_attention, true);
  assert.equal(load.body.offload_kv_cache_to_gpu, true);
  const view = f.control.view(BASE, MODEL);
  assert.equal(view.observation.captured.values.parallel, 8);
  assert.equal(view.observation.captured.values.num_experts, 16);
});

test("lmstudio apply fails and restores when a build drops an explicitly changed field", async (t) => {
  // Server keeps the prior num_experts instead of the requested one.
  const f = fixture(t, {
    onLoad: (config, previous) => ({ ...config, num_experts: previous.num_experts }),
  });
  await f.enable();
  const plan = await f.control.preview({ base: BASE, model: MODEL, patch: { num_experts: 16 } });
  await assert.rejects(() => f.control.apply(plan.token), /not applied or preserved|Previous state restored|Apply failed/);
  // Restoration reloaded the prior configuration; the dropped field is not silently committed.
  const view = f.control.view(BASE, MODEL);
  assert.notEqual(view.observation?.captured?.values?.num_experts, 16);
});

test("lmstudio rejects out-of-range parallel and expert counts before any mutation", async (t) => {
  const f = fixture(t);
  await f.enable();
  const before = f.calls.length;
  for (const patch of [{ parallel: 0 }, { parallel: 17 }, { num_experts: 0 }, { num_experts: 513 }, { parallel: 2.5 }])
    await assert.rejects(() => f.control.preview({ base: BASE, model: MODEL, patch }), /allowed range|integer/i);
  assert.equal(f.calls.length, before, "rejected patches must not touch the server");
});

test("lmstudio observation reports the configured expert limit and parallel count per instance", () => {
  const p = project("lmstudio", {
    lmModels: {
      models: [
        {
          key: MODEL,
          type: "llm",
          max_context_length: 32768,
          loaded_instances: [
            { id: "a", config: { context_length: 4096, parallel: 1, num_experts: 64 } },
            { id: "b", config: { context_length: 8192, parallel: 2 } },
          ],
        },
      ],
    },
  });
  const row = (id, instance) => p.rows.find((r) => r.id === id && r.instance === instance);
  assert.equal(row("compute.experts", "a").value, 64);
  assert.equal(row("compute.experts", "a").provenance, "configuration");
  assert.equal(row("compute.experts", "b").value, null, "absent expert limit stays unknown, not zero");
  assert.equal(row("runner.parallel", "b").value, 2);
});

test("lmstudio deployment refresh maps num_experts and parallel into the packaged SDK load config", async () => {
  const { refresh } = require("../src/deployment/adapters/lmstudio.cjs");
  const profile = {
    base: BASE,
    nativeDeployment: { loads: [{ modelKey: MODEL, identifier: MODEL, config: {} }] },
  };
  const store = {
    state: {
      runnerControls: {
        [MODEL]: {
          base: BASE,
          model: MODEL,
          lastKnown: { config: { context_length: 8192, parallel: 6, num_experts: 32 } },
        },
      },
    },
  };
  await refresh(profile, { store });
  assert.deepEqual(profile.nativeDeployment.loads[0].config, {
    contextLength: 8192,
    maxParallelPredictions: 6,
    numExperts: 32,
  });
});
