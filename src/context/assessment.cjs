'use strict';
const shared = require('../optimization/constraints.cjs');
const TYPES = {f16: {...shared.KV_TYPES.f16, label: 'F16 — no KV quantization'}, q8_0: {...shared.KV_TYPES.q8_0, label: 'Q8 — lower KV memory'}, q4_0: {...shared.KV_TYPES.q4_0, label: 'Q4 — smaller cache, greater quality risk'}};
const {geometry, bytesPerToken} = shared;
function assess({fields = {}, telemetry, capacity, slots = 1, editorMaxTotal = 65536, modelLimit = null, effectiveContextLimit = null, currentFormat = null, placement = null, formats = ['f16'], resourcePolicy = {}} = {}) {
  const g = geometry(fields), limit = effectiveContextLimit ?? g.modelLimit ?? modelLimit, gpu = telemetry?.gpus?.[0], read = x => x?.value ?? null;
  const total = read(gpu?.memoryTotalBytes), used = read(gpu?.memoryUsedBytes), ram = read(telemetry?.ramAvailableBytes), ramTotal = read(telemetry?.ramTotalBytes);
  const p = shared.policy(resourcePolicy), stale = !telemetry || !!telemetry.stale || !Number.isFinite(Date.parse(telemetry.at)) || Date.now() - Date.parse(telemetry.at) > p.maxSnapshotAgeMs;
  const gpuFree = total != null && used != null ? Math.max(0, total - used) : null;
  const gpuBudget = shared.poolBudget({id: 'gpu', kind: 'vram', totalBytes: total, availableBytes: gpuFree}, p);
  const ramBudget = shared.poolBudget({id: 'ram', kind: 'ram', totalBytes: ramTotal, availableBytes: ram}, p);
  const budget = stale ? null : placement === 'cpu' ? ramBudget.usableBytes ?? null : gpuBudget.usableBytes ?? null;
  const rows = formats.filter(f => TYPES[f]).map(format => {
    const perToken = bytesPerToken(g, format), baseline = bytesPerToken(g, currentFormat), currentBytes = baseline && capacity && placement ? baseline * capacity * slots : null;
    // An analytical current KV estimate is not verified residency and earns no reclaim credit.
    const tokenBudget = budget != null && perToken && slots > 0 ? Math.floor(budget / perToken / slots) : null;
    const editorLimit = slots > 0 ? Math.floor(editorMaxTotal / slots) : 0;
    const candidate = tokenBudget != null && limit ? Math.max(0, Math.floor(Math.min(tokenBudget, limit, editorLimit) / 512) * 512) : null;
    return {format, label: TYPES[format].label, bytesPerToken: perToken, currentBytes, targetContextPerSlot: candidate, totalContext: candidate == null ? null : candidate * slots,
      kvBytes: candidate && perToken ? candidate * slots * perToken : null,
      status: !g.available ? 'unknown-geometry' : budget == null ? 'unknown-headroom' : !limit ? 'unknown-model-limit' : candidate < 512 ? 'insufficient-headroom' : 'conditional-candidate',
      quality: format === 'f16' ? 'Preserves KV precision; largest cache.' : format === 'q8_0' ? 'Lower precision; validate quality and backend support.' : 'Greater precision reduction; assess long-context quality.'};
  });
  return {geometry: g, nativeModelLimit: g.modelLimit ?? modelLimit, modelLimit: limit, runnerHardLimit: null, editorMaxTotal, slots,
    hardware: {at: telemetry?.at ?? null, stale, gpuFreeBytes: gpuFree, gpuReserveBytes: gpuBudget.reserveBytes ?? null, gpuBudgetBytes: stale ? null : gpuBudget.usableBytes ?? null,
      ramAvailableBytes: ram, ramReserveBytes: ramBudget.reserveBytes ?? null, ramBudgetBytes: stale ? null : ramBudget.usableBytes ?? null, poolsCombined: false, reserveFraction: p.reserveFraction},
    planningPool: placement === 'cpu' ? 'RAM' : placement === 'gpu' ? 'VRAM' : 'VRAM planning assumption — actual placement unreported', rows,
    warnings: [g.warning, !currentFormat && 'Current KV format unreported; no inferred current-allocation credit.', !placement && 'KV placement unknown; physical pools are not combined.',
      stale && 'Resource observations stale or unavailable; refresh before proposing capacity.', 'Shared 20% default reserve and non-bypassable platform floors apply. Attention KV bounds exclude weights, recurrent/graph state and transient workspace; these remain unverified planning candidates.'].filter(Boolean)};
}
module.exports = {TYPES, geometry, bytesPerToken, assess};
