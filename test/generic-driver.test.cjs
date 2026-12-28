"use strict";
const { test } = require("node:test"), assert = require("node:assert/strict");
const { detectArgs, rewriteArgs, createDrivers, FAMILIES } = require("../src/control/generic-driver.cjs");

const SGLANG_ARGV = ["python", "-m", "sglang.launch_server", "--model-path", "m", "--tp-size", "2", "--context-length", "32768", "--mem-fraction-static", "0.85"];
const TGI_ARGV = ["text-generation-launcher", "--model-id", "m", "--max-total-tokens", "4096"];
const GENERIC_ARGV = ["my-server", "--max-model-len", "8192"];

test("sglang family detects its flag vocabulary", () => {
  const d = detectArgs(SGLANG_ARGV, FAMILIES.sglang);
  assert.equal(d.context_tokens, 32768);
  assert.equal(d.gpu_memory_utilization, 0.85);
  assert.equal(d.tensor_parallel_size, 2);
});

test("tgi family detects --max-total-tokens as the context budget", () => {
  const d = detectArgs(TGI_ARGV, FAMILIES.tgi);
  assert.equal(d.context_tokens, 4096);
  assert.equal(d.gpu_memory_utilization, null);
});

test("generic family detects --max-model-len / --ctx-size", () => {
  assert.equal(detectArgs(GENERIC_ARGV, FAMILIES.generic).context_tokens, 8192);
  assert.equal(detectArgs(["s", "--ctx-size=16384"], FAMILIES.generic).context_tokens, 16384);
});

test("rewrite stages per-family flags and preserves the rest", () => {
  const out = rewriteArgs(SGLANG_ARGV, FAMILIES.sglang, { context_tokens: 16384 });
  assert.equal(detectArgs(out, FAMILIES.sglang).context_tokens, 16384);
  assert.equal(detectArgs(out, FAMILIES.sglang).tensor_parallel_size, 2); // untouched
  const tgi = rewriteArgs(TGI_ARGV, FAMILIES.tgi, { context_tokens: 8192 });
  assert.equal(detectArgs(tgi, FAMILIES.tgi).context_tokens, 8192);
});

test("rewrite rejects out-of-range and staging a flag the family lacks", () => {
  assert.throws(() => rewriteArgs(SGLANG_ARGV, FAMILIES.sglang, { context_tokens: 0 }), /positive integer/);
  assert.throws(() => rewriteArgs(SGLANG_ARGV, FAMILIES.sglang, { gpu_memory_utilization: 1.5 }), /\(0, 1\]/);
  // TGI has no memory/tp flags -> staging them must fail, not silently no-op
  assert.throws(() => rewriteArgs(TGI_ARGV, FAMILIES.tgi, { gpu_memory_utilization: 0.5 }), /no memory-fraction flag/);
  assert.throws(() => rewriteArgs(TGI_ARGV, FAMILIES.tgi, { tensor_parallel_size: 2 }), /no tensor-parallel flag/);
});

test("entrypoint gating accepts the right executables per family", () => {
  assert.equal(FAMILIES.sglang.isEntrypoint("python", ["-m", "sglang.launch_server"]), true);
  assert.equal(FAMILIES.sglang.isEntrypoint("sglang", ["serve"]), true);
  assert.equal(FAMILIES.sglang.isEntrypoint("python", ["-m", "vllm.entrypoints"]), false);
  assert.equal(FAMILIES.tgi.isEntrypoint("text-generation-launcher"), true);
  assert.equal(FAMILIES.tgi.isEntrypoint("llama-server"), false);
  assert.equal(FAMILIES.generic.isEntrypoint("anything", []), true);
});

function mockPlatform(args, exe, pid = 777) {
  return { platform: "linux", processAt: async () => ({ pid: { value: pid }, startedAt: { value: "t0" }, executable: { value: exe }, arguments: { value: args } }) };
}

test("sglang driver authorizes only its entrypoint and detects live argv", async () => {
  const store = { root: "/tmp", save() {} };
  const platform = mockPlatform(SGLANG_ARGV, "/usr/bin/python");
  const request = async (url) => {
    if (url.endsWith("/server_info")) return { body: { context_length: 32768, mem_fraction_static: 0.85 } };
    if (url.endsWith("/health") || url.endsWith("/health_generate")) return { ok: true };
    return { ok: true };
  };
  const drivers = createDrivers({ store, platform, get: request, inspect: async () => ({}), audit: () => {} });
  const d = drivers.sglang;
  const c = { base: "http://127.0.0.1:30000", kind: "sglang", models: [{ id: "m" }], version: "0.4" };
  const authority = await d.authorize(c);
  assert.equal(authority.recipe.pid, 777);
  const b = { id: "s", base: c.base, model: "m", authority };
  const before = await d.read(c, b);
  assert.equal(before.values.context_tokens, 32768);
  assert.equal(before.modelLimit, 32768); // cross-checked from /server_info
});

test("sglang driver refuses a non-SGLang executable on the same port", async () => {
  const store = { root: "/tmp", save() {} };
  const platform = mockPlatform(["llama-server", "-m", "m"], "/usr/bin/llama-server");
  const drivers = createDrivers({ store, platform, get: async () => ({}), inspect: async () => ({}), audit: () => {} });
  await assert.rejects(() => drivers.sglang.authorize({ base: "http://127.0.0.1:30000" }), /identified/);
});

test("tgi driver detects --max-total-tokens and cross-checks /info", async () => {
  const store = { root: "/tmp", save() {} };
  const platform = mockPlatform(TGI_ARGV, "/usr/bin/text-generation-launcher");
  const request = async (url) => {
    if (url.endsWith("/info")) return { body: { max_total_tokens: 4096 } };
    return { ok: true };
  };
  const drivers = createDrivers({ store, platform, get: request, inspect: async () => ({}), audit: () => {} });
  const d = drivers.tgi;
  const c = { base: "http://127.0.0.1:8080", kind: "tgi", models: [{ id: "m" }], version: "2" };
  const authority = await d.authorize(c);
  const before = await d.read(c, { id: "t", base: c.base, model: "m", authority });
  assert.equal(before.values.context_tokens, 4096);
  assert.equal(before.modelLimit, 4096);
});

test("generic driver stages --max-model-len and verifies readback after relaunch", async () => {
  const store = { root: "/tmp", save() {} };
  let currentArgs = GENERIC_ARGV.slice();
  let relaunched = false;
  const platform = {
    platform: "linux",
    processAt: async () => {
      if (!relaunched) return { pid: { value: null } };
      return { pid: { value: 888 }, startedAt: { value: "t1" }, executable: { value: "/usr/bin/my-server" }, arguments: { value: currentArgs } };
    },
  };
  const request = async (url) => {
    if (url.endsWith("/v1/models")) return { body: { data: [{ id: "m" }] } };
    return { ok: true };
  };
  const drivers = createDrivers({ store, platform, get: request, inspect: async () => ({}), audit: () => {} });
  const d = drivers.generic;
  const c = { base: "http://127.0.0.1:9000", kind: "generic", models: [{ id: "m" }], version: "1" };
  // authorize against the pre-restart recipe
  const prePlatform = { platform: "linux", processAt: async () => ({ pid: { value: 777 }, startedAt: { value: "t0" }, executable: { value: "/usr/bin/my-server" }, arguments: { value: GENERIC_ARGV } }) };
  const dPre = createDrivers({ store, platform: prePlatform, get: request, inspect: async () => ({}), audit: () => {} }).generic;
  const authority = await dPre.authorize(c);
  const before = await dPre.read(c, { id: "g", base: c.base, model: "m", authority });
  assert.equal(before.values.context_tokens, 8192);

  // stage + (simulated) relaunch: rewrite argv, update authority recipe like launch() does
  const staged = rewriteArgs(before.recipe.args, FAMILIES.generic, { context_tokens: 16384 });
  currentArgs = staged; relaunched = true;
  const b = { id: "g", base: c.base, model: "m", authority: { ...authority, recipe: { ...authority.recipe, args: staged, pid: 888, startedAt: "t1" } } };
  const after = await d.read(c, b);
  assert.equal(after.values.context_tokens, 16384);
});

test("shared owned-process drainGate resolves via the injected GET client and times out while not ready", async () => {
  const { createOwnedProcess } = require("../src/control/owned-process.cjs");
  const store = { root: "/tmp", save() {} };
  const owned = createOwnedProcess({
    platform: { platform: "linux" },
    store,
    get: async (url) => (url.endsWith("/health_generate") ? { ok: true } : { ok: false }),
    audit: () => {},
  });
  // Regression: drainGate must use the injected `get`, not an out-of-scope `request`.
  assert.equal(await owned.drainGate({ readyPath: "http://127.0.0.1:1/health_generate", timeout: 300, pollMs: 5 }), true);
  await assert.rejects(
    () => owned.drainGate({ readyPath: "http://127.0.0.1:1/health", timeout: 60, pollMs: 5 }),
    /Drain timed out/
  );
});