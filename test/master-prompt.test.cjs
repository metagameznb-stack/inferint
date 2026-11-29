"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { Store } = require("../src/core.cjs");
const M = require("../src/master-prompt.cjs");
const { BASE, basePrompt, systemPrompt } = require("../src/prompts.cjs");
const { SessionService } = require("../src/sessions/service.cjs");
function fixture(t) {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "inferint-master-prompt-"),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(root);
  store.save();
  let busy = false,
    changes = 0,
    time = Date.parse("2026-11-29T18:00:00Z");
  const service = new M.MasterPrompt({
    store,
    busy: () => busy,
    onChanged: () => changes++,
    now: () => time,
  });
  const save = (text, note = "") =>
    service.apply(
      service.prepare({
        expectedRevision: service.status().revision,
        text,
        note,
      }).token,
    );
  return {
    root,
    store,
    service,
    save,
    busy: (value) => (busy = value),
    expire: () => (time += 300001),
    changes: () => changes,
  };
}
test("default and prepared prompts do not mutate active settings or collect unrelated hardware", (t) => {
  const f = fixture(t),
    before = fs.readFileSync(f.store.file, "utf8");
  assert.equal(f.service.status().effective, BASE);
  const preview = f.service.prepare({
    expectedRevision: "built-in",
    text: "Use Canadian spelling.",
  });
  assert.match(preview.effective, /Use Canadian spelling/);
  assert.equal(f.service.status().text, "");
  assert.equal(fs.readFileSync(f.store.file, "utf8"), before);
  assert.equal(f.changes(), 0);
  const value = M.append(null, { text: "Be concise." });
  assert.match(
    systemPrompt("Hello", {
      masterPrompt: value,
      platform: () => assert.fail("Unrelated hardware collected"),
    }),
    /Be concise/,
  );
  assert.equal(systemPrompt("Hello"), BASE);
});
test("save normalizes line endings, survives Store reload and records provenance without exporting history", (t) => {
  const f = fixture(t),
    result = f.save(
      "Use Canadian spelling.\r\nPrefer metric units.",
      "Team defaults",
    );
  assert.equal(result.text, "Use Canadian spelling.\nPrefer metric units.");
  assert.equal(f.changes(), 1);
  const fresh = new Store(f.root),
    active = M.current(fresh.state.masterPrompt);
  assert.equal(active.revision, result.revision);
  assert.equal(active.sha256, M.hash(result.text));
  assert.equal(result.history[0].note, "Team defaults");
  assert.equal(result.history[0].text, undefined);
  assert.deepEqual(M.portable(fresh.state.masterPrompt), {
    schema: "inferint.master-prompt-profile/1",
    text: result.text,
    sha256: active.sha256,
  });
});
test("loading history is read-only; rollback and defaults append versions instead of deleting history", (t) => {
  const f = fixture(t),
    first = f.save("First instructions");
  f.save("Second instructions");
  const before = JSON.stringify(f.store.state.masterPrompt),
    selected = f.service.version(first.revision);
  assert.equal(selected.text, "First instructions");
  assert.equal(JSON.stringify(f.store.state.masterPrompt), before);
  const rollback = f.service.apply(
    f.service.prepare({
      expectedRevision: f.service.status().revision,
      restoreVersion: first.revision,
    }).token,
  );
  assert.equal(rollback.text, first.text);
  assert.notEqual(rollback.revision, first.revision);
  assert.equal(rollback.history[0].restoredFrom, first.revision);
  assert.equal(rollback.history.length, 3);
  const defaults = f.service.apply(
    f.service.prepare({
      expectedRevision: rollback.revision,
      restoreVersion: "built-in",
    }).token,
  );
  assert.equal(defaults.effective, BASE);
  assert.equal(defaults.history.length, 4);
  assert.equal(defaults.history[0].restoredFrom, "built-in");
});
test("stale saves, expired reviews and work that starts after review cannot change settings", (t) => {
  const f = fixture(t);
  assert.throws(
    () => f.service.prepare({ expectedRevision: "wrong", text: "x" }),
    /changed elsewhere/,
  );
  let p = f.service.prepare({ expectedRevision: "built-in", text: "x" });
  f.expire();
  assert.throws(() => f.service.apply(p.token), /expired/);
  p = f.service.prepare({ expectedRevision: "built-in", text: "x" });
  f.busy(true);
  assert.throws(() => f.service.apply(p.token), /active work/);
  assert.throws(() => f.save("x"), /active work/);
  f.busy(false);
  f.store.state.masterPrompt = M.append(null, { text: "Changed externally" });
  assert.throws(() => f.service.apply(p.token), /changed or expired/);
  assert.equal(f.service.status().text, "Changed externally");
});
test("failed persistence retains the previous prompt and does not invalidate caches or reuse the ticket", (t) => {
  const f = fixture(t);
  f.save("Keep this");
  const before = JSON.stringify(f.store.state.masterPrompt),
    changes = f.changes();
  const p = f.service.prepare({
    expectedRevision: f.service.status().revision,
    text: "Unsaved",
  });
  f.store.save = () => {
    throw Error("fixture disk full");
  };
  assert.throws(() => f.service.apply(p.token), /disk full/);
  assert.equal(JSON.stringify(f.store.state.masterPrompt), before);
  assert.equal(f.changes(), changes);
  assert.throws(() => f.service.apply(p.token), /expired/);
});
test("prompt boundaries and history integrity reject malformed, oversized and tampered data", (t) => {
  const f = fixture(t),
    saved = f.save("Keep this");
  for (const text of ["x".repeat(16001), "bad\0text", 42, null])
    assert.throws(() => f.save(text));
  assert.throws(() => f.save("x", "x".repeat(201)));
  assert.throws(() => f.save("x", "bad\nnote"));
  const original = f.store.state.masterPrompt;
  for (const mutate of [
    (v) => (v.versions[0].text = "tampered"),
    (v) => (v.activeVersion = "wrong"),
    (v) => (v.versions[0].command = "execute"),
    (v) => (v.versions[0].restoredFrom = saved.revision),
  ]) {
    const value = structuredClone(original);
    mutate(value);
    assert.throws(() => M.validate(value));
  }
  assert.throws(() =>
    M.validatePortable({ ...M.portable(original), sha256: "0".repeat(64) }),
  );
  assert.throws(() =>
    M.validatePortable({ ...M.portable(original), command: "execute" }),
  );
});
test("history limits never silently drop old versions", () => {
  let value;
  for (let i = 0; i < 100; i++)
    value = M.append(value, { text: "Version " + i });
  const before = JSON.stringify(value);
  assert.throws(() => M.append(value, { text: "Too many" }), /limits/);
  assert.equal(JSON.stringify(value), before);
  let large;
  let rejected = false;
  for (let i = 0; i < 100; i++) {
    try {
      large = M.append(large, { text: "💡".repeat(8000) });
    } catch (e) {
      assert.match(e.message, /limits/);
      rejected = true;
      break;
    }
  }
  assert.equal(rejected, true);
  assert.ok(large.versions.length < 100);
  assert.doesNotThrow(() => M.validate(large));
});
test("hardware-aware prompts retain standing instructions and measured facts without altering defaults", () => {
  const masterPrompt = M.append(null, { text: "Prefer brief answers." });
  const result = systemPrompt("What GPU settings should I use?", {
    masterPrompt,
    platform: () => ({ cores: 8, memory: { total: 32 * 1024 ** 3 } }),
    runner: { kind: "llama.cpp", context: 8192 },
  });
  assert.ok(result.startsWith(basePrompt(masterPrompt)));
  assert.match(result, /"logicalThreadCount":8/);
  assert.match(result, /"contextTokens":8192/);
  assert.equal(basePrompt(null), BASE);
});
test("checkpoints record master instructions and warn on drift without restoring global settings", async (t) => {
  const f = fixture(t);
  f.save("Initial instructions");
  const chat = f.store.newChat("fixture", "fixture");
  chat.messages = [
    { role: "user", content: "Hello", status: "complete" },
    { role: "assistant", content: "Hi", status: "complete" },
  ];
  const resolve = async () => ({
    connection: {
      base: "http://127.0.0.1:9999",
      kind: "generic",
      model: "fixture",
      models: [{ id: "fixture" }],
      context: 8192,
    },
    system: basePrompt(f.store.state.masterPrompt),
    masterPrompt: M.current(f.store.state.masterPrompt),
    tools: [],
    generation: {},
  });
  const native = {
    compatible: async () => ({
      status: "unavailable",
      reason: "No native cache",
    }),
  };
  const service = new SessionService({ store: f.store, resolve, native });
  const saved = await service.save({ chatId: chat.id }),
    checkpoint = service.read(chat.id, saved.id);
  assert.equal(
    checkpoint.configuration.masterPrompt.text,
    "Initial instructions",
  );
  f.save("Current instructions");
  const before = JSON.stringify(f.store.state.masterPrompt);
  assert.ok(
    (
      await service.preview({ chatId: chat.id, stateId: saved.id })
    ).warnings.some((s) => /Standing instructions changed/.test(s)),
  );
  await service.restore({ chatId: chat.id, stateId: saved.id });
  assert.equal(JSON.stringify(f.store.state.masterPrompt), before);
});
