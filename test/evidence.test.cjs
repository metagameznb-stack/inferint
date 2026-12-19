"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict");
const E = require("../src/inference/evidence.cjs"),
  S = require("../src/inference/settings-discovery.cjs");

const model = "fixture",
  base = "http://127.0.0.1:1234";
const connection = (extra) => ({
  id: "c",
  base,
  kind: "openai-compatible",
  protocol: "openai",
  version: "fixture-1",
  checked: "2026-12-19T00:00:00.000Z",
  models: [{ id: model, metadata: null, loaded: null, context: null }],
  context: null,
  native: {},
  ...extra,
});

test("the C1 vocabulary is exactly three origins and six statuses", () => {
  assert.deepEqual(E.ORIGINS, ["server", "model", "harness"]);
  assert.deepEqual(E.STATUSES, [
    "verified",
    "reported",
    "inferred",
    "unknown",
    "unsupported",
    "restricted",
  ]);
  assert.ok(Object.isFrozen(E.ORIGINS));
  assert.ok(Object.isFrozen(E.STATUSES));
  assert.ok(Object.isFrozen(E.MEANINGS));
});

test("facts require a known origin, source, timestamp and status", () => {
  const at = "2026-12-19T00:00:00.000Z";
  const f = E.fact({
    origin: "server",
    source: "/props",
    status: "reported",
    value: 8,
    at,
  });
  assert.deepEqual(f, {
    origin: "server",
    source: "/props",
    status: "reported",
    value: 8,
    at,
  });
  assert.throws(
    () => E.fact({ origin: "client", source: "x", status: "reported", at }),
    /origin/i,
  );
  assert.throws(
    () => E.fact({ origin: "server", source: "x", status: "guessed", at }),
    /status/i,
  );
  assert.throws(
    () => E.fact({ origin: "server", status: "reported", at }),
    /source/i,
  );
  assert.throws(
    () => E.fact({ origin: "server", source: "x", status: "reported" }),
    /timestamp/i,
  );
  assert.throws(
    () =>
      E.fact({ origin: "server", source: "x", status: "reported", at: "nope" }),
    /timestamp/i,
  );
});

test("timeouts, cancellations and deadlines stay unknown; completed probes verify", () => {
  assert.equal(E.probeStatus({ timedOut: true, completed: true }), "unknown");
  assert.equal(E.probeStatus({ aborted: true }), "unknown");
  assert.equal(E.probeStatus({ cancelled: true, completed: true }), "unknown");
  assert.equal(E.probeStatus({ deadline: true }), "unknown");
  assert.equal(E.probeStatus({}), "unknown");
  assert.equal(E.probeStatus({ completed: true }), "verified");
  assert.equal(E.probeStatus({ denied: true, completed: true }), "restricted");
  assert.equal(E.probeStatus({ unsupported: true }), "unsupported");
  assert.equal(E.probeStatus({ inferred: true }), "inferred");
});

test("every discovery meaning maps to a legal origin and status; unknown fails closed", () => {
  for (const row of Object.values(E.MEANINGS)) {
    assert.ok(E.ORIGINS.includes(row.origin));
    assert.ok(E.STATUSES.includes(row.status));
  }
  assert.throws(() => E.forMeaning("bogus"), /Unknown evidence meaning/);
});

test("discovery emits C1 facts: harness requests verify, model metadata is model-origin, launch profiles are harness-origin", () => {
  const c = connection({
    models: [
      { id: model, metadata: { n_ctx_train: 40960 }, loaded: null, context: null },
    ],
  });
  const snap = S.discover(c, model, {
    generation: { num_ctx: 8192 },
    launch: { args: ["--ctx-size", "4096"] },
  });
  assert.equal(snap.checkedAt, "2026-12-19T00:00:00.000Z");
  let seen = 0;
  for (const f of snap.features)
    for (const e of f.evidence) {
      seen++;
      assert.ok(E.ORIGINS.includes(e.origin), f.id + " " + e.source);
      assert.ok(E.STATUSES.includes(e.status), f.id + " " + e.source);
      assert.equal(typeof e.at, "string");
      assert.ok(!Number.isNaN(Date.parse(e.at)), f.id + " " + e.at);
      assert.equal(e.at, snap.checkedAt);
      if (e.meaning === "inferint-request") {
        assert.equal(e.origin, "harness");
        assert.equal(e.status, "verified");
      }
      if (e.meaning === "model-metadata") {
        assert.equal(e.origin, "model");
        assert.equal(e.status, "reported");
      }
      if (e.source.startsWith("Saved launch profile")) {
        assert.equal(e.origin, "harness");
      }
    }
  assert.ok(seen > 0);
  const native = snap.features.find((f) => f.id === "context.native_max");
  assert.ok(
    native?.evidence.some((e) => e.value === 40960 && e.origin === "model"),
  );
  const size = snap.features.find((f) => f.id === "context.size");
  assert.ok(
    size?.evidence.some(
      (e) => e.meaning === "inferint-request" && e.status === "verified",
    ),
  );
  assert.ok(
    size?.evidence.some(
      (e) => e.source === "Saved launch profile --ctx-size" && e.origin === "harness",
    ),
  );
});
