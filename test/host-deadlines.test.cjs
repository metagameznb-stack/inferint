"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  { timeoutFor, MAX_RUN_MS } = require("../src/runtime/host-deadlines.cjs");
test("host checks and complex calls can use the approved remaining run budget", () => {
  for (const method of ["projectChecks", "capabilityCall", "chatTool"]) {
    assert.equal(
      timeoutFor({ method, waitBudgetMs: 30 * 60000 }),
      30 * 60000 + 15000,
    );
    assert.equal(timeoutFor({ method, waitBudgetMs: 1500 }), 16500);
    assert.throws(
      () => timeoutFor({ method, waitBudgetMs: MAX_RUN_MS + 1 }),
      /budget/,
    );
  }
  assert.equal(
    timeoutFor({ method: "resolve", waitBudgetMs: MAX_RUN_MS }),
    30000,
  );
  assert.equal(timeoutFor({ method: "chatTool" }), 600000);
});

test("slow CPU image sheets retain cancellation and explicit wait budgets", () => {
  const image = { method: "chatTool", args: { name: "cap_image_generate" } };
  assert.ok(timeoutFor(image) > 12 * 30 * 60000);
  assert.ok(timeoutFor(image) <= MAX_RUN_MS);
  assert.equal(timeoutFor({ ...image, waitBudgetMs: 1000 }), 16000);
  assert.equal(timeoutFor({ ...image, method: "capabilityCall" }), 600000);
  assert.equal(timeoutFor({ ...image, args: { name: "cap_image_generate_other" } }), 600000);
});
