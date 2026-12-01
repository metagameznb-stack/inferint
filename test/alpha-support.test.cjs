"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  R = require("../src/runner-adapters.cjs"),
  S = require("../scripts/alpha-support.cjs");
test("published alpha matrix covers every shipped server and preserves conditional support", () => {
  const m = S.inventory();
  assert.deepEqual(
    m.rows
      .filter((r) => r.server !== "OpenAI / Anthropic compatible")
      .map((r) => r.server),
    Object.keys(R.CATALOG).sort(),
  );
  assert.equal(m.capabilities.length, 53);
  assert.ok(
    m.rows.every(
      (r) =>
        r.effectVerification.includes("setting") ||
        r.effectVerification.includes("effects"),
    ),
  );
  for (const id of ["mlx-lm", "lmdeploy"])
    assert.equal(
      m.rows.find((r) => r.server === id).discovery,
      "explicit adapter selection",
    );
  assert.match(S.markdown(m), /no application implied/);
  assert.match(S.markdown(m), /MTP/);
});
