"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { problem } = require("../src/inference/setup-remote.cjs");
const core = require("../src/core.cjs");
test("certificate, rejection and reachability have separate recovery without raw errors", () => {
  for (const code of [
    "CERT_HAS_EXPIRED",
    "ERR_TLS_CERT_ALTNAME_INVALID",
    "DEPTH_ZERO_SELF_SIGNED_CERT",
    "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
    "SELF_SIGNED_CERT_IN_CHAIN",
  ]) {
    const result = problem(
      Object.assign(Error("sensitive"), { cause: { code } }),
    );
    assert.equal(result.problem, "certificate");
    assert(!result.message.includes("sensitive"));
  }
  for (const status of [401, 403]) {
    const result = problem(
      Error("HTTP " + status + " on /v1/models sensitive"),
    );
    assert.equal(result.problem, "key");
    assert(!result.message.includes("sensitive"));
  }
  assert.equal(problem(Error("fetch failed")).problem, "address");
});
test("an inference error echoing the bearer credential cannot reach diagnostics", async (t) => {
  const key = "synthetic-credential";
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ error: { message: "Rejected " + key } }, { status: 401 }),
  );
  await assert.rejects(
    core.complete(
      {
        base: "https://example.invalid",
        model: "fixture",
        kind: "openai-compatible",
      },
      key,
      [{ role: "user", content: "hello" }],
    ),
    (e) => !e.message.includes(key) && /API key|HTTP 401/.test(e.message),
  );
});
