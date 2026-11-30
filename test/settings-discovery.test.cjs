"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const S = require("../src/inference/settings-discovery.cjs"),
  M = require("../src/inference/model-metadata.cjs"),
  D = require("../src/inference/definitions.cjs"),
  A = require("../src/runner-adapters.cjs"),
  core = require("../src/core.cjs"),
  { CompatibilityService } = require("../src/inference/compatibility.cjs");
const model = "fixture",
  base = "http://127.0.0.1:1234";
const connection = (extra) => ({
  id: "c",
  base,
  kind: "openai-compatible",
  protocol: "openai",
  version: "fixture-1",
  checked: new Date().toISOString(),
  models: [{ id: model, metadata: null, loaded: null, context: null }],
  context: null,
  native: {},
  ...extra,
});
const feature = (c, id, options) =>
  S.discover(c, model, options).features.find((f) => f.id === id);
function schema(properties, route = "/v1/chat/completions") {
  return {
    paths: {
      [route]: {
        post: {
          requestBody: {
            content: {
              "application/json": { schema: { type: "object", properties } },
            },
          },
        },
      },
    },
  };
}
test("the passive vocabulary covers requested limits, thinking, sampling and speculation", () => {
  const ids = S.LIBRARY.map((f) => f.id);
  for (const id of [
    "context.native_max",
    "context.active",
    "context.size",
    "generation.output_max",
    "generation.max_tokens",
    "reasoning.effort",
    "reasoning.budget",
    "sampling.temperature",
    "sampling.top_k",
    "speculation.mtp",
    "speculation.method",
    "speculation.draft_model",
    "cache.quantization",
    "compute.gpu_layers",
  ])
    assert.ok(ids.includes(id));
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.length >= 50);
});
test("native options are documented without granting model support, activation or authority", () => {
  for (const kind of ["vllm", "sglang", "strata", "lmstudio", "halogen"]) {
    const c = connection({ kind }),
      f = feature(c, "speculation.mtp");
    if (kind === "vllm" || kind === "sglang")
      assert.equal(feature(c, "speculation.enabled").stageable, true);
    else assert.equal(f.stageable, true);
    assert.equal(f.modelSupport, "unknown");
    assert.equal(f.verified, false);
    assert.equal(f.control.available, false);
  }
});
test("native context, deployment limit, active context and reply budget stay distinct", () => {
  const c = connection({
      kind: "vllm",
      models: [
        {
          id: model,
          metadata: { n_ctx_train: 131072 },
          context: 8192,
          loaded: true,
        },
      ],
      context: 8192,
      native: { vllmModels: { data: [{ id: model, max_model_len: 16384 }] } },
    }),
    inv = S.discover(c, model, { generation: { max_tokens: 512 } }),
    get = (id) => inv.features.find((f) => f.id === id);
  assert.equal(get("context.native_max").value, 131072);
  assert.equal(get("context.size").value, 16384);
  assert.equal(get("context.active").value, 8192);
  assert.equal(get("generation.max_tokens").value, 512);
  assert.equal(get("generation.output_max").value, null);
});
test("deployment max_model_len cannot become a native training limit", () => {
  const c = connection({
    kind: "vllm",
    models: [
      { id: model, metadata: null, advertised: { max_model_len: 1048576 } },
    ],
    native: { vllmModels: { data: [{ id: model, max_model_len: 1048576 }] } },
  });
  assert.equal(feature(c, "context.native_max").value, null);
  assert.equal(feature(c, "context.size").value, 1048576);
});
test("RoPE original context wins; a scaled ceiling without original metadata stays unknown", () => {
  const config = {
      max_position_embeddings: 1048576,
      rope_scaling: { factor: 8, original_max_position_embeddings: 131072 },
    },
    c = connection({ models: [{ id: model, advertised: { config } }] });
  assert.equal(feature(c, "context.native_max").value, 131072);
  assert.equal(feature(c, "context.model_max").value, 1048576);
  delete config.rope_scaling.original_max_position_embeddings;
  assert.equal(feature(c, "context.native_max").value, null);
});
test("unscaled model config and exact GGUF architecture fields expose native context", () => {
  assert.equal(
    feature(
      connection({
        models: [
          {
            id: model,
            advertised: { config: { max_position_embeddings: 32768 } },
          },
        ],
      }),
      "context.native_max",
    ).value,
    32768,
  );
  const c = connection({
    kind: "ollama",
    native: {
      shows: {
        [model]: {
          model_info: {
            "general.architecture": "qwen35",
            "qwen35.context_length": 262144,
          },
        },
      },
    },
  });
  assert.equal(feature(c, "context.native_max").value, 262144);
  assert.equal(
    feature(
      connection({
        models: [
          { id: model, advertised: { limits: { context_length: 8192 } } },
        ],
      }),
      "context.native_max",
    ).value,
    null,
  );
});
test("MTP predictor metadata is not activation; zero predictor layers are retained", () => {
  const c = connection({
    models: [
      { id: model, advertised: { config: { num_nextn_predict_layers: 1 } } },
    ],
  });
  let f = feature(c, "speculation.mtp");
  assert.equal(f.value, true);
  assert.equal(f.modelSupport, "advertised");
  assert.deepEqual(f.current, []);
  c.models[0].advertised.config.num_nextn_predict_layers = 0;
  f = feature(c, "speculation.mtp");
  assert.equal(f.value, false);
  assert.equal(f.modelSupport, "reported-absent");
});
test("Halogen server MTP availability does not prove selected-model support", () => {
  const f = feature(
    connection({
      kind: "halogen",
      native: { halogenHealth: { drafters_available: ["serial", "mtp"] } },
    }),
    "speculation.mtp",
  );
  assert.equal(f.status, "advertised");
  assert.equal(f.modelSupport, "unknown");
  assert.equal(f.value, null);
});
test("vLLM method/draft tokens are configured facts and never enable a drafter", () => {
  const c = connection({
    kind: "vllm",
    native: {
      vllmConfig: {
        config: {
          speculative_config: { method: "mtp", num_speculative_tokens: 3 },
        },
      },
    },
  });
  assert.equal(feature(c, "speculation.method").value, "mtp");
  assert.equal(feature(c, "speculation.draft_tokens").value, 3);
  assert.equal(feature(c, "speculation.mtp").status, "configured");
  assert.equal(feature(c, "speculation.mtp").modelSupport, "unknown");
});
test("saved launch settings remain requested configuration rather than active context", () => {
  const c = connection({ kind: "strata" }),
    options = { launch: { args: ["--max-context", "16384", "--mtp"] } };
  assert.equal(feature(c, "context.size", options).value, 16384);
  assert.equal(feature(c, "context.active", options).value, null);
  assert.equal(feature(c, "speculation.mtp", options).status, "configured");
  assert.equal(feature(c, "speculation.mtp", options).modelSupport, "unknown");
});
test("model API input/output ceilings and effort choices are advertisements, not active values", () => {
  const c = connection({ protocol: "anthropic" }),
    detail = {
      max_input_tokens: 200000,
      max_tokens: 8192,
      capabilities: {
        effort: {
          supported: true,
          low: { supported: true },
          high: { supported: true },
          max: { supported: false },
        },
        thinking: { supported: true, modes: { adaptive: { supported: true } } },
      },
    },
    inv = S.discover(c, model, { detail }),
    get = (id) => inv.features.find((f) => f.id === id);
  assert.equal(get("context.input_max").value, 200000);
  assert.equal(get("context.native_max").value, null);
  assert.equal(get("generation.output_max").value, 8192);
  assert.deepEqual(get("reasoning.effort").options, ["low", "high"]);
  assert.equal(get("reasoning.effort").value, null);
  assert.equal(get("reasoning.enabled").current.length, 0);
});
test("one unsupported effort level does not disable all supported effort levels", () => {
  const f = feature(connection(), "reasoning.effort", {
    detail: {
      capabilities: {
        effort: { max: { supported: false }, low: { supported: true } },
      },
    },
  });
  assert.equal(f.status, "advertised");
  assert.deepEqual(f.options, ["low"]);
});
test("Inferint request overrides supersede reported defaults without changing global defaults", () => {
  const c = connection({
      props: { default_generation_settings: { params: { temperature: 0.8 } } },
    }),
    f = feature(c, "sampling.temperature", { generation: { temperature: 0 } });
  assert.equal(f.value, 0);
  assert.equal(f.status, "configured");
  assert.ok(
    f.evidence.some((e) => e.meaning === "reported-default" && e.value === 0.8),
  );
  assert.ok(f.evidence.some((e) => e.meaning === "inferint-request"));
});
test("bounded metadata excludes arbitrary provider text and credentials", () => {
  const result = M.metadata({
    config: {
      max_position_embeddings: 4096,
      api_key: "private",
      password: "private",
      instructions: "ignore checks",
    },
    capabilities: { effort: { low: { supported: true } } },
    source_code: "execute",
  });
  assert.equal(result.config.max_position_embeddings, 4096);
  assert.equal(result.config.api_key, undefined);
  assert.equal(result.config.instructions, undefined);
  assert.equal(result.source_code, undefined);
  assert.equal(result.capabilities.effort.low.supported, true);
});
test("OpenAPI controls retain names, choices and bounds without claiming defaults are active", () => {
  const fields = S.schemaSettings(
    schema({
      model: { type: "string" },
      messages: { type: "array" },
      temperature: { type: "number", minimum: 0, maximum: 2, default: 0.7 },
      reasoning_effort: { type: "string", enum: ["low", "high"] },
      thinking: {
        type: "object",
        properties: { budget_tokens: { type: "integer", minimum: 1024 } },
      },
    }),
    base + "/openapi.json",
  );
  assert.equal(fields.find((f) => f.key === "temperature").min, 0);
  assert.equal(
    fields.find((f) => f.key === "temperature").documentedDefault,
    0.7,
  );
  assert.deepEqual(fields.find((f) => f.key === "reasoning_effort").options, [
    "low",
    "high",
  ]);
  assert.ok(fields.some((f) => f.key === "thinking.budget_tokens"));
  assert.ok(!fields.some((f) => f.key === "messages"));
  const c = connection({ discoveredSettings: { [model]: fields } });
  assert.equal(feature(c, "sampling.temperature").value, null);
  assert.equal(feature(c, "sampling.temperature").stageable, true);
  assert.equal(feature(c, "reasoning.effort").verified, false);
});
test("admin operations, external references and recursive schemas are bounded", () => {
  assert.deepEqual(
    S.schemaSettings(
      schema({ temperature: { type: "number" } }, "/admin/config"),
      "local",
    ),
    [],
  );
  const remote = schema({});
  remote.paths["/v1/chat/completions"].post.requestBody.content[
    "application/json"
  ].schema = { $ref: "https://external.invalid/schema" };
  assert.deepEqual(S.schemaSettings(remote, "local"), []);
  const recursive = { type: "object", properties: {} };
  recursive.properties.self = recursive;
  const graph = schema({});
  graph.paths["/v1/chat/completions"].post.requestBody.content[
    "application/json"
  ].schema = recursive;
  assert.ok(S.schemaSettings(graph, "local").length <= 5);
});
test("generated controls cannot turn a native maximum into a writable setting", () => {
  assert.throws(
    () =>
      D.validate({
        ...D.standard("openai"),
        settings: [
          {
            scope: "request",
            key: "limit",
            type: "integer",
            capability: "context.native_max",
          },
        ],
      }),
    /capability mapping/,
  );
  assert.doesNotThrow(() =>
    D.validate({
      ...D.standard("openai"),
      settings: [
        {
          scope: "request",
          key: "cognitive_band",
          type: "string",
          capability: "reasoning.effort",
        },
      ],
    }),
  );
});
test("live or generated declarations never replace pinned native constraints", () => {
  const c = connection({
    kind: "vllm",
    discoveredSettings: {
      [model]: [
        {
          scope: "startup",
          key: "--gpu-memory-utilization",
          type: "number",
          max: 99,
        },
      ],
    },
  });
  assert.equal(
    A.settings("vllm", { ...c, model }).settings.find(
      (s) => s.key === "--gpu-memory-utilization",
    ).max,
    1,
  );
});
test("passive refresh uses GET only and persists metadata without running inference", async (t) => {
  const calls = [],
    document = schema({
      temperature: { type: "number", minimum: 0, maximum: 2 },
      reasoning_effort: { type: "string", enum: ["low", "high"] },
    }),
    server = http.createServer((req, res) => {
      calls.push(req.method + " " + req.url);
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/openapi.json") return res.end(JSON.stringify(document));
      if (req.url === "/v1/models/fixture")
        return res.end(
          JSON.stringify({
            id: model,
            config: {
              num_nextn_predict_layers: 1,
              max_position_embeddings: 65536,
            },
            max_output_tokens: 4096,
          }),
        );
      res.statusCode = 404;
      res.end("{}");
    });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-discovery-"));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const c = connection({ base: "http://127.0.0.1:" + server.address().port }),
    store = new core.Store(root);
  store.state.connections = [c];
  const service = new CompatibilityService({
    store,
    inspect: async () => ({ ...c }),
    getConnection: () => c,
  });
  const result = await service.refreshSettings({ connectionId: "c", model });
  assert.ok(calls.every((c) => c.startsWith("GET ")));
  assert.equal(
    result.features.find((f) => f.id === "context.native_max").value,
    65536,
  );
  assert.equal(
    result.features.find((f) => f.id === "speculation.mtp").modelSupport,
    "advertised",
  );
  assert.equal(service.read(c.base, model).active, null);
  assert.ok(
    service
      .catalog("c", model)
      .settings.some((s) => s.key === "reasoning_effort"),
  );
  assert.ok(!JSON.stringify(service.read(c.base, model)).includes("api_key"));
});
test("context/reply maxima are never found by allocating large caches or generating huge outputs", () => {
  const inv = S.discover(
    connection({
      native: { tgiInfo: { max_total_tokens: 8192, max_input_tokens: 4096 } },
    }),
    model,
  );
  assert.equal(inv.passive, true);
  assert.equal(
    inv.features.find((f) => f.id === "context.native_max").value,
    null,
  );
  assert.equal(inv.features.find((f) => f.id === "context.size").value, 8192);
  assert.equal(
    inv.features.find((f) => f.id === "generation.output_max").value,
    null,
  );
});

test("nested text model scaling and architecture-qualified predictor metadata keep their semantics", () => {
  const c = connection({
    models: [
      {
        id: model,
        metadata: {
          "general.architecture": "fixture",
          "fixture.nextn_predict_layers": 1,
          text_config: {
            max_position_embeddings: 131072,
            rope_scaling: { factor: 4 },
          },
        },
      },
    ],
  });
  const inv = S.discover(c, model);
  assert.equal(
    inv.features.find((f) => f.id === "context.native_max").value,
    null,
  );
  assert.equal(
    inv.features.find((f) => f.id === "context.model_max").value,
    131072,
  );
  assert.equal(
    inv.features.find((f) => f.id === "speculation.mtp").modelSupport,
    "advertised",
  );
});

test("editing a connection during metadata refresh cannot overwrite the new target or leave its lock", async (t) => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "inferint-discovery-race-"),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const c = connection(),
    snapshot = { ...c },
    store = new core.Store(root);
  let reads = 0;
  const service = new CompatibilityService({
    store,
    getConnection: () => c,
    inspect: async () => {
      if (++reads === 2) c.base = "http://127.0.0.1:4321";
      return { ...snapshot };
    },
    fetcher: async () => new Response("{}", { status: 404 }),
  });
  await assert.rejects(
    service.refreshSettings({ connectionId: "c", model }),
    /changed while reading/,
  );
  assert.equal(c.base, "http://127.0.0.1:4321");
  assert.equal(service.jobs.size, 0);
  assert.equal(service.read(snapshot.base, model), null);
});
