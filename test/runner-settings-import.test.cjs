"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  cp = require("node:child_process");
const I = require("../src/runner-settings-import.cjs"),
  adapters = require("../src/runner-adapters.cjs");
const revision = "a".repeat(40),
  source = "https://github.com/fixture/core/blob/" + revision + "/schema.json";
const options = (bytes, extra = {}) => ({
  runner: "future-core",
  revision,
  source,
  sha256: I.hash(bytes),
  format: "json-schema",
  ...extra,
});
test("JSON Schema import is deterministic, retains documented defaults and bounds without apply authority", () => {
  const bytes = Buffer.from(
    JSON.stringify({
      type: "object",
      properties: {
        temperature: { type: "number", minimum: 0, maximum: 2, default: 1 },
        seed: { type: ["integer", "null"] },
        mode: { type: "string", enum: ["fast", "accurate"] },
      },
    }),
  );
  const a = I.importSettings(bytes, options(bytes)),
    b = I.importSettings(bytes, options(bytes));
  assert.deepEqual(a, b);
  const catalogOnly = adapters.createRegistry([
    { id: "future-core", detect: () => false, probes: [], catalog: a },
  ]);
  assert.equal(catalogOnly.settings("future-core").settings.length, 3);
  assert.equal(catalogOnly.settings("future-core").applyAvailable, false);
  assert.equal(
    a.settings.find((s) => s.key === "temperature").documentedDefault,
    1,
  );
  const registry = adapters.createRegistry([
    {
      id: "future-core",
      detect: () => false,
      probes: [],
      catalog: a,
      staging: { scopes: ["request"], settings: [], revision: 1 },
    },
  ]);
  assert.equal(registry.settings("future-core").applyAvailable, false);
  const draft = registry.stageSettings("future-core", {
    request: { temperature: 0.5, seed: null, native_extra: { nested: true } },
  });
  assert.equal(
    draft.settings.find((s) => s.key === "native_extra").support,
    "unverified",
  );
  assert.equal(draft.native.request.temperature, 0.5);
  assert.equal(draft.feasibility, "unknown");
  assert.throws(
    () =>
      registry.stageSettings("future-core", { request: { temperature: 3 } }),
    /documented values/,
  );
});
test("OpenAPI local references resolve without network access; complex types remain explicitly unresolved", () => {
  const bytes = Buffer.from(
    JSON.stringify({
      openapi: "3.1.0",
      description: "x".repeat(300000),
      components: {
        schemas: {
          Request: {
            type: "object",
            properties: {
              count: { $ref: "#/components/schemas/Count" },
              union: { anyOf: [{ type: "integer" }, { type: "string" }] },
              recursive: { $ref: "#/components/schemas/Loop" },
            },
          },
          Count: { type: "integer", minimum: 1 },
          Loop: { $ref: "#/components/schemas/Loop" },
        },
      },
    }),
  );
  const value = I.importSettings(
    bytes,
    options(bytes, {
      format: "openapi",
      pointer: "#/components/schemas/Request",
    }),
  );
  assert.equal(value.settings.find((s) => s.key === "count").min, 1);
  assert.equal(value.settings.find((s) => s.key === "union").type, "json");
  assert.deepEqual(value.unresolved, ["recursive", "union"]);
});
test("CLI tables preserve documented flag aliases and environment keys without guessing types or defaults", () => {
  const bytes = Buffer.from(
    "| Argument | Meaning |\n| `-c, --ctx-size N` | context (default: 4096)<br/>(env: LLAMA_ARG_CTX_SIZE) |\n| `--flash-attn [on|off]` | backend option |\nExample outside table: --not-a-definition\n",
  );
  const value = I.importSettings(
    bytes,
    options(bytes, { format: "cli-table", scope: "startup" }),
  );
  assert.deepEqual(
    value.settings.map((s) => s.key),
    ["LLAMA_ARG_CTX_SIZE", "--ctx-size", "--flash-attn"],
  );
  assert.equal(value.settings.find((s) => s.key === "--ctx-size").type, "json");
  assert.equal(
    value.settings.some((s) => Object.hasOwn(s, "documentedDefault")),
    false,
  );
  const env = Buffer.from("| Name | Purpose |\n| `CORE_THREADS` | threads |\n");
  assert.equal(
    I.importSettings(
      env,
      options(env, { format: "cli-table", scope: "environment" }),
    ).settings[0].type,
    "string",
  );
});
test("imports reject wrong source hashes, moving revisions, unsafe keys, external references and executable values", () => {
  const bytes = Buffer.from('{"properties":{"n":{"type":"integer"}}}');
  for (const extra of [
    { sha256: "0".repeat(64) },
    { revision: "main" },
    { source: "https://example.com/latest.json" },
    { source: "http://example.com/" + revision },
    { pointer: "#/missing" },
    { format: "javascript" },
  ])
    assert.throws(() => I.importSettings(bytes, options(bytes, extra)));
  const remote = Buffer.from(
    '{"properties":{"x":{"$ref":"https://example.com/schema"}}}',
  );
  assert.throws(() => I.importSettings(remote, options(remote)), /External/);
  const unsafe = Buffer.from('{"properties":{"__proto__":{"type":"string"}}}');
  assert.throws(() => I.importSettings(unsafe, options(unsafe)), /Unsafe/);
  const value = I.importSettings(bytes, options(bytes));
  assert.throws(() => I.validate({ ...value, applyAvailable: true }));
  assert.throws(() =>
    I.validate({
      ...value,
      settings: [{ ...value.settings[0], execute() {} }],
    }),
  );
});
test("explicit adapter definitions override imports without changing runtime support", () => {
  const bytes = Buffer.from(
      '{"properties":{"workers":{"type":"integer","minimum":1,"maximum":128}}}',
    ),
    catalog = I.importSettings(bytes, options(bytes, { scope: "startup" }));
  const registry = adapters.createRegistry([
    {
      id: "future-core",
      detect: () => false,
      probes: [],
      catalog,
      staging: {
        scopes: ["startup"],
        revision: 1,
        settings: [
          {
            scope: "startup",
            key: "workers",
            type: "integer",
            min: 1,
            max: 4,
            source: "native override",
          },
        ],
      },
    },
  ]);
  assert.equal(registry.settings("future-core").settings.length, 1);
  assert.throws(
    () => registry.stageSettings("future-core", { startup: { workers: 8 } }),
    /documented values/,
  );
  assert.deepEqual(registry.runtime({ kind: "future-core" }).sampling, [
    "temperature",
    "top_p",
  ]);
  assert.equal(
    registry.runtime({ kind: "future-core" }).nativeSlotProtocol,
    null,
  );
});
test("checked-in upstream catalogs are pinned and merge into existing adapter staging", () => {
  for (const [kind, minimum] of [
    ["llama.cpp", 400],
    ["halogen", 10],
    ["strata", 40],
    ["ollama", 8],
  ]) {
    const catalog = I.validate(
      require("../schemas/generated/" + kind + ".json"),
    );
    assert.ok(catalog.settings.length >= minimum);
    assert.equal(catalog.runner, kind);
    assert.equal(adapters.settings(kind).upstream.sha256, catalog.sha256);
    assert.equal(adapters.settings(kind).applyAvailable, false);
  }
  assert.throws(
    () =>
      adapters.register({
        id: "wrong-catalog",
        detect: () => false,
        probes: [],
        catalog: require("../schemas/generated/halogen.json"),
      }),
    /mismatch/,
  );
});
test("YAML request schemas import as data and reject executable tags, duplicate keys and cyclic aliases", () => {
  const bytes = Buffer.from(
    "openapi: 3.1.0\ncomponents:\n  schemas:\n    Options:\n      type: object\n      properties:\n        count:\n          type: integer\n        stop:\n          oneOf:\n            - type: string\n            - type: array\n",
  );
  const value = I.importSettings(
    bytes,
    options(bytes, {
      format: "openapi-yaml",
      pointer: "#/components/schemas/Options",
    }),
  );
  assert.equal(value.settings.find((s) => s.key === "count").type, "integer");
  assert.equal(value.settings.find((s) => s.key === "stop").type, "json");
  assert.deepEqual(value.unresolved, ["stop"]);
  for (const input of [
    'properties: !!js/function "function(){return 1}"',
    "properties: {}\nproperties: {}",
    "properties: &loop\n  again: *loop",
  ]) {
    const bad = Buffer.from(input);
    assert.throws(() =>
      I.importSettings(bad, options(bad, { format: "openapi-yaml" })),
    );
  }
});
test("settings tables use explicit headings and declared types without treating examples as defaults", () => {
  const bytes = Buffer.from(
    "## Outside\n| Key | Type | Default |\n| --- | --- | --- |\n| `wrong` | integer | 999 |\n## Settings\n| Parameter | Description | Value Type | Example Usage |\n| --- | --- | --- | --- |\n| temperature | randomness | float | PARAMETER temperature 0.8 |\n| `host`, `port` | native options | unknown | none |\n## Later\n| Key | Type |\n| --- | --- |\n| `later` | boolean |\n",
  );
  const value = I.importSettings(
    bytes,
    options(bytes, {
      format: "settings-table",
      scope: "model",
      pointer: "Settings",
    }),
  );
  assert.deepEqual(
    value.settings.map((s) => s.key),
    ["host", "port", "temperature"],
  );
  assert.equal(
    value.settings.find((s) => s.key === "temperature").type,
    "number",
  );
  assert.equal(
    value.settings.some((s) => Object.hasOwn(s, "documentedDefault")),
    false,
  );
  assert.throws(
    () =>
      I.importSettings(
        bytes,
        options(bytes, { format: "settings-table", pointer: "Missing" }),
      ),
    /No settings/,
  );
});
test("multiple imported catalogs compose by scope, detect conflicts and preserve explicit overrides", () => {
  const bytes = Buffer.from(
    '{"properties":{"workers":{"type":"integer","maximum":8}}}',
  );
  const request = I.importSettings(bytes, options(bytes)),
    model = I.importSettings(bytes, options(bytes, { scope: "model" }));
  const make = (extra) =>
    adapters.createRegistry([
      {
        id: "future-core",
        probes: [],
        detect: () => false,
        catalogs: [request, model],
        ...extra,
      },
    ]);
  assert.equal(make().settings("future-core").settings.length, 2);
  assert.equal(make().settings("future-core").upstreams.length, 2);
  const conflicting = {
    ...request,
    settings: request.settings.map((s) => ({ ...s, max: 16 })),
  };
  assert.throws(
    () => make({ catalogs: [request, conflicting] }).settings("future-core"),
    /Conflicting upstream setting/,
  );
  const manual = make({
    catalogs: [request, conflicting],
    staging: {
      revision: 1,
      scopes: ["request"],
      settings: [
        { scope: "request", key: "workers", type: "integer", min: 1, max: 4 },
      ],
    },
  }).settings("future-core");
  assert.equal(manual.settings.length, 1);
  assert.equal(manual.settings[0].max, 4);
  assert.throws(() => make({ catalogs: [] }), /one to 32/);
  assert.throws(
    () => make({ catalogs: [{ ...request, runner: "different" }] }),
    /mismatch/,
  );
});
test("Strata and Ollama imported definitions stage through native adapters without changing apply authority", () => {
  const strata = adapters.stageSettings("strata", {
    startup: {
      "--kv": "k8v4",
      reasoning_budget_tokens: 2048,
      api_key: "fixture-private-value",
    },
    environment: { STRATA_UNMAPPED_FUTURE: "1" },
  });
  for (const key of ["--kv", "reasoning_budget_tokens", "api_key"])
    assert.equal(
      strata.settings.find((s) => s.key === key).support,
      "documented",
    );
  assert.equal(
    strata.settings.find((s) => s.key === "STRATA_UNMAPPED_FUTURE").support,
    "unverified",
  );
  assert.equal(strata.applyAvailable, false);
  const ollama = adapters.stageSettings("ollama", {
    request: { temperature: 0.3, num_ctx: 8192, stop: ["END"] },
    model: { seed: 42, repeat_penalty: 1.1 },
  });
  assert.ok(ollama.settings.every((s) => s.support === "documented"));
  assert.equal(ollama.applyAvailable, false);
  assert.equal(adapters.settings("strata").settings.filter(d=>d.key!=="$argv").length, 83);
  assert.equal(adapters.settings("ollama").settings.filter(d=>["request","model"].includes(d.scope)).length, 19);
  assert.throws(
    () =>
      adapters.stageSettings("ollama", { request: { temperature: "wrong" } }),
    /Invalid number/,
  );
  assert.throws(
    () => adapters.stageSettings("ollama", { model: { seed: 0.5 } }),
    /Invalid integer/,
  );
  assert.equal(adapters.runtime({ kind: "strata" }).nativeSlotProtocol, null);
  assert.equal(adapters.runtime({ kind: "ollama" }).nativeSlotProtocol, null);
});
test("developer importer writes a new file reproducibly and refuses to overwrite an existing catalog", (t) => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "inferint-upstream-import-"),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const input = path.join(root, "source.json"),
    output = path.join(root, "catalog.json"),
    bytes = Buffer.from('{"properties":{"limit":{"type":"integer"}}}');
  fs.writeFileSync(input, bytes);
  const args = [
    path.resolve(__dirname, "../scripts/import-runner-settings.cjs"),
    "--input",
    input,
    "--output",
    output,
    "--runner",
    "future-core",
    "--source",
    source,
    "--revision",
    revision,
    "--sha256",
    I.hash(bytes),
    "--format",
    "json-schema",
  ];
  const first = cp.spawnSync(process.execPath, args, { windowsHide: true });
  assert.equal(first.status, 0, first.stderr.toString());
  assert.deepEqual(
    JSON.parse(fs.readFileSync(output)),
    I.importSettings(bytes, options(bytes)),
  );
  const before = fs.readFileSync(output);
  assert.notEqual(
    cp.spawnSync(process.execPath, args, { windowsHide: true }).status,
    0,
  );
  assert.deepEqual(fs.readFileSync(output), before);
});
