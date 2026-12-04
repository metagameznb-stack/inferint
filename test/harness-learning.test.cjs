"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto");
const { Store } = require("../src/core.cjs"),
  { Capabilities } = require("../src/capabilities/service.cjs"),
  { Skills } = require("../src/skills/service.cjs"),
  { Recall } = require("../src/memory/recall.cjs"),
  { register } = require("../src/skills/desktop.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-learning-")),
    store = new Store(root),
    registry = new Capabilities({ store }),
    skills = new Skills({ store, registry }),
    recall = new Recall({ store }),
    handlers = new Map();
  let identity = "initial",
    calls = 0,
    complete = async () =>
      JSON.stringify({
        name: "verified-review",
        description: "Review a scoped task",
        instructions:
          "Read source, use approved checks and report actual evidence.",
        evidence: [
          {
            path: "verified-task.json",
            reason: "One successful verified task",
          },
        ],
        prerequisites: "Approved workspace and recipes",
        limitations: "One example is not general correctness",
      });
  const desktop = register({
    store,
    skills,
    recall,
    handle: (n, f) => handlers.set(n, f),
    dialog: {},
    window: () => null,
    emit() {},
    generate: (...args) => {
      calls++;
      return complete(...args);
    },
    busy: () => false,
    canFetch: () => false,
    route: () => identity,
  });
  t.after(() => {
    desktop.close();
    recall.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const chat = store.newChat("server", "model");
  chat.taskRecord = {
    id: crypto.randomUUID(),
    objective: "Review scoped source",
    status: "complete",
    criteria: [
      {
        id: "check",
        verified: true,
        evidence: { source: "command", workspaceHash: "a".repeat(64) },
      },
    ],
  };
  return {
    store,
    registry,
    skills,
    recall,
    handlers,
    desktop,
    chat,
    get calls() {
      return calls;
    },
    set identity(v) {
      identity = v;
    },
    set complete(v) {
      complete = v;
    },
  };
}
test("learning is opt-in, route-bound, evidence-gated and at most one inactive proposal per task", async (t) => {
  const f = fixture(t);
  await f.desktop.completed(f.chat.id);
  assert.equal(f.calls, 0);
  await f.handlers.get("workflow-learning")({
    chatId: f.chat.id,
    enabled: true,
  });
  f.identity = "changed endpoint";
  await f.desktop.completed(f.chat.id);
  assert.equal(f.calls, 0);
  await f.handlers.get("workflow-learning")({
    chatId: f.chat.id,
    enabled: true,
  });
  f.chat.taskRecord.status = "failed";
  await f.desktop.completed(f.chat.id);
  assert.equal(f.calls, 0);
  f.chat.taskRecord.status = "complete";
  const evidence = f.chat.taskRecord.criteria[0].evidence;
  delete f.chat.taskRecord.criteria[0].evidence;
  await f.desktop.completed(f.chat.id);
  assert.equal(f.calls, 0);
  assert.equal(
    f.store.state.workflowSuggestions[f.chat.taskRecord.id].state,
    "review",
  );
  f.chat.taskRecord.id = crypto.randomUUID();
  f.chat.taskRecord.criteria[0].evidence = evidence;
  await f.desktop.completed(f.chat.id);
  assert.equal(f.calls, 1);
  const suggestion = f.store.state.workflowSuggestions[f.chat.taskRecord.id];
  assert.equal(suggestion.state, "draft");
  assert.equal(f.registry.entry(suggestion.skillId).status, "draft");
  assert.equal(f.registry.tools().length, 0);
  await f.desktop.completed(f.chat.id);
  assert.equal(f.calls, 1);
  const opened = new Store(f.store.root);
  assert.deepEqual(
    opened.state.workflowSuggestions,
    suggestion ? f.store.state.workflowSuggestions : null,
  );
});
test("a persisted preparing claim and a cancelled model proposal cannot replay or activate on restart", async (t) => {
  const f = fixture(t);
  await f.handlers.get("workflow-learning")({
    chatId: f.chat.id,
    enabled: true,
  });
  f.store.state.workflowSuggestions = {
    [f.chat.taskRecord.id]: { state: "preparing", chatId: f.chat.id },
  };
  f.store.save();
  await f.desktop.completed(f.chat.id);
  assert.equal(f.calls, 0);
  f.chat.taskRecord.id = crypto.randomUUID();
  f.complete = async (_m, signal) => {
    f.desktop.close();
    signal.throwIfAborted();
  };
  await f.desktop.completed(f.chat.id);
  assert.equal(f.calls, 1);
  assert.equal(
    f.store.state.workflowSuggestions[f.chat.taskRecord.id].state,
    "review",
  );
  assert.equal(f.registry.tools().length, 0);
});
test("recall tool arguments cannot add a source scope and managed revocation invalidates cached retrieval", async (t) => {
  const f = fixture(t),
    source = f.store.newChat("s", "m");
  source.messages = [
    {
      id: crypto.randomUUID(),
      role: "user",
      content: "A selected violet decision",
      status: "complete",
    },
  ];
  await f.recall.configure({ chatId: f.chat.id, chatIds: [source.id] });
  assert.equal(
    (await f.recall.search(f.chat.id, { query: "violet" })).evidence.length,
    1,
  );
  await assert.rejects(
    f.recall.call(
      "cap_recall_search",
      { query: "violet", chatId: source.id },
      { context: { chatId: f.chat.id } },
    ),
    /Unknown|Unexpected|property/i,
  );
  f.recall.authority = () => {
    throw Error("Revoked by owner policy");
  };
  assert.deepEqual(f.recall.tools(), []);
  await assert.rejects(
    f.recall.search(f.chat.id, { query: "violet" }),
    /Revoked/,
  );
});

test("disabled embeddings remain an ordinary keyword-only recall choice", async (t) => {
  const f = fixture(t);
  f.recall.provider = {
    profiles: async () => {
      throw Error("disabled_by_user");
    },
  };
  assert.deepEqual(await f.handlers.get("recall-profiles")(), []);
  f.recall.provider = {
    profiles: async () => {
      throw Error("Provider storage failed");
    },
  };
  await assert.rejects(f.handlers.get("recall-profiles")(), /storage failed/);
});
