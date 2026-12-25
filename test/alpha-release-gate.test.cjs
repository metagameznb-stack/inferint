"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { evaluateRelease } = require("../scripts/parity/contract.cjs");
const { build } = require("../scripts/parity/alpha-inventory.cjs");
const hashes = { windows: "a".repeat(64), linux: "b".repeat(64) };
const defs = [{ id: "sample" }, { id: "another" }];
function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-g2-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const inventory = build(defs);
  function write(platform, changes = {}, file = platform + ".json") {
    fs.writeFileSync(
      path.join(root, file),
      JSON.stringify({
        schema: "inferint.alpha-receipt/1",
        platform,
        packageSha256: hashes[platform],
        results: { sample: "pass", another: "pass" },
        ...changes,
      }),
    );
  }
  for (const platform of Object.keys(hashes)) {
    write(platform);
    for (const row of inventory.rows)
      row[platform] = { result: "pass", evidence: [platform + ".json"] };
  }
  return {
    inventory,
    write,
    run: (candidate = hashes, options = {}) =>
      evaluateRelease(inventory, defs, candidate, { root, ...options }),
  };
}
test("Linux-first qualification requires every result on Linux", (t) => {
  const { run, inventory } = fixture(t);
  assert.deepEqual(run(), {
    inventoryValid: true,
    releaseEvaluated: true,
    parityComplete: true,
    required: 2,
    passed: 2,
    blockers: [],
    platforms: ["linux"],
    deferred: ["windows"],
  });
  assert.throws(() => run({ windows: hashes.windows, linux: "bad" }), /SHA-256/);
  inventory.rows.pop();
  assert.throws(() => run(), /out of date/);
});
test("explicit both-platform parity still evaluates Windows when it is qualified", (t) => {
  const { run } = fixture(t);
  const report = run(undefined, { platforms: ["windows", "linux"] });
  assert.equal(report.required, 4);
  assert.equal(report.parityComplete, true);
  assert.deepEqual(report.platforms, ["windows", "linux"]);
  assert.deepEqual(report.deferred, []);
});
for (const status of ["unknown", "skipped", "blocked", "fail"])
  test(status + " on either client blocks a valid inventory", (t) => {
    const { run, inventory } = fixture(t);
    inventory.rows[0].linux.result = status;
    const report = run();
    assert.equal(report.inventoryValid, true);
    assert.equal(report.parityComplete, false);
    assert.deepEqual(report.blockers, [
      { id: "sample", platform: "linux", reason: status },
    ]);
  });
test("missing file or empty evidence fails closed", (t) => {
  const { run, inventory } = fixture(t);
  inventory.rows[0].linux.evidence = [];
  assert.throws(() => run(), /Missing evidence/);
  inventory.rows[0].linux.evidence = ["absent.json"];
  assert.throws(() => run(), /ENOENT/);
});
test("a pass must match the build, OS, row and recorded outcome", (t) => {
  const { run, write } = fixture(t);
  for (const changes of [
    { packageSha256: hashes.windows },
    { platform: "windows" },
    { schema: "legacy" },
    { results: {} },
    { results: { sample: "fail", another: "pass" } },
  ]) {
    write("linux", changes);
    assert.equal(run().parityComplete, false);
  }
});
test("a current failure cannot hide behind an earlier pass", (t) => {
  const { run, write, inventory } = fixture(t);
  write("linux", { results: { sample: "skipped" } }, "second.json");
  inventory.rows[0].linux.evidence.push("second.json");
  assert.equal(run().parityComplete, false);
});
