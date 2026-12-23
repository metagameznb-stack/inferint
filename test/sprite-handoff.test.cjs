"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { Handoff, fits } = require("../src/sprite/handoff.cjs");
function fixture(t, overrides = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sprite-handoff-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let free = 2;
  const calls = [];
  const host = {
    quiesce: async () => calls.push("idle"),
    targets: async () => [
      { id: "one", name: "Main model" },
      { id: "two", name: "Other model" },
    ],
    capture: async (target) => ({
      ...target,
      before: { context: 8192 },
      checkpoints: [{ chatId: "chat", stateId: "saved" }],
    }),
    release: async (entry) => {
      const receipt = JSON.parse(
        fs.readFileSync(path.join(root, "sprite-display/handoff.json")),
      );
      assert.equal(receipt.released.at(-1).state, "release-pending");
      calls.push("release:" + entry.id);
      free += 4;
    },
    restore: async (entry, checkMemory) => {
      await checkMemory?.();
      calls.push("restore:" + entry.id);
      free -= 4;
    },
    finished: () => calls.push("finished"),
    ...overrides,
  };
  const options = {
    root,
    host,
    resources: async () => ({ ramAvailableBytes: free, devices: [] }),
    budget: () => ({ ramBytes: 9, vramBytes: 0 }),
    cleanupConfirmed: () => true,
  };
  return {
    root,
    calls,
    host,
    options,
    h: new Handoff(options),
    signal: new AbortController().signal,
    get free() {
      return free;
    },
  };
}
test("handoff saves release intent, measures after each release and restores in reverse order", async (t) => {
  const f = fixture(t);
  const result = await f.h.run(
    { jobId: "job", profile: {}, signal: f.signal },
    async () => {
      f.calls.push("generate-and-validate");
      return "valid-avatar";
    },
  );
  assert.equal(result, "valid-avatar");
  assert.deepEqual(f.calls, [
    "idle",
    "release:one",
    "release:two",
    "generate-and-validate",
    "restore:two",
    "restore:one",
    "finished",
  ]);
  assert.equal(f.free, 2);
  assert.equal(f.h.status().needsRecovery, false);
});
test("sufficient resources do not unload models and unknown GPU memory is not assumed free", async (t) => {
  const f = fixture(t);
  f.options.budget = () => ({ ramBytes: 1, vramBytes: 0 });
  const h = new Handoff(f.options);
  await h.run(
    { jobId: "job", profile: {}, signal: f.signal },
    async () => true,
  );
  assert.deepEqual(f.calls, ["idle", "finished"]);
  assert.equal(
    fits(
      { ramAvailableBytes: 100, devices: [{ id: "Vulkan0", freeBytes: null }] },
      { ramBytes: 1, vramBytes: 1, device: "Vulkan0" },
    ),
    false,
  );
});
test("generation failure and cancellation still restore models before returning", async (t) => {
  for (const cancel of [false, true]) {
    const f = fixture(t),
      controller = new AbortController();
    await assert.rejects(
      f.h.run(
        { jobId: "job", profile: {}, signal: controller.signal },
        async () => {
          if (cancel) controller.abort(Error("cancelled"));
          throw Error(cancel ? "cancelled" : "bad frame");
        },
      ),
      cancel ? /cancelled/ : /bad frame/,
    );
    assert.equal(f.free, 2);
    assert.ok(f.calls.includes("restore:one"));
    assert.equal(f.h.status().needsRecovery, false);
  }
});
test("uncertain generation exit prevents reloading models until explicit cleanup recovery", async (t) => {
  const f = fixture(t);
  let confirmed = false;
  f.options.cleanupConfirmed = () => confirmed;
  const h = new Handoff(f.options);
  await assert.rejects(
    h.run({ jobId: "job", profile: {}, signal: f.signal }, async () => true),
    /cleanup is unconfirmed/,
  );
  assert.equal(
    f.calls.some((x) => x.startsWith("restore")),
    false,
  );
  assert.equal(h.status().needsRecovery, true);
  confirmed = true;
  const restarted = new Handoff(f.options);
  await restarted.recover();
  assert.equal(restarted.status().needsRecovery, false);
  assert.equal(f.free, 2);
});
test("a failed restoration retains the receipt and retries only targets not restored", async (t) => {
  const f = fixture(t);
  let fail = true;
  const restore = f.host.restore;
  f.host.restore = async (e) => {
    if (e.id === "one" && fail) throw Error("server unavailable");
    await restore(e);
  };
  await assert.rejects(
    f.h.run({ jobId: "job", profile: {}, signal: f.signal }, async () => true),
    /restoration needs attention/,
  );
  assert.equal(f.h.status().needsRecovery, true);
  assert.equal(f.calls.filter((x) => x === "restore:two").length, 1);
  fail = false;
  await new Handoff(f.options).recover();
  assert.equal(f.calls.filter((x) => x === "restore:two").length, 1);
  assert.equal(f.free, 2);
});
test("unmanageable conflicts fail without attempting a model operation", async (t) => {
  const f = fixture(t, { targets: async () => [] });
  await assert.rejects(
    f.h.run({ jobId: "job", profile: {}, signal: f.signal }, async () =>
      assert.fail("must not generate"),
    ),
    /No more authorized models/,
  );
  assert.deepEqual(f.calls, ["idle", "finished"]);
});

test("unknown or impossible budgets refuse before evicting a model", async t => {
  for (const hardware of [
    {ramAvailableBytes:null}, {ramAvailableBytes:2,ramTotalBytes:8},
    {ramAvailableBytes:10,devices:[{id:"gpu",freeBytes:null}]},
    {ramAvailableBytes:10,devices:[{id:"gpu",freeBytes:4,totalBytes:5}]},
  ]) {
    const f=fixture(t);
    const h=new Handoff({...f.options,resources:async()=>hardware,
      budget:()=>({ramBytes:9,vramBytes:6,device:"gpu"})});
    await assert.rejects(h.run({jobId:"test",profile:{},signal:f.signal},async()=>assert.fail()),/unknown|capacity/);
    assert.deepEqual(f.calls,["idle","finished"]);
  }
});
test("retained specialist memory pauses restoration until capacity returns", async t => {
  const f=fixture(t);
  let retained=0;
  const options={...f.options,resources:async()=>({ramAvailableBytes:f.free-retained})};
  const h=new Handoff(options);
  await assert.rejects(h.run({jobId:"test",profile:{},signal:f.signal},async()=>{retained=8;}),/Free memory/);
  assert.equal(h.status().needsRecovery,true);
  assert.equal(f.free,10);
  retained=0;
  await new Handoff(options).recover();
  assert.equal(f.free,2);
});
