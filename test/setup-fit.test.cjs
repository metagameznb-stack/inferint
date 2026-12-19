"use strict";
const test = require("node:test"),
  assert = require("node:assert/strict");
const { fit, inspectFit } = require("../src/optimization/setup-fit.cjs");
const { evidence } = require("../src/platform.cjs");
const G = 1024 ** 3;
function hardware(platform, gpus = []) {
  return {
    platform,
    arch: "x64",
    cpu: evidence("Test CPU"),
    ramTotalBytes: evidence(32 * G),
    gpus,
  };
}
function gpu(total, used, shared = false) {
  return {
    vendor: "NVIDIA",
    memoryTotalBytes: evidence(total * G),
    memoryUsedBytes: evidence(used * G),
    unifiedMemory: evidence(shared),
  };
}
for (const platform of ["linux", "win32"]) {
  const plan = (ram, disk, ...gpus) =>
    fit({
      hardware: hardware(platform, gpus),
      availableBytes: ram * G,
      diskBytes: disk * G,
    });
  test(
    platform +
      " CPU uses available RAM and includes download and runtime estimates",
    () => {
      const r = plan(5.5, 10);
      assert.equal(r.topology, "cpu");
      assert.equal(r.options[0].name, "Qwen2.5 3B Instruct");
      assert(
        r.options.every(
          (m) =>
            m.device === "cpu" &&
            m.downloadBytes > 0 &&
            m.memoryBytes <= 4.5 * G,
        ),
      );
      assert.equal(plan(2, 10).reason, "memory");
    },
  );
  test(
    platform +
      " dedicated GPU budgets free VRAM per card and allows CPU fallback",
    () => {
      const r = plan(3, 10, gpu(8, 1));
      assert.equal(r.vram, 7 * G);
      assert.equal(r.options[0].device, "gpu");
      assert.equal(r.options[0].memoryBytes, 6 * G);
      const small = plan(3, 10, gpu(8, 5), gpu(8, 5));
      assert.equal(small.options[0].name, "Qwen3 0.6B");
      assert.equal(plan(10, 10, gpu(8, 8)).options[0].device, "cpu");
      assert.equal(
        plan(10, 10, { vendor: "AMD", memoryTotalBytes: evidence(8 * G) })
          .options[0].device,
        "cpu",
      );
    },
  );
  test(
    platform + " shared memory never adds the GPU carve-out to system memory",
    () => {
      const r = plan(3, 10, { ...gpu(24, 0, true), vendor: "AMD" });
      assert.equal(r.topology, "shared");
      assert.equal(r.ram, 3 * G);
      assert.equal(r.vram, null);
      assert.equal(r.options.length, 1);
      assert.equal(r.options[0].device, "cpu");
      assert.equal(plan(2, 10, gpu(32, 0, true)).reason, "memory");
    },
  );
  test(platform + " disk limits downsize or withhold recommendations", () => {
    assert.equal(plan(16, 1).options[0].name, "Qwen3 0.6B");
    assert.equal(plan(16, 0.25).reason, "disk");
    assert.deepEqual(plan(16, 0).options, []);
  });
  test(
    platform + " missing or invalid observations keep manual setup",
    async () => {
      for (const change of [
        { hardware: {} },
        { availableBytes: NaN },
        { diskBytes: -1 },
        { hardware: { ...hardware(platform), arch: "arm64" } },
      ]) {
        const r = fit({
          hardware: hardware(platform),
          availableBytes: 12 * G,
          diskBytes: 10 * G,
          ...change,
        });
        assert.equal(r.reason, "unknown");
        assert.deepEqual(r.options, []);
      }
      const result = await inspectFit(
        { inventory: async () => hardware(platform) },
        "profile",
        {
          statfs: async (root) => {
            assert.equal(root, "profile");
            throw Error("unavailable");
          },
          free: () => 12 * G,
        },
      );
      assert.equal(result.reason, "unknown");
    },
  );
}
