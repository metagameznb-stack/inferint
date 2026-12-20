"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const adapters = require("../src/runner-adapters.cjs");
const { modelContext } = require("../src/inference/model-profile.cjs");
const instances = [
  { id: "a", config: { context_length: 4096 } },
  { id: "b", config: { context_length: 8192 } },
];
function inspect(loaded_instances, ids) {
  return adapters.inspect(async (route) => {
    if (route === "/v1/models") return { data: ids.map((id) => ({ id })) };
    if (route === "/api/v1/models")
      return {
        models: [
          {
            type: "llm",
            key: "shared",
            max_context_length: 40960,
            loaded_instances,
            capabilities: { trained_for_tool_use: true },
          },
          { type: "llm", key: "cold", loaded_instances: [] },
        ],
      };
    throw Error("HTTP 404");
  });
}
test("R03 routes by instance with or without aliases on the compatibility endpoint", async () => {
  for (const ids of [["shared"], ["a", "b", "shared", "cold"]]) {
    const c = await inspect(instances, ids);
    assert.deepEqual(
      c.models.map((m) => m.id),
      ["a", "b", "cold"],
    );
    assert.equal(modelContext(c, "cold"), null);
    assert.equal(modelContext(c, "b"), 8192);
    assert.equal(c.models[1].supports_tools, true);
    assert.equal(adapters.runtime(c, { model: "b" }).modelLimit, 40960);
    assert.deepEqual(
      adapters.runtime(c, {
        model: "b",
        binding: { authority: { modelKey: "shared", instanceId: "b" } },
      }).modelAliases,
      ["b"],
    );
  }
});
test("R03 rejects duplicate and missing instance identifiers", async () => {
  await assert.rejects(
    inspect([instances[0], instances[0]], ["shared"]),
    /ambiguous/,
  );
  await assert.rejects(inspect([{}], ["shared"]), /Invalid LM Studio/);
});
