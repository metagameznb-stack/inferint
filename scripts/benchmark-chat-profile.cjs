"use strict";
// Reproducible work/byte counts, not a latency or model-quality benchmark.
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { Store } = require("../src/core.cjs"),
  View = require("../src/chat/view.cjs"),
  Projection = require("../src/remote/projection.cjs");
const bytes = (value) => Buffer.byteLength(JSON.stringify(value)),
  results = [];
for (const count of [10, 1000, 10000]) {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "inferint-profile-benchmark-"),
  );
  try {
    const store = new Store(root),
      chat = store.newChat("fixture", "fixture-model");
    chat.messages = Array.from({ length: count }, (_, i) => ({
      id: "m" + i,
      role: i % 2 ? "assistant" : "user",
      content: "x".repeat(1024),
      status: "complete",
    }));
    store.save();
    const fullBytes = fs.statSync(store.file).size,
      boot = Projection.bootstrap(store.state, chat.id),
      known = View.page(chat).messages.map((m) => ({
        id: m.id,
        revision: m._viewRevision,
      }));
    chat.messages.at(-1).content += " token";
    const patch = View.sync(chat, { known });
    assert.equal(patch.updates.length, 1);
    chat.composeDraft = {
      text: "Draft text",
      mode: "chat",
      revision: 1,
      sourceTools: false,
      imageMode: "describe",
    };
    store.saveDraft(chat);
    assert.equal(fs.statSync(store.file).size, fullBytes);
    results.push({
      messages: count,
      fullCheckpointBytes: fullBytes,
      portalBootstrapBytes: bytes(boot),
      portalInitialMessages: boot.chats[0].messages.length,
      singleChangedMessagePatchBytes: bytes(patch),
      changedMessages: patch.updates.length,
      draftWriteBytes: fs.statSync(path.join(root, "drafts", chat.id + ".json"))
        .size,
      fullCheckpointWrittenByDraft: false,
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
console.log(
  JSON.stringify(
    {
      fixture: "1024 ASCII characters per message; one chat; no model/network",
      measurements:
        "Serialized bytes and work counts; no wall-clock speed claim",
      results,
    },
    null,
    2,
  ),
);
