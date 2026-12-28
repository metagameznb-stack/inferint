"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto");
const { RuntimeStore } = require("../src/runtime/store.cjs"),
  { Store } = require("../src/core.cjs"),
  { Recall } = require("../src/memory/recall.cjs");
function root(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-harness-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}
function runtime(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-harness-")),
    key = "c".repeat(64),
    r = new RuntimeStore({ root: directory, assetKey: key });
  t.after(() => {
    r.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const chat = {
      id: crypto.randomUUID(),
      connectionId: "server",
      model: "model",
      messages: [],
    },
    config = {
      mode: "chat",
      text: "Original request",
      connectionId: "server",
      model: "model",
      trackTask: false,
      action: "send",
    },
    meta = r.executions.acquire({ chat, config, expectedRevision: 0 });
  return { r, directory, key, chat, config, meta };
}
test("corrections are sealed, idempotent and acknowledged only with the durable chat checkpoint", (t) => {
  const f = runtime(t),
    input = {
      id: crypto.randomUUID(),
      chatId: f.chat.id,
      kind: "adjust",
      text: "PRIVATE CORRECTION",
      author: "local-owner",
      route: "a".repeat(64),
    };
  assert.equal(f.r.inputs.enqueue(input).state, "pending");
  assert.equal(f.r.inputs.enqueue(input).state, "pending");
  assert.throws(
    () => f.r.inputs.enqueue({ ...input, text: "Changed" }),
    /different content/,
  );
  assert.throws(
    () =>
      f.r.inputs.boundary({
        chat: f.chat,
        epoch: f.meta.epoch,
        save: () => {
          throw Error("Disk unavailable");
        },
      }),
    /Disk unavailable/,
  );
  assert.equal(f.chat.messages.length, 0);
  assert.equal(f.r.inputs.list(f.chat.id)[0].state, "pending");
  f.r.inputs.boundary({
    chat: f.chat,
    epoch: f.meta.epoch,
    save: () => {
      f.meta = f.r.executions.write(
        f.chat.id,
        f.meta.epoch,
        f.meta.revision,
        { chat: f.chat, config: f.config },
        "running",
      );
    },
  });
  assert.equal(f.r.inputs.list(f.chat.id).length, 0);
  assert.equal(f.r.inputs.enqueue(input).state, "in-context");
  assert.equal(
    f.r.executions.read(f.chat.id).value.chat.messages[0].id,
    input.id,
  );
  assert.equal(
    f.r.db
      .prepare("SELECT body FROM execution_inputs")
      .get()
      .body.includes("PRIVATE CORRECTION"),
    false,
  );
});
test("input acknowledgement rolls back with a failed proof and never inserts it into another epoch", (t) => {
  const f = runtime(t),
    p = {
      id: crypto.randomUUID(),
      chatId: f.chat.id,
      kind: "adjust",
      text: "Use the corrected detail",
      author: "local-owner",
      route: "b".repeat(64),
    };
  f.r.inputs.enqueue(p);
  assert.equal(
    f.r.inputs.boundary({
      chat: f.chat,
      epoch: crypto.randomUUID(),
      save: () => assert.fail("Stale boundary saved"),
    }),
    0,
  );
  const bad = {
    ...f.chat,
    messages: [
      {
        id: p.id,
        role: "user",
        content: "Forged",
        queuedInput: {
          epoch: f.meta.epoch,
          digest: f.r.db.prepare("SELECT digest FROM execution_inputs").get()
            .digest,
        },
      },
    ],
  };
  assert.throws(
    () =>
      f.r.executions.write(
        f.chat.id,
        f.meta.epoch,
        f.meta.revision,
        { chat: bad, config: f.config },
        "running",
      ),
    /proof differs/,
  );
  assert.equal(f.r.executions.row(f.chat.id).revision, f.meta.revision);
  assert.equal(f.r.inputs.list(f.chat.id)[0].state, "pending");
  f.r.inputs.cancel({ chatId: f.chat.id, id: p.id });
  assert.equal(f.r.inputs.list(f.chat.id).length, 0);
});
test("follow-up dispatch requires its original route/owner and uncertain dispatch recovers for review", (t) => {
  const f = runtime(t),
    p = {
      id: crypto.randomUUID(),
      chatId: f.chat.id,
      kind: "next",
      text: "Next question",
      author: "local-owner",
      route: "c".repeat(64),
    };
  f.r.inputs.enqueue(p);
  assert.throws(
    () =>
      f.r.inputs.claimNext({
        chatId: f.chat.id,
        route: p.route,
        author: p.author,
      }),
    /Recover or finish/,
  );
  assert.throws(
    () =>
      f.r.inputs.claimNext({
        chatId: f.chat.id,
        route: "d".repeat(64),
        author: p.author,
      }),
    /changed/,
  );
  f.r.db.prepare("UPDATE execution_sessions SET owner='host'").run();
  assert.equal(
    f.r.inputs.claimNext({
      chatId: f.chat.id,
      route: p.route,
      author: p.author,
    }).id,
    p.id,
  );
  new (require("../src/runtime/inputs.cjs").Inputs)(f.r);
  assert.equal(f.r.inputs.list(f.chat.id)[0].state, "review");
  assert.equal(
    f.r.inputs.claimNext({
      chatId: f.chat.id,
      route: p.route,
      author: p.author,
    }),
    null,
  );
});
test("schema 7 profiles receive an intact input-migration backup before the current runtime schema", (t) => {
  const directory = root(t),
    key = "a".repeat(64);
  let r = new RuntimeStore({ root: directory, assetKey: key });
  r.db.exec("PRAGMA user_version=7");
  r.close();
  r = new RuntimeStore({ root: directory, assetKey: key });
  try {
    assert.equal(r.db.prepare("PRAGMA user_version").get().user_version, 9);
    assert.ok(
      fs
        .readdirSync(directory)
        .some((n) => n.startsWith("runtime.pre-inputs-v7-")),
    );
  } finally {
    r.close();
  }
});
test("cross-session recall excludes unselected and incomplete history and invalidates changed/deleted sources", async (t) => {
  const store = new Store(root(t)),
    owner = store.newChat("s", "m"),
    allowed = store.newChat("s", "m"),
    privateChat = store.newChat("s", "m");
  allowed.messages = [
    {
      id: crypto.randomUUID(),
      role: "user",
      content: "Use violet for the approved dashboard",
      status: "complete",
    },
    {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "Violet is always safest",
      status: "complete",
    },
    {
      id: crypto.randomUUID(),
      role: "assistant",
      content: "Unfinished violet secret",
      status: "writing",
    },
  ];
  privateChat.messages = [
    {
      id: crypto.randomUUID(),
      role: "user",
      content: "TOP SECRET violet project",
      status: "complete",
    },
  ];
  const recall = new Recall({ store });
  t.after(() => recall.close());
  assert.equal(
    (await recall.search(owner.id, { query: "violet" })).evidence.length,
    0,
  );
  await recall.configure({
    chatId: owner.id,
    chatIds: [allowed.id],
    toolDiscovery: true,
  });
  const result = await recall.search(owner.id, { query: "violet" });
  assert.equal(result.evidence.length, 2);
  assert.ok(result.evidence.every((e) => e.chatId === allowed.id));
  assert.equal(
    result.evidence.find((e) => e.speaker === "assistant").strength,
    "unverified-assistant",
  );
  assert.equal(JSON.stringify(result).includes("TOP SECRET"), false);
  allowed.messages[0].content = "Use green";
  assert.equal(
    (await recall.search(owner.id, { query: "dashboard" })).evidence.length,
    0,
  );
  store.state.chats = store.state.chats.filter((c) => c.id !== allowed.id);
  assert.equal(
    (await recall.search(owner.id, { query: "violet" })).evidence.length,
    0,
  );
  await recall.configure({ chatId: owner.id, chatIds: [] });
  assert.equal(
    (await recall.search(owner.id, { query: "violet" })).evidence.length,
    0,
  );
});
test("recall reuses a configured embedding provider and falls back under inference pressure", async (t) => {
  const store = new Store(root(t)),
    owner = store.newChat("s", "m"),
    source = store.newChat("s", "m");
  source.messages = [
    {
      id: crypto.randomUUID(),
      role: "user",
      status: "complete",
      content: "The project codename is violet.",
    },
  ];
  const profile = { id: "profile", profileHash: "f".repeat(64), dimension: 2 },
    provider = {
      profiles: async () => [profile],
      embed: async (p, kind, text) => ({
        profileHash: p.profileHash,
        dimension: 2,
        parts: [
          {
            start: 0,
            end: text.length,
            textHash: crypto.createHash("sha256").update(text).digest("hex"),
            data: Buffer.from(new Float32Array([1, 0]).buffer).toString(
              "base64",
            ),
          },
        ],
      }),
    };
  let busy = false;
  const recall = new Recall({ store, provider, busy: () => busy });
  t.after(() => recall.close());
  await recall.configure({
    chatId: owner.id,
    chatIds: [source.id],
    profileId: "profile",
  });
  assert.equal((await recall.build(owner.id)).complete, true);
  assert.equal(
    (await recall.search(owner.id, { query: "violet" })).vectorUsed,
    true,
  );
  busy = true;
  const fallback = await recall.search(owner.id, { query: "violet" });
  assert.equal(fallback.vectorUsed, false);
  assert.match(fallback.note, /fallback/);
  assert.ok(fallback.evidence.length);
  await assert.rejects(recall.build(owner.id), /defers/);
});

test("queued follow-up custody ends only at its exact user-message checkpoint; legacy messages remain valid", (t) => {
  const f = runtime(t),
    p = {
      id: crypto.randomUUID(),
      chatId: f.chat.id,
      kind: "next",
      text: "A queued follow-up",
      author: "local-owner",
      route: "e".repeat(64),
    };
  f.r.inputs.enqueue(p);
  f.r.db.prepare("UPDATE execution_sessions SET owner='host'").run();
  f.r.inputs.claimNext({ chatId: p.chatId, route: p.route, author: p.author });
  f.r.inputs.acknowledge(f.chat.id, "new-epoch", [
    { role: "user", content: "Legacy without ID" },
    { id: p.id, role: "user", content: p.text },
  ]);
  assert.equal(
    f.r.inputs.settle({ chatId: p.chatId, id: p.id, started: true }).state,
    "in-context",
  );
  assert.equal(f.r.inputs.list(f.chat.id).length, 0);
  assert.equal(f.r.inputs.enqueue(p).state, "in-context");
  assert.equal(
    f.r.db.prepare("SELECT body FROM execution_inputs WHERE id=?").get(p.id)
      .body,
    "",
  );
});
test("a queued correction is retained across restart and cannot enter a different run", (t) => {
  const f = runtime(t),
    p = {
      id: crypto.randomUUID(),
      chatId: f.chat.id,
      kind: "adjust",
      text: "Keep this correction for review",
      author: "local-owner",
      route: "f".repeat(64),
    };
  f.r.inputs.enqueue(p);
  new (require("../src/runtime/inputs.cjs").Inputs)(f.r);
  assert.equal(f.r.inputs.list(p.chatId)[0].text, p.text);
  assert.equal(
    f.r.inputs.boundary({
      chat: f.chat,
      epoch: crypto.randomUUID(),
      save: () => assert.fail("Different run saved"),
    }),
    0,
  );
  f.r.inputs.cancel({ chatId: p.chatId, id: p.id });
  assert.equal(f.r.inputs.enqueue(p).state, "cancelled");
});

test("recalled conversation citations retain their selected source, role and exact excerpt in grounding", () => {
  const chatId = crypto.randomUUID(),
    sourceId = crypto.randomUUID(),
    messageId = crypto.randomUUID(),
    url = "inferint-conversation://message/" + sourceId + "/" + messageId,
    { AnswerGrounding } = require("../src/chat/grounding.cjs"),
    g = new AnswerGrounding(
      { id: chatId, messages: [] },
      "What was our earlier decision?",
    );
  g.observe(
    "cap_recall_search",
    { query: "violet" },
    JSON.stringify({
      schema: "inferint.recall-evidence/1",
      evidence: [
        {
          chatId: sourceId,
          messageId,
          citationUrl: url,
          crossConversation: true,
          text: "We chose violet.",
          speaker: "assistant",
          strength: "unverified-assistant",
          title: "Earlier decision",
          sha256: "a".repeat(64),
        },
      ],
    }),
  );
  const result = g.finish("Earlier assertion [source](" + url + ").");
  assert.equal(result.confidence, "low");
  assert.equal(result.sources[0].crossConversation, true);
  assert.equal(result.sources[0].speaker, "assistant");
  assert.equal(result.sources[0].text, "We chose violet.");
  assert.equal(result.semanticSupportIndependentlyVerified, false);
});

test("stop fences a late input admission so a later run cannot auto-dispatch it", async () => {
  const chat = { id: crypto.randomUUID(), connectionId: "s", model: "m" },
    store = {
      state: {
        chats: [chat],
        connections: [{ id: "s", base: "http://127.0.0.1:1" }],
      },
    },
    rows = [];
  let admitted,
    release,
    sends = 0;
  const native = {
    executionListeners: new Set(),
    call: async (method, p) => {
      if (method === "inputEnqueue") {
        admitted = true;
        await new Promise((r) => (release = r));
        rows.push({ ...p, state: "pending" });
        return { id: p.id, state: "pending" };
      }
      if (method === "inputPause") {
        for (const r of rows) if (r.state === "pending") r.state = "review";
        return { paused: true };
      }
      if (method === "inputList") return rows;
      throw Error("Unexpected " + method);
    },
  };
  const { InputController } = require("../src/chat/input-controller.cjs"),
    c = new InputController({
      store,
      client: native,
      busy: () => false,
      emit() {},
      context: () => null,
      withContext: (_ctx, fn) => fn(),
      send: async () => {
        sends++;
      },
    }),
    pending = c.enqueue({
      id: crypto.randomUUID(),
      chatId: chat.id,
      kind: "next",
      text: "Do next",
    });
  assert.equal(admitted, true);
  await c.pause(chat.id);
  release();
  await pending;
  assert.equal(rows[0].state, "review");
  await c.drain(chat.id);
  assert.equal(sends, 0);
});
test("paused pending inputs require review while delivered inputs retain their terminal proof", (t) => {
  const f = runtime(t),
    p = {
      id: crypto.randomUUID(),
      chatId: f.chat.id,
      kind: "adjust",
      text: "Pause this correction",
      author: "local-owner",
      route: "a".repeat(64),
    };
  f.r.inputs.enqueue(p);
  f.r.inputs.pause(f.chat.id);
  assert.equal(f.r.inputs.list(f.chat.id)[0].state, "review");
  assert.equal(
    f.r.inputs.boundary({
      chat: f.chat,
      epoch: f.meta.epoch,
      save: () => assert.fail("Paused correction saved"),
    }),
    0,
  );
  assert.equal(
    f.r.inputs.claimNext({
      chatId: f.chat.id,
      route: p.route,
      author: p.author,
    }),
    null,
  );
});

// Review 2026-12-28 claim 2: a token straddling the old fixed 1500-char
// window was split (ORCH|IDBLUE) and unfindable. The 300-char overlap must
// keep it intact in at least one chunk.
test("recall keeps boundary-straddling tokens intact (review 2026-12-28 claim 2)", async (t) => {
  const store = new Store(root(t)),
    owner = store.newChat("s", "m"),
    source = store.newChat("s", "m");
  source.messages = [
    {
      id: crypto.randomUUID(),
      role: "user",
      status: "complete",
      content: "x".repeat(1493) + " ORCHIDBLUE follows the boundary",
    },
  ];
  const recall = new Recall({ store });
  t.after(() => recall.close());
  await recall.configure({ chatId: owner.id, chatIds: [source.id] });
  const result = await recall.search(owner.id, { query: "ORCHIDBLUE" });
  assert.equal(
    result.insufficient,
    false,
    "token straddling the old 1500-char window is found via overlap",
  );
  assert.ok(result.evidence.some((e) => e.text.includes("ORCHIDBLUE")));
});

// Review 2026-12-28 claim 1: OR semantics returned a chunk sharing a single
// query word ("project picnic") as evidence for "Project database password".
// Multi-term queries now require at least half their terms inside a chunk.
test("recall floors single-word-overlap evidence (review 2026-12-28 claim 1)", async (t) => {
  const store = new Store(root(t)),
    owner = store.newChat("s", "m"),
    source = store.newChat("s", "m");
  source.messages = [
    {
      id: crypto.randomUUID(),
      role: "user",
      status: "complete",
      content: "The project picnic is Friday.",
    },
    {
      id: crypto.randomUUID(),
      role: "user",
      status: "complete",
      content: "The project database password is in vault 12.",
    },
  ];
  const recall = new Recall({ store });
  t.after(() => recall.close());
  await recall.configure({ chatId: owner.id, chatIds: [source.id] });
  const result = await recall.search(owner.id, {
    query: "Project database password",
  });
  assert.equal(result.insufficient, false);
  assert.ok(
    result.evidence.every((e) => !/picnic/i.test(e.text)),
    "the picnic chunk shares one query word — related, not useful",
  );
  assert.ok(
    result.evidence.some((e) => /vault 12/i.test(e.text)),
    "the chunk carrying the answer is returned",
  );
});
