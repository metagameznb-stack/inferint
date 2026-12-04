"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
const C = require("../src/contracts/actions.cjs"),
  R = require("../src/remote/actions.cjs");
test("all exposed desktop actions have explicit versioned contracts and portal access is never inferred", () => {
  const source = fs.readFileSync(require.resolve("../src/preload.cjs"), "utf8"),
    body = source
      .slice(source.indexOf("const allowed = new Set(["))
      .split("]);")[0],
    names = [...body.matchAll(/['"]([^'"]+)['"]/g)].map((m) => m[1]);
  assert.deepEqual(new Set(names), new Set(C.desktopNames));
  for (const name of names) {
    const d = C.describe(name);
    assert.equal(d.payloadVersion, 1);
    assert.equal(d.resultVersion, 1);
    assert.equal(d.validation, "service-handler");
    assert.equal(R.permits(name), d.portal);
  }
  for (const name of [
    "project-new-admin-command",
    "voice-unreviewed-method",
    "web-run-system-command",
    "primary-select",
  ])
    assert.equal(R.permits(name), false);
  assert.throws(() => C.describe("unknown-action"), /Unknown/);
});
