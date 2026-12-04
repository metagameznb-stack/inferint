"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { Care } = require("../src/availability/care.cjs");
function fixture(t, work) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-care-"));
  let now = 100000,
    busy = false;
  const c = new Care({
    root,
    work: work || (async () => ({ checked: true })),
    now: () => now,
    isBusy: () => busy,
  });
  t.after(async () => {
    await c.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  return { c, root, advance: (n) => (now += n), busy: (v) => (busy = v) };
}
test("maintenance and repair are opt-in, revisioned, idle-only and coalesce missed intervals", async (t) => {
  const calls = [],
    f = fixture(t, async (k) => {
      calls.push(k);
      return { checked: true };
    });
  await f.c.tick();
  assert.equal(calls.length, 0);
  f.c.configure({
    kind: "maintenance",
    enabled: true,
    intervalMinutes: 5,
    expectedRevision: 1,
  });
  assert.throws(
    () =>
      f.c.configure({
        kind: "repair",
        enabled: true,
        intervalMinutes: 5,
        expectedRevision: 1,
      }),
    /changed/,
  );
  f.advance(86400000);
  f.busy(true);
  await f.c.tick();
  assert.equal(calls.length, 0);
  f.busy(false);
  f.advance(61000);
  await f.c.tick();
  await f.c.tick();
  assert.deepEqual(calls, ["maintenance"]);
  assert.equal(f.c.status().jobs.maintenance.history.length, 1);
});
test("care retains history and an interrupted claim without replaying unknown actions", async (t) => {
  const f = fixture(t);
  f.c.configure({
    kind: "repair",
    enabled: true,
    intervalMinutes: 5,
    expectedRevision: 1,
  });
  f.c.state.jobs.repair.active = { at: 1 };
  f.c.save();
  const other = new Care({
    root: f.root,
    work: async () => {
      throw Error("Should not run before due");
    },
  });
  t.after(() => other.close());
  assert.equal(other.status().jobs.repair.lastRun.state, "interrupted");
  assert.equal(other.status().jobs.repair.active, undefined);
  assert.equal(other.status().jobs.repair.enabled, true);
});
test("disabling care cancels cooperative work and never resets user-selected schedule", async (t) => {
  let entered;
  const ready = new Promise((r) => (entered = r)),
    f = fixture(t, async (_, { signal }) => {
      entered();
      await new Promise((_, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        }),
      );
    });
  f.c.configure({
    kind: "maintenance",
    enabled: true,
    intervalMinutes: 5,
    expectedRevision: 1,
  });
  f.advance(300001);
  const job = f.c.tick();
  await ready;
  f.c.configure({
    kind: "maintenance",
    enabled: false,
    intervalMinutes: 10,
    expectedRevision: 2,
  });
  await job;
  const j = f.c.status().jobs.maintenance;
  assert.equal(j.enabled, false);
  assert.equal(j.intervalMinutes, 10);
  assert.equal(j.lastRun.state, "cancelled");
});
test("care rejects arbitrary recipes and preserves corrupt schedules for inspection", (t) => {
  const f = fixture(t);
  assert.throws(
    () =>
      f.c.configure({
        kind: "shell",
        enabled: true,
        intervalMinutes: 5,
        expectedRevision: 1,
      }),
    /Choose/,
  );
  fs.mkdirSync(path.dirname(f.c.file), { recursive: true });
  fs.writeFileSync(f.c.file, "broken");
  assert.throws(() => new Care({ root: f.root, work: () => {} }));
  assert.equal(fs.readFileSync(f.c.file, "utf8"), "broken");
});
