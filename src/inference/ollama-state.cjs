"use strict";

// Installation, residency and model metadata come from independent endpoints.
// No runtime response is different from an empty list of resident models.
function inventory(native, id) {
  const find = (list) =>
    Array.isArray(list) ? list.find((m) => (m?.name || m?.model) === id) : null;
  const tag = find(native?.tags?.models);
  const running = native?.running?.models;
  const active = find(running);
  const show = Object.hasOwn(native?.shows || {}, id) ? native.shows[id] : null;
  const info = show?.model_info;
  const architecture =
    info?.["general.architecture"] ||
    show?.details?.family ||
    tag?.details?.family;
  const caps = show?.capabilities ?? tag?.capabilities;
  const positive = (x) => (Number.isSafeInteger(x) && x > 0 ? x : null);
  const bytes = (x) => (Number.isSafeInteger(x) && x >= 0 ? x : null);
  const configured = {};
  // Parameter text may include arbitrary stop strings or prompts. Project numeric settings only.
  if (typeof show?.parameters === "string") {
    for (const line of show.parameters.slice(0, 16384).split(/\r?\n/)) {
      const match =
        /^\s*(temperature|top_p|top_k|min_p|repeat_penalty|repeat_last_n|seed|num_ctx|num_predict|presence_penalty|frequency_penalty)\s+(\S+)\s*$/.exec(
          line,
        );
      if (match && Number.isFinite(Number(match[2])))
        configured[match[1]] = Number(match[2]);
    }
  }
  return {
    installed: Array.isArray(native?.tags?.models) ? !!tag : null,
    loaded: Array.isArray(running) ? !!active : null,
    context: positive(active?.context_length),
    modelLimit: positive(info?.[architecture + ".context_length"]),
    architecture: typeof architecture === "string" ? architecture : null,
    quantization:
      show?.details?.quantization_level ??
      tag?.details?.quantization_level ??
      null,
    capabilities: Array.isArray(caps)
      ? caps.filter((x) => typeof x === "string").slice(0, 64)
      : null,
    configured,
    loadedBytes: bytes(active?.size),
    vramBytes: bytes(active?.size_vram),
  };
}
module.exports = { inventory };
