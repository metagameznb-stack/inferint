'use strict';
// UA-T04 stage 4c-3: specialist capacity + advisory. Given measured hardware
// and a specialist's resource requirement, decide where the specialist can run
// — GPU (fits entirely in free VRAM, operates responsively) or CPU (fallback
// into RAM, viable but slower) — and advise the single best option. Pure and
// side-effect free: no I/O, no model loading, no mutation. The caller (the
// handoff qualification harness / sprite service) supplies hardware from
// LocalAssets.hardware() and the requirement from the specialist budget.
//
// Honesty contract (mirrors the generation registry): an option that is not
// viable is reported as not viable with its reason, never silently substituted.
// "Unknown" capacity stays unknown — a null/absent measurement is never treated
// as "fits".

const GB = 1024 ** 3;
function fmt(bytes) {
  if (!Number.isFinite(bytes)) return 'unknown';
  return (bytes / GB).toFixed(1) + ' GB';
}

// hardware: { ramAvailableBytes, ramTotalBytes, devices:[{id,name,freeBytes,totalBytes}] }
// requirement: { ramBytes, vramBytes, device? }  — what the specialist needs.
function assess({ hardware, requirement }) {
  if (!hardware || typeof hardware !== 'object')
    throw Error('Hardware measurement is required');
  if (!requirement || typeof requirement !== 'object')
    throw Error('Specialist resource requirement is required');

  const ramAvailable = Number.isFinite(hardware.ramAvailableBytes)
    ? hardware.ramAvailableBytes
    : null;
  const devices = (Array.isArray(hardware.devices) ? hardware.devices : []).filter(
    (d) => d && Number.isFinite(d.freeBytes),
  );
  const vramNeeded = Number.isFinite(requirement.vramBytes)
    ? requirement.vramBytes
    : 0;
  const ramNeeded = Number.isFinite(requirement.ramBytes) ? requirement.ramBytes : 0;

  // GPU option: the specialist must fit entirely in the free VRAM of a device.
  // Prefer the device with the most free VRAM when several qualify.
  const gpuOptions = devices
    .filter((d) => d.freeBytes >= vramNeeded)
    .map((d) => ({ id: d.id, name: d.name, freeBytes: d.freeBytes }))
    .sort((a, b) => b.freeBytes - a.freeBytes);
  const gpu = gpuOptions[0] || null;

  // CPU option: viable when the requirement fits in available RAM. RAM headroom
  // is reported so the user can judge responsiveness, but a null measurement is
  // "unknown", never "fits".
  const cpuViable = ramAvailable !== null && ramAvailable >= ramNeeded;

  const notes = [];
  let verdict, recommendation;
  if (gpu) {
    verdict = 'gpu';
    recommendation =
      `Run the specialist on GPU (${gpu.name}). It fits in ` +
      `${fmt(gpu.freeBytes)} of free VRAM and will operate responsively.`;
    notes.push(
      `GPU viable — specialist needs ${fmt(vramNeeded)} VRAM; ${gpu.name} has ${fmt(gpu.freeBytes)} free.`,
    );
    if (cpuViable)
      notes.push(
        `CPU also viable (${fmt(ramAvailable)} RAM free) but GPU is the responsive choice.`,
      );
  } else if (cpuViable) {
    verdict = 'cpu';
    recommendation =
      `No GPU has enough free VRAM for the specialist. It can run on CPU ` +
      `using RAM, but responsiveness drops. ${fmt(ramAvailable)} RAM is available.`;
    notes.push(
      `GPU not viable — no device has ${fmt(vramNeeded)} free VRAM.`,
    );
    notes.push(
      `CPU viable — specialist needs ${fmt(ramNeeded)} RAM; ${fmt(ramAvailable)} available. Slower than GPU.`,
    );
  } else {
    verdict = 'none';
    recommendation =
      `The specialist cannot run right now. It needs ${fmt(vramNeeded)} VRAM ` +
      `or ${fmt(ramNeeded)} RAM and neither is available. Release a model or ` +
      `choose a smaller specialist.`;
    notes.push(`GPU not viable — insufficient free VRAM.`);
    notes.push(
      ramAvailable === null
        ? `CPU unknown — available RAM could not be measured.`
        : `CPU not viable — insufficient free RAM (${fmt(ramAvailable)}).`,
    );
  }

  return {
    verdict, // 'gpu' | 'cpu' | 'none'
    gpu, // chosen GPU device or null
    gpuOptions, // every qualifying device, most free VRAM first
    cpuViable,
    recommendation,
    notes,
    measured: {
      ramAvailableBytes: ramAvailable,
      vramNeededBytes: vramNeeded,
      ramNeededBytes: ramNeeded,
    },
  };
}

module.exports = { assess, fmt };