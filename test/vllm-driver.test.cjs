"use strict";
const { test } = require("node:test"), assert = require("node:assert/strict");
const { detectArgs, rewriteArgs, drainGate, runningFromMetrics, createDrivers } = require("../src/control/vllm-driver.cjs");

const VLLM_ARGV = [
  "vllm", "serve", "Qwen/Qwen3-4B",
  "--host", "127.0.0.1", "--port", "8000",
  "--max-model-len", "32768",
  "--gpu-memory-utilization", "0.90",
  "--tensor-parallel-size", "1",
  "--served-model-name", "qwen3",
];

test("detect reads vLLM launch flags in both --flag value and --flag=value forms", () => {
  const d = detectArgs(VLLM_ARGV);
  assert.equal(d.context_tokens, 32768);
  assert.equal(d.gpu_memory_utilization, 0.9);
  assert.equal(d.tensor_parallel_size, 1);
  assert.equal(d.served_model_name, "qwen3");
  assert.equal(d.host, "127.0.0.1");
  assert.equal(d.port, 8000);
  const eq = detectArgs(["vllm", "serve", "m", "--max-model-len=8192", "--gpu-memory-utilization=0.5"]);
  assert.equal(eq.context_tokens, 8192);
  assert.equal(eq.gpu_memory_utilization, 0.5);
});

test("detect leaves absent flags unknown (never guessed)", () => {
  const d = detectArgs(["vllm", "serve", "m"]);
  assert.equal(d.context_tokens, null);
  assert.equal(d.gpu_memory_utilization, null);
  assert.equal(d.tensor_parallel_size, null);
  assert.equal(d.served_model_name, null);
});

test("rewrite stages settings and preserves every other flag", () => {
  const out = rewriteArgs(VLLM_ARGV, { context_tokens: 16384, gpu_memory_utilization: 0.8 });
  assert.equal(detectArgs(out).context_tokens, 16384);
  assert.equal(detectArgs(out).gpu_memory_utilization, 0.8);
  // untouched flags survive
  assert.equal(detectArgs(out).tensor_parallel_size, 1);
  assert.equal(detectArgs(out).served_model_name, "qwen3");
  assert.equal(detectArgs(out).port, 8000);
  // no duplicated flags after rewrite
  assert.equal(out.filter((a) => a === "--max-model-len").length, 1);
});

test("rewrite rejects out-of-range values before mutating", () => {
  assert.throws(() => rewriteArgs(VLLM_ARGV, { context_tokens: 0 }), /positive integer/);
  assert.throws(() => rewriteArgs(VLLM_ARGV, { context_tokens: 1.5 }), /positive integer/);
  assert.throws(() => rewriteArgs(VLLM_ARGV, { gpu_memory_utilization: 0 }), /\(0, 1\]/);
  assert.throws(() => rewriteArgs(VLLM_ARGV, { gpu_memory_utilization: 1.2 }), /\(0, 1\]/);
  assert.throws(() => rewriteArgs(VLLM_ARGV, { tensor_parallel_size: 0 }), /positive integer/);
});

test("runningFromMetrics parses vllm:num_requests_running with and without labels", () => {
  assert.equal(runningFromMetrics("# HELP vllm:num_requests_running\nvllm:num_requests_running 0.0\n"), 0);
  assert.equal(runningFromMetrics('vllm:num_requests_running{model="m"} 3'), 3);
  assert.equal(runningFromMetrics("no metrics here"), null);
});

test("drainGate resolves only when ready AND idle; times out while busy", async () => {
  // ready + idle -> resolves
  let calls = 0;
  const ok = await drainGate({
    request: async (p) => {
      calls++;
      if (p === "/metrics") return "vllm:num_requests_running 0";
      return { ok: true };
    },
    timeout: 5000, pollMs: 5,
  });
  assert.equal(ok, true);
  assert.ok(calls >= 2);

  // busy -> times out
  await assert.rejects(
    () => drainGate({ request: async (p) => (p === "/metrics" ? "vllm:num_requests_running 2" : { ok: true }), timeout: 60, pollMs: 5 }),
    /Drain timed out/
  );

  // ready but running-unknown -> times out (never assumes idle)
  await assert.rejects(
    () => drainGate({ request: async (p) => (p === "/metrics" ? "unrelated 1" : { ok: true }), timeout: 60, pollMs: 5 }),
    /Drain timed out/
  );
});

function mockPlatform(args, pid = 4242) {
  return {
    platform: "linux",
    processAt: async () => ({
      pid: { value: pid }, startedAt: { value: "t0" },
      executable: { value: "/usr/local/bin/vllm" }, arguments: { value: args },
    }),
  };
}

test("driver detects current flags from the live process argv and verifies readback", async () => {
  const store = { root: "/tmp", save() {} };
  let currentArgs = VLLM_ARGV.slice();
  const platform = {
    platform: "linux",
    processAt: async () => ({
      pid: { value: 4242 }, startedAt: { value: "t0" },
      executable: { value: "/usr/local/bin/vllm" }, arguments: { value: currentArgs },
    }),
  };
  const request = async (url) => {
    if (url.endsWith("/health") || url.endsWith("/health_generate")) return { ok: true };
    if (url.endsWith("/metrics")) return "vllm:num_requests_running 0";
    return { ok: true };
  };
  const drivers = createDrivers({ store, inspect: async () => ({}), request, platform, audit: () => {} });
  const d = drivers.vllm;
  const c = { base: "http://127.0.0.1:8000", kind: "vllm", models: [{ id: "qwen3" }], version: "0.6.0" };
  const authority = await d.authorize(c);
  const b = { id: "x", base: c.base, model: "qwen3", authority };
  const before = await d.read(c, b);
  assert.equal(before.values.context_tokens, 32768);
  assert.equal(before.recipe.pid, 4242);

  // stage a change: argv rewrite + drain + relaunch path is exercised end to end by
  // replacing stop/launch effects through the mocked processAt (pid changes on relaunch).
  let relaunched = false;
  const origProcessAt = platform.processAt;
  platform.processAt = async () => {
    if (!relaunched) return { pid: { value: null } }; // old listener gone
    return origProcessAt();
  };
  // stage + drain, then mirror launch()'s recipe update (new argv on the same endpoint)
  const staged = rewriteArgs(before.recipe.args, { context_tokens: 16384 });
  assert.equal(detectArgs(staged).context_tokens, 16384);
  await drainGate({ request: (p) => request(c.base + p), timeout: 2000, pollMs: 5 });
  currentArgs = staged; relaunched = true;
  b.authority.recipe = { ...b.authority.recipe, args: staged };
  const after = await d.read(c, b);
  assert.equal(after.values.context_tokens, 16384);
});

test("driver refuses non-vLLM executables and redacted-credential launches", async () => {
  const store = { root: "/tmp", save() {} };
  const platform = {
    platform: "linux",
    processAt: async () => ({
      pid: { value: 1 }, startedAt: { value: "t" },
      executable: { value: "/usr/bin/ollama" }, arguments: { value: ["serve"] },
    }),
  };
  const drivers = createDrivers({ store, inspect: async () => ({}), request: async () => ({}), platform, audit: () => {} });
  await assert.rejects(() => drivers.vllm.authorize({ base: "http://127.0.0.1:8000" }), /vLLM/);

  const redacted = {
    platform: "linux",
    processAt: async () => ({
      pid: { value: 1 }, startedAt: { value: "t" },
      executable: { value: "/usr/local/bin/vllm" }, arguments: { value: ["serve", "m", "--api-key", "[REDACTED]"] },
    }),
  };
  const d2 = createDrivers({ store, inspect: async () => ({}), request: async () => ({}), platform: redacted, audit: () => {} }).vllm;
  await assert.rejects(() => d2.authorize({ base: "http://127.0.0.1:8000" }), /redacted/);
});