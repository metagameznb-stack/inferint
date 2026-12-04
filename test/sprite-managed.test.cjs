"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  net = require("node:net");
const { createHost } = require("../src/sprite/host.cjs");
async function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sprite-managed-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const listener = net.createServer();
  await new Promise((r) => listener.listen(0, "127.0.0.1", r));
  const port = listener.address().port;
  await new Promise((r) => listener.close(r));
  const command = path.join(root, "fixture.exe");
  fs.writeFileSync(command, "ordinary nonexecutable test bytes");
  const profile = {
    id: "owned",
    base: "http://127.0.0.1:" + port,
    command,
    args: [],
    runnerKind: "vllm",
    desiredRunning: true,
  };
  const managed = new Map([
      [
        profile.id,
        { child: { pid: 42, exitCode: null, signalCode: null }, owned: true },
      ],
    ]),
    calls = [];
  const store = {
    state: {
      connections: [{ id: "c", base: profile.base }],
      chats: [
        {
          id: "chat",
          model: "model",
          connectionId: "c",
          messages: [{ role: "tool", content: "saved result" }],
        },
      ],
      profiles: [profile],
      runnerControls: {},
    },
    save() {},
    audit() {},
  };
  const control = {
    locks: new Set(),
    drivers: {},
    inspect: async () => ({ kind: "vllm", models: [{ id: "model" }] }),
  };
  const sessions = {
    routes: new Map(),
    save: async () => ({ id: "checkpoint", native: { status: "unavailable" } }),
    restore: async (p) => {
      assert.deepEqual(p, { chatId: "chat", useCache: false });
      calls.push("history ready");
    },
  };
  const host = createHost({
    store,
    control,
    sessions,
    controllers: new Map(),
    bridge: () => null,
    managed: () => managed,
    owned: async (entry) => entry.owned,
    stopManaged: async () => {
      calls.push("stop owned");
      profile.desiredRunning = false;
      managed.delete(profile.id);
    },
    startManaged: async (p) => {
      assert.equal(p.command, command);
      calls.push("start unchanged");
      managed.set(p.id, {
        child: { pid: 43, exitCode: null, signalCode: null },
        owned: true,
      });
    },
  });
  return { host, profile, managed, command, calls, store };
}
test("owned server handoff restores unchanged launch and history, preserving desired startup state", async (t) => {
  const f = await fixture(t),
    [target] = await f.host.targets(),
    entry = await f.host.capture(target);
  await f.host.release(entry);
  assert.equal(f.managed.size, 0);
  await f.host.restore(entry);
  assert.equal(f.profile.desiredRunning, true);
  assert.deepEqual(f.calls, ["stop owned", "start unchanged", "history ready"]);
  assert.equal(f.store.state.chats[0].messages[0].content, "saved result");
});
test("ownership, executable and launch changes prevent unsafe managed handoff or restart", async (t) => {
  const f = await fixture(t),
    [target] = await f.host.targets(),
    entry = await f.host.capture(target);
  f.managed.get("owned").owned = false;
  await assert.rejects(f.host.release(entry), /process changed/);
  assert.deepEqual(f.calls, []);
  f.managed.get("owned").owned = true;
  await f.host.release(entry);
  fs.writeFileSync(f.command, "changed test bytes");
  await assert.rejects(
    f.host.restore(entry),
    /executable or configuration changed/,
  );
  assert.deepEqual(f.calls, ["stop owned"]);
});
