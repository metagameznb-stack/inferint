"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const {
  definitions,
  build,
  check,
} = require("../scripts/parity/alpha-inventory.cjs");
const saved = require("../resources/parity/alpha-inventory.json");
const defs = definitions();
test("G1 tracks both platforms across the parity ledger, onboarding, backlog and feature sources", () => {
  const counts = check(saved, defs);
  assert.equal(counts.workflow, 14);
  assert.equal(counts["windows-check"], 18);
  assert(counts["linux-check"] >= 8);
  assert(
    counts.ticket >= 82 && counts["first-run"] >= 8 && counts.feature >= 100,
  );
  assert(counts.controls >= 138 && counts.panels >= 25 && counts.fields >= 33);
  for (const id of [
    "setup-local",
    "setup-discovery",
    "setup-remote",
    "O9",
    "R14",
    "Q3",
  ])
    assert(defs.some((d) => d.id === id));
});
test("missing coverage, duplicate IDs, invalid results and unsupported passes fail validation", () => {
  for (const change of [
    (x) => x.rows.pop(),
    (x) => x.rows.push(x.rows[0]),
    (x) => delete x.rows[0].linux,
    (x) => (x.rows[0].windows.result = "maybe"),
    (x) => (x.rows[0].linux = { result: "pass", evidence: [] }),
    (x) => (x.rows[0].windows.evidence = ["../escape"]),
  ]) {
    const data = structuredClone(saved);
    change(data);
    assert.throws(() => check(data, defs));
  }
});
test("refresh starts unknown, separates platforms and preserves recorded evidence", () => {
  const data = build(defs.slice(0, 1)),
    row = data.rows[0];
  assert.deepEqual(row.windows, { result: "unknown", evidence: [] });
  row.windows.result = "blocked";
  row.windows.evidence.push("docs/PARITY_P3.md");
  assert.deepEqual(row.linux, { result: "unknown", evidence: [] });
  const next = build(defs, data);
  check(next, defs);
  assert.deepEqual(next.rows[0], row);
  assert.throws(() => build([], data));
  assert.throws(() => build([{ ...defs[0], description: "changed" }], data));
});
