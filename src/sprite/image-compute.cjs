"use strict";
// A choice here applies to a single image job, never to the chat runner.
function planImage(choices, saved, requested) {
  const options = (choices.options || []).filter(o => o.available);
  const cpu = options.find(o => o.id === "CPU");
  const gpus = options.filter(o => o.id !== "CPU");
  const fitsGpu = o => Number.isFinite(o.freeBytes) && o.freeBytes >= o.vramBytes;
  const gpu = gpus.find(o => o.id === saved) || gpus.find(fitsGpu) || gpus[0];
  if (requested === "cpu" || (!requested && saved === "CPU")) {
    if (!cpu) throw Error("CPU image generation is unavailable for this model");
    return {backend: cpu.id};
  }
  if (requested === "gpu" && !gpu)
    throw Error("GPU image generation is unavailable for this model");
  if (!gpu && !cpu)
    throw Error("No image generation backend is available" +
      (choices.warning ? ": " + choices.warning : ""));
  const ram = choices.hardware?.ramAvailableBytes;
  const cpuFits = cpu && Number.isFinite(ram) && ram >= cpu.ramBytes;
  return {
    backend: gpu?.id || cpu.id,
    offerCpu: !requested && !!cpu && (!gpu || (!fitsGpu(gpu) && !!cpuFits)),
    cpuFits: !!cpuFits,
  };
}
module.exports = { planImage };
