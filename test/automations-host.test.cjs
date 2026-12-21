"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto"),
  { Store } = require("../src/core.cjs"),
  D = require("../src/automations/definition.cjs"),
  { create } = require("../src/automations/host.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "automation-host-")),
    store = new Store(root),
    chat = store.newChat("source", "model"),
    selections = new Map(),
    tool = (name) => ({
      type: "function",
      function: {
        name,
        description: "Fixture tool",
        parameters: {
          type: "object",
          properties: {},
          additionalProperties: false,
        },
      },
    });
  let model = "primary-1",
    permission = "web-1";
  const controls = {
      snapshot: { available: true, managed: { disabled: [] } },
      feature: () => ({ revision: permission }),
      client: {
        call: async (m, p) => {
          if (m === "memorySelected")
            return { spaceIds: selections.get(p.chatId) || [] };
          if (m === "memorySelect") {
            selections.set(p.chatId, p.spaceIds);
            return {};
          }
          throw Error("Unexpected method " + m);
        },
      },
    },
    host = create({
      store,
      controls,
      primary: () => ({
        selection: { connectionId: "source", model: "model" },
        fingerprint: model,
      }),
      availableTools: () => [
        tool("create_file"),
        tool("cap_web_search"),
        tool("cap_memory_search"),
        tool("cap_" + "a".repeat(32) + "_external"),
      ],
      skills: { has: () => false, instructions: () => "" },
      checks: {
        context: async () => {
          throw Error("No approved project");
        },
      },
      send: async (id, text, opts) => {
        assert.ok(opts.automation);
        store.state.chats
          .find((c) => c.id === id)
          .messages.push({
            id: crypto.randomUUID(),
            role: "assistant",
            status: "complete",
            content: "Bounded report response",
          });
      },
      toolRevision: () => null,
    });
  const def = D.validate({
    title: "Report",
    kind: "report",
    prompt: "Summarize selected source statements",
    sourceChatId: chat.id,
    tools: ["cap_recall_search"],
    schedule: {
      type: "interval",
      timeZone: "UTC",
      minutes: 60,
      anchor: Date.now() + 3600000,
    },
  });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return {
    host,
    store,
    chat,
    controls,
    def,
    selections,
    set model(v) {
      model = v;
    },
    set permission(v) {
      permission = v;
    },
  };
}
test("scheduled reports cannot approve arbitrary file, connector or device tools", async (t) => {
  const f = fixture(t);
  for (const name of [
    "create_file",
    "cap_" + "a".repeat(32) + "_external",
    "cap_vision_capture",
  ])
    await assert.rejects(
      f.host.inspect({ ...f.def, tools: [name] }),
      /unavailable/,
    );
  assert.ok(
    (await f.host.inspect(f.def)).value.tools.some(
      (t) => t.name === "cap_recall_search",
    ),
  );
  f.controls.snapshot.managed.disabled = ["memory"];
  await assert.rejects(f.host.inspect(f.def), /unavailable/);
});
test("approved reports bind primary endpoint, source recall, tools and relevant feature revisions", async (t) => {
  const f = fixture(t),
    a = await f.host.inspect({ ...f.def, tools: ["cap_web_search"] });
  f.permission = "revoked";
  assert.notEqual(
    (await f.host.inspect({ ...f.def, tools: ["cap_web_search"] })).hash,
    a.hash,
  );
  const b = await f.host.inspect(f.def);
  f.model = "different-primary";
  assert.notEqual((await f.host.inspect(f.def)).hash, b.hash);
  f.chat.recall = { chatIds: [crypto.randomUUID()], profile: null };
  assert.notEqual((await f.host.inspect(f.def)).hash, b.hash);
});
test("report execution creates a dedicated bounded-scope conversation and detects scope edits", async (t) => {
  const f = fixture(t),
    binding = await f.host.inspect(f.def),
    fire = {
      id: crypto.randomUUID(),
      jobId: crypto.randomUUID(),
      definition: f.def,
      binding,
    };
  let chatId;
  const result = await f.host.execute(fire, {
    signal: new AbortController().signal,
    check: async () => {},
    config: { marker: "approved" },
    setChat: async (id) => (chatId = id),
  });
  assert.equal(result.state, "completed");
  assert.equal(result.text, "Bounded report response");
  assert.notEqual(chatId, f.chat.id);
  assert.deepEqual(
    f.store.state.chats.find((c) => c.id === chatId).recall.chatIds,
    [f.chat.id],
  );
  await f.host.guardScopes(chatId, binding);
  f.selections.set(chatId, ["new-space"]);
  await assert.rejects(
    f.host.guardScopes(chatId, binding),
    /memory scope changed/,
  );
});
test("check scheduling requires a current approved check plan rather than commands from a model", async (t) => {
  const f = fixture(t);
  await assert.rejects(
    f.host.inspect({ ...f.def, kind: "check", tools: [] }),
    /approved project/,
  );
});
test("durable tasks inspect through the report scope and execute in a dedicated conversation", async (t) => {
  const f = fixture(t);
  const def = D.validate({
    title: "Durable task",
    kind: "task",
    prompt: "Summarize the overnight results",
    sourceChatId: f.chat.id,
    schedule: {
      type: "interval",
      timeZone: "UTC",
      minutes: 60,
      anchor: Date.now() + 3600000,
    },
  });
  const binding = await f.host.inspect(def);
  assert.equal(binding.value.kind, "task");
  assert.equal(binding.value.sourceChatId, f.chat.id);
  assert.ok(binding.value.model.selection);
  assert.deepEqual(binding.value.tools, []);
  assert.equal(
    binding.review.destination,
    "Dedicated result conversation and Automations inbox",
  );
  const fire = {
    id: crypto.randomUUID(),
    jobId: crypto.randomUUID(),
    definition: def,
    binding,
  };
  let chatId;
  const result = await f.host.execute(fire, {
    signal: new AbortController().signal,
    check: async () => {},
    config: { marker: "approved" },
    setChat: async (id) => (chatId = id),
  });
  assert.equal(result.state, "completed");
  assert.notEqual(chatId, f.chat.id);
});
