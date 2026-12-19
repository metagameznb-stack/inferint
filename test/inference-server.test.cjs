"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const core = require("../src/core.cjs");
const transport = require("../src/inference/transport.cjs");
const {
  startInferenceServer,
  models,
  answer,
} = require("./fixtures/inference-server.cjs");
async function setup(t, key) {
  const fixture = await startInferenceServer({ key });
  t.after(fixture.close);
  return fixture;
}
test("discovery and chat require a valid key and retain only safe request metadata", async (t) => {
  const key = "fake-test-credential",
    f = await setup(t, key);
  await assert.rejects(core.inspect(f.base), /401/);
  await assert.rejects(core.inspect(f.base, "wrong-key"), /401/);
  const server = await core.inspect(f.base, key);
  assert.deepEqual(server.models.map((m) => m.id).sort(), [...models].sort());
  const c = { ...server, model: models[1] };
  await assert.rejects(core.complete(c, "wrong-key", []), /401/);
  const deltas = [];
  const result = await core.complete(
    c,
    key,
    [{ role: "user", content: "private prompt" }],
    { maxTokens: 37, onDelta: (d) => d.text && deltas.push(d.text) },
  );
  assert.equal(result.content, answer);
  assert.deepEqual(deltas, ["Inferint ", "fixture OK"]);
  const last = f.requests.at(-1);
  assert.deepEqual(
    { ...last, closedEarly: undefined },
    {
      route: "/v1/chat/completions",
      method: "POST",
      authorized: true,
      model: models[1],
      messageCount: 1,
      stream: true,
      maxTokens: 37,
      closedEarly: undefined,
    },
  );
  const response = await fetch(
    f.base + "/v1/chat/completions?token=query-secret",
    {
      method: "POST",
      headers: { Authorization: "Bearer " + key, "X-Api-Key": "header-secret" },
      body: JSON.stringify({ model: "unknown-secret", messages: [] }),
    },
  );
  assert.equal(response.status, 400);
  await response.text();
  assert.doesNotMatch(
    JSON.stringify(f.requests),
    /fake-test-credential|wrong-key|private prompt|secret/,
  );
});
for (const [name, send] of [
  ["ordinary", (c, options) => core.complete(c, "", [], options)],
  [
    "fitted",
    (c, options) =>
      transport.complete(c, "", { model: c.model, messages: [] }, options),
  ],
]) {
  test(
    name + " delayed request times out and the next turn succeeds",
    { timeout: 5000 },
    async (t) => {
      const f = await setup(t),
        c = { base: f.base, model: models[0] };
      f.next({ delayMs: 10000 });
      const controller = new AbortController();
      const pending = assert.rejects(
        send(c, { signal: controller.signal }),
        (e) => e.name === "TimeoutError",
      );
      for (let i = 0; i < 150 && !f.requests[0]?.model; i++) await wait(10);
      assert.equal(f.requests[0]?.model, c.model);
      AbortSignal.timeout(30).addEventListener("abort", (event) =>
        controller.abort(event.target.reason),
      );
      await pending;
      assert.equal((await send(c, {})).content, answer);
    },
  );
  test(
    name + " cancellation closes a stalled stream and allows retry",
    { timeout: 5000 },
    async (t) => {
      const f = await setup(t),
        c = { base: f.base, model: models[0] },
        controller = new AbortController();
      f.next({ mode: "stall" });
      await assert.rejects(
        send(c, {
          signal: controller.signal,
          onDelta: () => controller.abort(),
        }),
        (e) => e.name === "AbortError",
      );
      for (let i = 0; i < 100 && !f.requests[0]?.closedEarly; i++)
        await wait(10);
      assert.equal(f.requests[0].closedEarly, true);
      assert.equal((await send(c, {})).content, answer);
    },
  );
  test(
    name +
      " mid-stream socket loss rejects partial output and permits recovery",
    { timeout: 5000 },
    async (t) => {
      const f = await setup(t),
        c = { base: f.base, model: models[0] };
      let text = "";
      f.next({ mode: "disconnect" });
      await assert.rejects(
        send(c, {
          onDelta: (d) => {
            text += d.text || "";
          },
        }),
      );
      assert.equal(text, "Inferint ");
      assert.equal((await send(c, {})).content, answer);
    },
  );
}
