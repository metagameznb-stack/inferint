"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { Store } = require("../src/core.cjs"),
  Storage = require("../src/storage/profile.cjs"),
  { PromptRouter } = require("../src/tasks/prompt-router.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-storage-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(root),
    chat = store.newChat("server", "model");
  return { root, store, chat };
}
test("drafts fsync separately, survive restart and cannot overwrite a newer full checkpoint", (t) => {
  const { root, store, chat } = fixture(t),
    before = fs.readFileSync(store.file),
    router = { store, tasks: { chat: () => chat } };
  PromptRouter.prototype.saveDraft.call(router, {
    chatId: chat.id,
    text: "New draft",
    mode: "chat",
    revision: 1,
  });
  assert.deepEqual(fs.readFileSync(store.file), before);
  assert.equal(new Store(root).state.chats[0].composeDraft.text, "New draft");
  chat.composeDraft = { ...chat.composeDraft, text: "", revision: 2 };
  store.save();
  assert.equal(new Store(root).state.chats[0].composeDraft.text, "");
  assert.equal(store.state._storage.schema, "inferint.state/1");
});
test("bad draft overlays preserve the file and expose a recovery notice", (t) => {
  const { root, store, chat } = fixture(t);
  store.saveDraft(
    Object.assign(chat, {
      composeDraft: {
        text: "Keep",
        mode: "chat",
        revision: 1,
        sourceTools: false,
        imageMode: "describe",
      },
    }),
  );
  const file = path.join(root, "drafts", chat.id + ".json");
  fs.writeFileSync(file, "{partial");
  const next = new Store(root);
  assert.equal(next.storageIssues.length, 1);
  assert.equal(fs.readFileSync(file, "utf8"), "{partial");
  assert.equal(next.state.chats[0].composeDraft, undefined);
});
test("per-conversation checkpoints preserve runtime markers and workspaces before mirror acknowledgement", (t) => {
  const { root, store, chat } = fixture(t),
    before = fs.readFileSync(store.file);
  chat.messages.push({
    id: "answer",
    role: "assistant",
    content: "Saved progress",
    status: "complete",
  });
  chat.runtimeExecution = { revision: 5, proof: "retained" };
  chat.taskRecord = { id: "task" };
  store.saveConversation(chat, { chatId: chat.id, commands: [] });
  assert.deepEqual(fs.readFileSync(store.file), before);
  const loaded = new Store(root);
  assert.equal(loaded.state.chats[0].messages[0].content, "Saved progress");
  assert.equal(loaded.state.chats[0].runtimeExecution.proof, "retained");
  assert.equal(loaded.state.taskWorkspaces.task.chatId, chat.id);
  chat.messages = [];
  store.save();
  assert.equal(new Store(root).state.chats[0].messages.length, 0);
});
test("bounded reverse logs preserve Unicode and report partial or oversized records", (t) => {
  const { root } = fixture(t);
  fs.writeFileSync(
    path.join(root, "actions-2000-01-01.jsonl"),
    "unneeded old log",
  );
  const file = path.join(root, "actions-2099-01-01.jsonl");
  fs.writeFileSync(
    file,
    Array.from({ length: 1000 }, (_, i) =>
      JSON.stringify({ action: "entry", i, text: "文字🙂" }),
    ).join("\n") + "\n{partial",
  );
  const rows = Storage.logs(root);
  assert.equal(rows.length, 250);
  assert.equal(rows.at(-1).action, "log.invalid");
  assert.equal(rows.at(-2).text, "文字🙂");
  assert.equal(rows[0].i, 751);
  const bounded = Storage.logs(root, { maxBytes: 100 });
  assert.equal(bounded[0].action, "log.display-limit");
});
test("checkpoint failures restore the revision and malformed versions cannot be loaded", (t) => {
  const { root, store } = fixture(t),
    before = { ...store.state._storage };
  assert.throws(
    () =>
      Storage.checkpoint(store.state, () => {
        throw Error("Disk unavailable");
      }),
    /Disk unavailable/,
  );
  assert.deepEqual(store.state._storage, before);
  const state = JSON.parse(fs.readFileSync(store.file));
  state._storage.revision = "9";
  fs.writeFileSync(store.file, JSON.stringify(state));
  assert.throws(() => new Store(root), /unsupported storage/);
});
test("corrupt conversation overlays never replace the last valid conversation", (t) => {
  const { root, store, chat } = fixture(t);
  chat.messages.push({ role: "assistant", content: "New answer" });
  store.saveConversation(chat);
  const file = path.join(root, "conversation-checkpoints", chat.id + ".json");
  fs.writeFileSync(file, "{partial");
  const loaded = new Store(root);
  assert.equal(loaded.state.chats[0].messages.length, 0);
  assert.equal(loaded.storageIssues[0].kind, "conversation-unreadable");
  assert.equal(fs.readFileSync(file, "utf8"), "{partial");
});
