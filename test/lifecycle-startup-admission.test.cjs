"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { admit } = require("../src/lifecycle/startup-admission.cjs");
const G = 1024 ** 3,
  clone = (v) => JSON.parse(JSON.stringify(v));
function fixture() {
  const args = [
    "--ctx-size",
    "4096",
    "--parallel",
    "1",
    "--reasoning",
    "off",
    "--cache-ram",
    "0",
    "--ctx-checkpoints",
    "0",
  ];
  const profile = {
    base: "http://127.0.0.1:19999",
    command: "C:/runner/llama-server.exe",
    args,
    environment: {},
  };
  const before = {
    version: "b11960-fixture",
    recipe: {
      command: profile.command,
      cwd: "C:/runner",
      args: [...args],
      pid: 42,
      startedAt: "previous-session",
    },
  };
  const binding = { kind: "llama.cpp", status: "ready", lastKnown: before };
  const snapshot = {
    fingerprint: "environment",
    hardwareFingerprint: "hardware",
    observedAt: new Date().toISOString(),
    current: {
      context_tokens: 4096,
      parallel: 1,
      batch_size: 512,
      ubatch_size: 256,
      threads: 8,
      threads_batch: 8,
      gpu_layer_mode: "custom",
      gpu_layers: 99,
      kv_format: "f16",
      kv_gpu_offload: true,
      flash_attention: true,
    },
    observations: { os: { value: { platform: "win32" } } },
    engine: {
      id: "llama.cpp",
      version: before.version,
      executableSha256: "exe",
      dependencyFingerprint: "deps",
      fingerprint: "engine",
      contextSemantics: "total",
      manageable: true,
      capabilities: {},
    },
    artifact: { completeMetadata: true, bytes: 2 * G },
    topology: "dedicated",
    pools: [
      { id: "ram", kind: "ram", totalBytes: 128 * G, availableBytes: 100 * G },
      { id: "gpu", kind: "vram", totalBytes: 16 * G, availableBytes: 13 * G },
    ],
    gpuPoolId: "gpu",
    ramPoolId: "ram",
    cpuLogicalThreads: 16,
    model: {
      id: "model",
      fingerprint: "artifact",
      nativeContextLimit: 262144,
      geometry: {
        available: true,
        arch: "qwen35",
        layers: 32,
        attentionLayers: 8,
        heads: 2,
        key: 256,
        value: 256,
        partial: true,
      },
      fields: { "qwen35.embedding_length": 2560 },
    },
  };
  let pressure = false,
    temperature = 40,
    seen;
  const resources = {
    store: { state: { resourcePolicy: {} } },
    async evaluateProfile() {
      return { feasibility: "unknown", violations: [], unknowns: [] };
    },
    getControl: () => ({
      binding: () => binding,
      view: () => ({ settings: [] }),
    }),
    async collect(p) {
      seen = p;
      return clone(snapshot);
    },
    platform: {
      async sample() {
        return {
          at: new Date().toISOString(),
          ramTotalBytes: { value: 128 * G },
          ramAvailableBytes: { value: 100 * G },
          gpus: [
            {
              id: "gpu",
              memoryTotalBytes: { value: 16 * G },
              memoryUsedBytes: { value: pressure ? 15 * G : 3 * G },
              temperatureC: { value: temperature },
              driver: { value: "driver" },
              name: { value: "GPU" },
            },
          ],
        };
      },
    },
  };
  return {
    profile,
    before,
    binding,
    snapshot,
    resources,
    connection: { kind: "llama.cpp", models: [{ id: "model" }] },
    pressure: () => (pressure = true),
    hot: () => (temperature = 90),
    seen: () => seen,
  };
}
test("cold native startup reuses bounded portfolio admission without claiming full feasibility", async () => {
  const f = fixture(),
    r = await admit(f.resources, f.profile, f.connection);
  assert.equal(r.allowed, true);
  assert.equal(r.confidence, "estimated");
  assert.equal(r.assessment.feasibility, "unknown");
  assert.equal(r.method, "bounded-native-portfolio-startup/1");
  assert.equal(f.seen().captured.recipe.pid, null);
  assert.equal(f.seen().fresh, true);
  assert.equal(f.snapshot.current.gpu_layers, 99);
});
test("changed recipes, unresolved control state and unaccounted environment cannot enter cold admission", async () => {
  for (const mutate of [
    (f) => f.profile.args.push("--new-setting"),
    (f) => (f.profile.environment.EXTRA = "1"),
    (f) => (f.binding.status = "recovery-required"),
    (f) => (f.before.version = "b99999"),
    (f) => {
      f.profile.args.push("--fit", "on");
      f.before.recipe.args = [...f.profile.args];
    },
    (f) => {
      f.profile.args.push("--ctx-size", "8192");
      f.before.recipe.args = [...f.profile.args];
    },
  ]) {
    const f = fixture();
    mutate(f);
    assert.equal(
      (await admit(f.resources, f.profile, f.connection)).allowed,
      false,
    );
  }
});
test("unsupported model shape, missing dependency identity and context mismatch stay blocked", async () => {
  for (const mutate of [
    (f) => (f.snapshot.model.geometry.arch = "qwen35moe"),
    (f) => (f.snapshot.engine.dependencyFingerprint = null),
    (f) => (f.snapshot.current.context_tokens = 8192),
    (f) => (f.snapshot.artifact.completeMetadata = false),
  ]) {
    const f = fixture();
    mutate(f);
    assert.equal(
      (await admit(f.resources, f.profile, f.connection)).allowed,
      false,
    );
  }
});
test("cold startup rechecks live memory and thermal headroom before it admits a launch", async () => {
  for (const mutate of [(f) => f.pressure(), (f) => f.hot()]) {
    const f = fixture();
    mutate(f);
    assert.equal(
      (await admit(f.resources, f.profile, f.connection)).allowed,
      false,
    );
  }
});
test("a fully feasible shared assessment requires no cold-start fallback", async () => {
  const f = fixture();
  f.resources.evaluateProfile = async () => ({ feasibility: "feasible" });
  f.resources.collect = () => {
    throw Error("Fallback must not run");
  };
  const r = await admit(f.resources, f.profile, f.connection);
  assert.equal(r.allowed, true);
  assert.equal(r.method, "shared-resource-solver");
});
