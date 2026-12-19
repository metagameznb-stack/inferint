"use strict";
const fs = require("node:fs/promises");
const os = require("node:os");
const GiB = 1024 ** 3;
// Reference GGUF file sizes measured locally. Planning allowances assume one
// 8192-token slot, not a benchmark or a guarantee of backend compatibility.
const catalog = [
  ["qwen3-4b", "Qwen3 4B Instruct 2507", 2497281120, 6],
  ["qwen25-3b", "Qwen2.5 3B Instruct", 2104932768, 4.5],
  ["qwen3-06b", "Qwen3 0.6B", 396705472, 2],
].map(([id, name, downloadBytes, memory]) => ({
  id,
  name,
  downloadBytes,
  memoryBytes: memory * GiB,
}));
const bytes = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : null);
function fit({ hardware = {}, availableBytes, diskBytes } = {}) {
  const total = bytes(hardware.ramTotalBytes?.value);
  const available = bytes(availableBytes);
  const ram = available !== null && total ? Math.min(total, available) : null;
  const disk = bytes(diskBytes);
  const gpus = Array.isArray(hardware.gpus) ? hardware.gpus : [];
  let shared = false,
    best = null;
  for (const gpu of gpus) {
    const name = gpu.name?.value || "";
    if (
      gpu.unifiedMemory?.value === true ||
      /GB10|Spark|Jetson|Tegra|Orin|Grace/i.test(name)
    ) {
      shared = true;
      continue;
    }
    const capacity = bytes(gpu.memoryTotalBytes?.value),
      used = bytes(gpu.memoryUsedBytes?.value);
    if (!capacity || used === null || used > capacity) continue;
    if (gpu.vendor !== "NVIDIA" && gpu.unifiedMemory?.value !== false) continue;
    const free = capacity - used;
    if (!best || free > best.free) best = { free, vendor: gpu.vendor };
  }
  const topology = best
    ? "dedicated"
    : shared
      ? "shared"
      : gpus.length
        ? "unknown"
        : "cpu";
  const summary = {
    platform: hardware.platform,
    arch: hardware.arch,
    cpu: hardware.cpu?.value || null,
    topology,
    ram,
    disk,
    vram: best?.free ?? null,
  };
  const manual = (reason) => ({ ...summary, reason, options: [] });
  if (
    !["win32", "linux"].includes(hardware.platform) ||
    hardware.arch !== "x64" ||
    !summary.cpu ||
    ram === null ||
    disk === null
  )
    return manual("unknown");
  // Keep 1 GiB of RAM and 512 MiB on the profile volume free. Never pool
  // several GPUs, count shared VRAM twice or assume an accelerator is installed.
  const options = [];
  for (const model of catalog) {
    if (disk < model.downloadBytes + GiB / 2) continue;
    const gpuFit =
      best && best.free >= model.memoryBytes + GiB / 2 && ram >= 3 * GiB;
    const cpuFit = ram >= model.memoryBytes + GiB;
    if (!cpuFit && !gpuFit) continue;
    options.push({
      ...model,
      device: gpuFit ? "gpu" : "cpu",
      vendor: gpuFit ? best.vendor : null,
    });
  }
  if (!options.length)
    return manual(
      disk < catalog.at(-1).downloadBytes + GiB / 2 ? "disk" : "memory",
    );
  return { ...summary, reason: null, options };
}
async function inspectFit(
  platform,
  root,
  { statfs = fs.statfs, free = os.freemem } = {},
) {
  const [inventory, volume] = await Promise.allSettled([
    platform.inventory({ refresh: true }),
    statfs(root),
  ]);
  const stats = volume.value;
  return fit({
    hardware: inventory.value,
    availableBytes: free(),
    diskBytes: stats?.bavail * stats?.bsize,
  });
}
module.exports = { fit, inspectFit, catalog };
