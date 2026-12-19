"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { plan, verify } = require("../src/deployment/setup-launch.cjs");
const profile = {
  runnerKind: "llama.cpp",
  base: "http://127.0.0.1:8080",
  args: ["--model", "test.gguf", "--port", "8080"],
};
const busy = {
  portFree: async () => false,
  choosePort: async (port, reserved) => {
    assert(reserved.has(port));
    return 23456;
  },
};
test("review updates matching port only and leaves original untouched", async () => {
  for (const args of [profile.args, ["--port=8080"]]) {
    const result = await plan({ ...profile, args }, [], busy);
    assert.equal(result.base, "http://127.0.0.1:23456");
    assert.match(result.args.at(-1), /23456$/);
    assert.match(args.at(-1), /8080$/);
  }
  assert.equal(
    await plan(profile, [], { portFree: async () => true }),
    profile,
  );
  for (const args of [[], ["--port", "1"], ["--port=8080", "--port", "8080"]])
    await assert.rejects(plan({ ...profile, args }, [], busy), /busy/);
  for (const change of [
    { runnerKind: "custom" },
    { base: "https://example.org" },
    { nativeDeployment: true },
  ])
    assert.equal(await plan({ ...profile, ...change }, [], busy), null);
});
function verifyFixture(overrides = {}) {
  const child = new EventEmitter();
  return verify(
    { profile, child },
    {
      current: () => true,
      owned: async () => true,
      interval: 1,
      timeout: 1000,
      ...overrides,
    },
  ).finally(() => assert.equal(child.listenerCount("exit"), 0));
}
const list = () => Response.json({ data: [{ id: "local" }] });
const reply = (content) =>
  Response.json({ choices: [{ message: { content } }] });
test("waits through model loading and retries a busy chat endpoint", async () => {
  let calls = 0;
  const result = await verifyFixture({
    request: async (url, options) => {
      assert.equal(options.redirect, "error");
      calls++;
      if (calls === 1 || calls === 3)
        return new Response(null, { status: 503 });
      if (url.endsWith("/models")) return list();
      assert.equal(JSON.parse(options.body).model, "local");
      return reply("<think>private</think> Ready.");
    },
  });
  assert.deepEqual(result, { model: "local", answer: "Ready." });
  assert.equal(calls, 5);
});
test("never sends a prompt to an unowned listener and rejects lost ownership", async () => {
  let calls = 0;
  await assert.rejects(
    verifyFixture({
      owned: async () => false,
      timeout: 20,
      request: async () => calls++,
    }),
    /timed out/,
  );
  assert.equal(calls, 0);
  await assert.rejects(
    verifyFixture({
      owned: async () => calls === 0,
      request: async () => {
        calls++;
        return list();
      },
    }),
    /ownership changed/,
  );
  assert.equal(calls, 1);
  await assert.rejects(verifyFixture({ current: () => false }), /stopped/);
});
test("rejects missing answers, authentication failures and child exit", async () => {
  for (const text of ["", "<think>only reasoning", "   "])
    await assert.rejects(
      verifyFixture({
        request: async (url) =>
          url.endsWith("/models") ? list() : reply(text),
      }),
      /No visible/,
    );
  await assert.rejects(
    verifyFixture({ request: async () => new Response(null, { status: 401 }) }),
    /credentials/,
  );
  await assert.rejects(
    verifyFixture({
      owned: async (e) => {
        e.child.emit("exit");
        return true;
      },
    }),
    /stopped/,
  );
});
