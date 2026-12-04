"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { createHost } = require("../src/sprite/host.cjs");
function fixture() {
  const calls = [],
    b = {
      id: "binding",
      base: "http://127.0.0.1:12345",
      model: "model",
      kind: "fixture",
      status: "ready",
      approvedAt: "grant",
      authority: { instance: "exact" },
    };
  const store = {
    state: {
      connections: [{ id: "connection", base: b.base }],
      chats: [
        {
          id: "chat",
          connectionId: "connection",
          model: "model",
          messages: [{ role: "tool", content: "already completed" }],
        },
      ],
      profiles: [],
      runnerControls: { binding: b },
    },
    save: () => {},
    audit: () => {},
  };
  let loaded = true;
  const captured = () => ({
    loaded,
    context: 8192,
    values: { context_tokens: 8192 },
    identity: "weights",
    busy: 0,
  });
  const driver = {
    actions: ["load", "unload"],
    execute: async (_b, before, _changes, action) => {
      calls.push(action);
      assert.equal(before.context, 8192);
      loaded = false;
    },
    restore: async (_b, before) => {
      calls.push("restore exact");
      assert.equal(before.context, 8192);
      loaded = before.loaded;
    },
    read: async () => captured(),
    verify: async (_c, _b, before, _changes, action) => {
      assert.equal(loaded, action !== "unload");
      assert.equal(before.identity, "weights");
    },
  };
  const control = {
    drivers: { fixture: driver },
    locks: new Set(),
    inspect: async () => ({ kind: "fixture", models: [{ id: "model" }] }),
    sync: async () => ({
      online: true,
      captured: captured(),
      fingerprint: loaded ? "loaded" : "unloaded",
    }),
  };
  const sessions = {
    routes: new Map([["chat", {}]]),
    save: async (p) => {
      calls.push("save conversation");
      assert.equal(p.includeCache, true);
      return { id: "checkpoint", native: { status: "saved" } };
    },
    restore: async (p) => {
      calls.push("restore context");
      assert.deepEqual(p, { chatId: "chat", useCache: true });
    },
  };
  const options = {
    store,
    control,
    sessions,
    controllers: new Map(),
    bridge: () => null,
    managed: () => new Map(),
    stopManaged: () => assert.fail("not managed"),
    startManaged: () => assert.fail("not managed"),
  };
  return {
    calls,
    b,
    store,
    control,
    driver,
    options,
    host: createHost(options),
    get loaded() {
      return loaded;
    },
  };
}
test("native host checkpoints before scoped unload and restores exact settings and native context", async () => {
  const f = fixture(),
    [target] = await f.host.targets();
  const e = await f.host.capture(target);
  await f.host.release(e);
  assert.equal(f.loaded, false);
  assert.ok(f.control.locks.has(f.b.base));
  await f.host.restore(e);
  assert.equal(f.loaded, true);
  assert.equal(f.b.status, "ready");
  assert.equal(f.control.locks.size, 0);
  assert.deepEqual(f.calls, [
    "save conversation",
    "unload",
    "restore exact",
    "restore context",
  ]);
  assert.equal(f.store.state.chats[0].messages[0].content, "already completed");
});
test("changed control grants and busy conversations prevent native release or restoration", async () => {
  const f = fixture(),
    [target] = await f.host.targets(),
    e = await f.host.capture(target);
  f.options.controllers.set("chat", {});
  await assert.rejects(f.host.release(e), /became busy/);
  assert.equal(f.loaded, true);
  f.options.controllers.clear();
  await f.host.release(e);
  f.b.approvedAt = "new grant";
  await assert.rejects(f.host.restore(e), /reauthorized/);
  assert.equal(f.loaded, false);
  assert.equal(f.calls.includes("restore exact"), false);
});
test("inference-only and remotely connected models never become release targets", async () => {
  const f = fixture();
  f.driver.actions = [];
  assert.deepEqual(await f.host.targets(), []);
  f.driver.actions = ["unload"];
  f.b.base = "https://remote.example";
  assert.deepEqual(await f.host.targets(), []);
});
test("a model already restored after a crash is verified without another unload/reload", async () => {
  const f = fixture(),
    [target] = await f.host.targets(),
    e = await f.host.capture(target);
  await f.host.restore(e);
  assert.equal(f.calls.includes("unload"), false);
  assert.equal(f.calls.includes("restore exact"), false);
  assert.ok(f.calls.includes("restore context"));
});

test("active optimization or configuration prevents handoff before any model is released", async () => {
  const f = fixture(),
    host = createHost({ ...f.options, busy: () => true });
  await assert.rejects(
    host.quiesce(new AbortController().signal),
    /optimization, configuration or server setup/,
  );
  assert.deepEqual(f.calls, []);
  assert.equal(f.loaded, true);
});
