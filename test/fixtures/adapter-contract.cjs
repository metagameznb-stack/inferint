"use strict";
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const core = require("../../src/core.cjs");
const primary = require("../../src/remote/primary.cjs");
const settings = require("../../src/runner-settings.cjs");
const {
  startInferenceServer,
  models,
  answer,
} = require("./inference-server.cjs");
const cases = require("./adapter-cases.cjs");
async function contract(name, client = core) {
  const key = "disposable-contract-key";
  const anthropic = name === "anthropic-compatible",
    declared = ["mlx-lm", "lmdeploy"].includes(name);
  const fixture = await startInferenceServer({
    key,
    metadata: cases[name],
    anthropic,
    rejectTools: true,
  });
  const { requests, base } = fixture;
  const store = { state: { connections: [], chats: [] }, save() {} };
  const messages = [{ role: "user", content: "Give the test reply" }];
  const target = models[1];
  async function reconnect() {
    const c = await client.inspect(base, key, {
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(
      c.kind,
      declared || anthropic ? "openai-compatible" : name,
      "passive identity",
    );
    assert.equal(c.protocol, anthropic ? "anthropic" : "openai");
    assert.equal(c.capabilities.remoteRestart, false);
    if (declared) {
      assert.equal(settings.kindOf({ runnerKind: name }, c), name);
      assert(require("../../src/runner-adapters.cjs").settings(name));
    }
    assert.deepEqual(c.models.map((m) => m.id).sort(), [...models].sort());
    store.state.connections = [{ ...c, id: "fixture" }];
    return c;
  }
  function send(options = {}, credential = key) {
    const selection = primary.current(store);
    return client.complete(
      { ...store.state.connections[0], model: selection.model },
      credential,
      messages,
      { maxTokens: 32, signal: AbortSignal.timeout(5000), ...options },
    );
  }
  async function success() {
    const chunks = [];
    const reply = await send({
      onDelta: (d) => {
        if (d.text) chunks.push(d.text);
      },
    });
    assert.equal(reply.content, answer);
    assert(chunks.length >= 2, "stream deltas missing");
    assert.equal(chunks.join(""), answer);
    const last = requests.at(-1);
    assert.equal(last.model, target, "selected model was not sent");
    assert.equal(
      last.route,
      anthropic ? "/v1/messages" : "/v1/chat/completions",
    );
    assert(last.authorized && last.stream);
  }
  async function interrupted(timeout) {
    fixture.next({ mode: "stall" });
    const controller = new AbortController();
    let partial = "";
    const deadline = AbortSignal.timeout(5000);
    const signal = AbortSignal.any([controller.signal, deadline]);
    await assert.rejects(
      send({
        signal,
        onDelta: (d) => {
          if (!d.text) return;
          partial += d.text;
          if (timeout) {
            const idle = AbortSignal.timeout(40);
            idle.addEventListener(
              "abort",
              () => controller.abort(idle.reason),
              { once: true },
            );
          } else controller.abort();
        },
      }),
      (e) =>
        !deadline.aborted &&
        e.name === (timeout ? "TimeoutError" : "AbortError"),
    );
    assert.equal(partial, "Inferint ");
    const request = requests.at(-1);
    for (let i = 0; !request.closedEarly && i < 100; i++) await wait(10);
    assert.equal(
      request.closedEarly,
      true,
      "client left a stalled stream open",
    );
  }
  try {
    await assert.rejects(client.inspect(base, "invalid"), /401/);
    assert.equal(requests.length, 1, "auth failure must stop discovery");
    await reconnect();
    assert.throws(
      () =>
        primary.select(store, { connectionId: "fixture", model: "missing" }),
      /available/,
    );
    primary.select(store, { connectionId: "fixture", model: target });
    await assert.rejects(send({}, "invalid"), /401/);
    await success();
    // Some compatible servers return one JSON response even when streaming is requested.
    fixture.next({ mode: "json" });
    const single = await send();
    assert.equal(single.content, answer);
    assert.equal(requests.at(-1).model, target);
    await interrupted(false);
    await success();
    await interrupted(true);
    await success();
    // A dropped socket after a real delta must not turn partial text into success.
    fixture.next({ mode: "disconnect" });
    let partial = "";
    await assert.rejects(
      send({
        onDelta: (d) => {
          partial += d.text || "";
        },
      }),
      (e) => e.name !== "TimeoutError",
    );
    assert.equal(partial, "Inferint ");
    const beforeReconnect = requests.length;
    await reconnect();
    assert(
      requests
        .slice(beforeReconnect)
        .some((r) => r.route === "/v1/models" && r.authorized),
    );
    assert.equal(primary.current(store).model, target);
    await success();
    await assert.rejects(
      send({
        tools: [
          {
            type: "function",
            function: {
              name: "unsupported",
              description: "test",
              parameters: { type: "object", properties: {} },
            },
          },
        ],
      }),
      /400/,
    );
    await success();
    assert(!JSON.stringify(requests).includes(key));
  } finally {
    await fixture.close();
  }
}
module.exports = { contract };
