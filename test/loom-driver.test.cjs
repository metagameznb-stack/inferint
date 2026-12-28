"use strict";
const { test } = require("node:test"), assert = require("node:assert/strict");
const { detectArgs, rewriteArgs, writeLoomFlag, heldRequestsFromStatus, createDrivers } = require("../src/control/loom-driver.cjs");
const { createOwnedProcess } = require("../src/control/owned-process.cjs");

// Mirrors the production lifeline launch (tessera-loom.service.staged).
const LOOM_ARGV = [
  "/home/zaibatsu/loom-venv/bin/loom-serve",
  "--model=/home/zaibatsu/models/ciru-masterclass/model.json",
  "--preset=vision-mtp-1m-c8",
  "--device=amdgpu://?completion_spin_ns=4294967295",
  "--pool_backing=elastic",
  "--memory_bytes=72gib",
  "--listen=127.0.0.1:8084",
  "--heartbeat_ms=1000",
];

test("detect reads loom-serve launch flags in --flag=value form", () => {
  const d = detectArgs(LOOM_ARGV);
  assert.equal(d.model, "/home/zaibatsu/models/ciru-masterclass/model.json");
  assert.equal(d.preset, "vision-mtp-1m-c8");
  assert.equal(d.device, "amdgpu://?completion_spin_ns=4294967295");
  assert.equal(d.pool_backing, "elastic");
  assert.equal(d.memory_bytes, "72gib");
  assert.equal(d.listen, "127.0.0.1:8084");
  assert.equal(d.heartbeat_ms, 1000);
});

test("detect reads loom-serve flags in --flag value form and leaves absent flags unknown", () => {
  const d = detectArgs(["loom-serve", "--model", "/m/model.json", "--memory_bytes", "8gib"]);
  assert.equal(d.model, "/m/model.json");
  assert.equal(d.memory_bytes, "8gib");
  assert.equal(d.preset, null);
  assert.equal(d.pool_backing, null);
  assert.equal(d.heartbeat_ms, null);
});

test("rewrite stages loom flags in = form and preserves every other flag", () => {
  const out = rewriteArgs(LOOM_ARGV, { memory_bytes: "48gib", pool_backing: "fixed" });
  const d = detectArgs(out);
  assert.equal(d.memory_bytes, "48gib");
  assert.equal(d.pool_backing, "fixed");
  // untouched flags survive
  assert.equal(d.model, "/home/zaibatsu/models/ciru-masterclass/model.json");
  assert.equal(d.preset, "vision-mtp-1m-c8");
  assert.equal(d.listen, "127.0.0.1:8084");
  // no duplicated flags after rewrite
  assert.equal(out.filter((a) => a.startsWith("--memory_bytes")).length, 1);
  assert.equal(out.filter((a) => a.startsWith("--pool_backing")).length, 1);
});

test("rewrite rejects malformed loom values before mutating", () => {
  assert.throws(() => rewriteArgs(LOOM_ARGV, { memory_bytes: "lots" }), /size token/);
  assert.throws(() => rewriteArgs(LOOM_ARGV, { memory_bytes: "" }), /size token/);
  assert.throws(() => rewriteArgs(LOOM_ARGV, { preset: "   " }), /non-empty/);
  assert.throws(() => rewriteArgs(LOOM_ARGV, { pool_backing: "squishy" }), /fixed, elastic/);
});

test("writeLoomFlag replaces prior occurrences without duplicating", () => {
  const out = writeLoomFlag(["a", "--preset=x", "b", "--preset=y"], "--preset", "z");
  assert.deepEqual(out, ["a", "b", "--preset=z"]);
});

test("heldRequestsFromStatus reads server.held_requests and stays null when absent", () => {
  assert.equal(heldRequestsFromStatus({ server: { held_requests: 0 } }), 0);
  assert.equal(heldRequestsFromStatus({ server: { held_requests: 3 } }), 3);
  assert.equal(heldRequestsFromStatus({ server: {} }), null);
  assert.equal(heldRequestsFromStatus({}), null);
  assert.equal(heldRequestsFromStatus(null), null);
});

test("loom drain gates on /v1/status readiness AND server.held_requests idle gauge", async () => {
  const baseCtx = { platform: { platform: "linux" }, store: { root: "/tmp", save() {} } };
  const status = (held) => ({ object: "list", data: [], server: held == null ? {} : { held_requests: held } });
  const idleOf = (s) => async () => heldRequestsFromStatus(s);

  // ready + idle (held_requests=0) -> resolves
  let calls = 0;
  const owned = createOwnedProcess({ ...baseCtx, get: async () => { calls++; return status(0); } });
  const ok = await owned.drainGate({ readyPath: "http://127.0.0.1:8084/v1/status", idleProbe: idleOf(status(0)), timeout: 5000, pollMs: 5 });
  assert.equal(ok, true);
  assert.ok(calls >= 1);

  // ready + busy (held_requests>0) -> times out
  const owned2 = createOwnedProcess({ ...baseCtx, get: async () => status(2) });
  await assert.rejects(
    () => owned2.drainGate({ readyPath: "http://x/v1/status", idleProbe: idleOf(status(2)), timeout: 60, pollMs: 5 }),
    /Drain timed out/
  );

  // ready + unknown (no held_requests) -> times out (never assumes idle)
  const owned3 = createOwnedProcess({ ...baseCtx, get: async () => status(null) });
  await assert.rejects(
    () => owned3.drainGate({ readyPath: "http://x/v1/status", idleProbe: idleOf(status(null)), timeout: 60, pollMs: 5 }),
    /Drain timed out/
  );
});

function loomPlatform(args, exe = "/home/zaibatsu/loom-venv/bin/loom-serve", pid = 4242) {
  return {
    platform: "linux",
    processAt: async () => ({
      pid: { value: pid }, startedAt: { value: "t0" },
      executable: { value: exe }, arguments: { value: args },
    }),
  };
}

const STATUS_OK = { object: "list", data: [{ id: "Qwen4-35B-A3B-Ciru-MASTERCLASS", context_length: 1048576, loom: { registration: "ready" } }] };

test("driver detects current flags from the live process argv and verifies readback", async () => {
  const store = { root: "/tmp", save() {} };
  let currentArgs = LOOM_ARGV.slice();
  const platform = {
    platform: "linux",
    processAt: async () => ({
      pid: { value: 4242 }, startedAt: { value: "t0" },
      executable: { value: "/home/zaibatsu/loom-venv/bin/loom-serve" }, arguments: { value: currentArgs },
    }),
  };
  const get = async (url) => (url.endsWith("/v1/status") ? STATUS_OK : { ok: true });
  const drivers = createDrivers({ store, inspect: async () => ({}), get, platform, audit: () => {} });
  const d = drivers.loom;
  const c = { base: "http://127.0.0.1:8084", kind: "loom", models: [{ id: "Qwen4-35B-A3B-Ciru-MASTERCLASS" }], version: "0.3.0" };
  const authority = await d.authorize(c);
  const b = { id: "x", base: c.base, model: "Qwen4-35B-A3B-Ciru-MASTERCLASS", authority };
  const before = await d.read(c, b);
  assert.equal(before.values.memory_bytes, "72gib");
  assert.equal(before.values.preset, "vision-mtp-1m-c8");
  assert.equal(before.values.pool_backing, "elastic");
  assert.equal(before.context, 1048576);
  assert.equal(before.registration, "ready");
  assert.equal(before.recipe.pid, 4242);

  // stage a change: argv rewrite + relaunch path exercised by replacing the processAt
  // effect (new argv on the same endpoint after "relaunch"). Drain is readiness-gated and
  // resolved separately above; here we verify the staged argv readback.
  const staged = rewriteArgs(before.recipe.args, { memory_bytes: "48gib" });
  assert.equal(detectArgs(staged).memory_bytes, "48gib");
  currentArgs = staged;
  b.authority.recipe = { ...b.authority.recipe, args: staged };
  const after = await d.read(c, b);
  assert.equal(after.values.memory_bytes, "48gib");
  assert.equal(after.values.preset, "vision-mtp-1m-c8");
});

test("driver refuses non-loom-serve executables and redacted-credential launches", async () => {
  const store = { root: "/tmp", save() {} };
  const platform = {
    platform: "linux",
    processAt: async () => ({
      pid: { value: 1 }, startedAt: { value: "t" },
      executable: { value: "/usr/bin/ollama" }, arguments: { value: ["serve"] },
    }),
  };
  const drivers = createDrivers({ store, inspect: async () => ({}), get: async () => ({}), platform, audit: () => {} });
  // Shared owned-process machinery rejects a non-loom-serve executable with the generic
  // identity gate (same as the generic driver); the redacted-credential gate is loom-agnostic.
  await assert.rejects(() => drivers.loom.authorize({ base: "http://127.0.0.1:8084" }), /process-managed/);

  const redacted = {
    platform: "linux",
    processAt: async () => ({
      pid: { value: 1 }, startedAt: { value: "t" },
      executable: { value: "/home/zaibatsu/loom-venv/bin/loom-serve" }, arguments: { value: ["--model", "m", "--api-key", "[REDACTED]"] },
    }),
  };
  const d2 = createDrivers({ store, inspect: async () => ({}), get: async () => ({}), platform: redacted, audit: () => {} }).loom;
  await assert.rejects(() => d2.authorize({ base: "http://127.0.0.1:8084" }), /redacted/);
});

test("loom adapter descriptor detects loom endpoints and projects read-only metadata", () => {
  const helpers = require("../src/runner-adapters.cjs");
  const make = require("../src/runner-adapters/loom.cjs")(helpers);
  assert.equal(make.id, "loom");
  assert.equal(typeof make.control, "function");
  const found = { native: { loomModels: STATUS_OK, loomStatus: STATUS_OK } };
  assert.equal(make.detect(found), true);
  assert.equal(make.detect({ native: { loomModels: { data: [{ id: "m" }] } } }), false); // no loom block
  const proj = make.project({ loomModels: STATUS_OK });
  assert.equal(proj.models[0].id, "Qwen4-35B-A3B-Ciru-MASTERCLASS");
  assert.equal(proj.models[0].loaded, true);
  assert.equal(proj.models[0].context, 1048576);
  assert.equal(proj.rows[0].value, 1048576);
});