'use strict';
const crypto = require('node:crypto');
const GIB = 1024 ** 3;
const DEFAULT_POLICY = Object.freeze({reserveFraction: .20, ramFloorBytes: 2 * GIB, gpuFloorBytes: 512 * 1024 ** 2, maxSnapshotAgeMs: 15000, growthBytes: 256 * 1024 ** 2});
const KV_TYPES = Object.freeze({f32: {block: 1, bytes: 4}, f16: {block: 1, bytes: 2}, bf16: {block: 1, bytes: 2}, fp8: {block: 1, bytes: 1}, q8_0: {block: 32, bytes: 34}, q4_0: {block: 32, bytes: 18}});
const DEPENDENCIES = Object.freeze({
  max_tokens: ['context_tokens', 'request_budget'],
  context_tokens: ['kv_bytes', 'parallel', 'workspace_bytes', 'prefill_cost', 'quality_gates', 'max_tokens'],
  parallel: ['kv_bytes', 'recurrent_bytes', 'workspace_bytes', 'context_tokens', 'max_tokens'],
  kv_format: ['kv_bytes', 'context_tokens', 'parallel', 'kernels', 'quality_gates', 'saved_slots'],
  kv_key_type: ['kv_format'], kv_value_type: ['kv_format'], flash_attention: ['kernels', 'workspace_bytes'],
  kv_gpu_offload: ['ram_bytes', 'gpu_bytes', 'context_tokens', 'parallel', 'transfer_cost'],
  gpu_layers: ['ram_bytes', 'gpu_bytes', 'workspace_bytes', 'transfer_cost'],
  gpu_layer_mode: ['gpu_layers', 'ram_bytes', 'gpu_bytes', 'workspace_bytes'],
  batch_size: ['workspace_bytes', 'ubatch_size', 'queue_latency', 'thermal'],
  ubatch_size: ['workspace_bytes', 'batch_size', 'kernels'],
  threads: ['cpu_budget', 'ram_bytes', 'responsiveness'], threads_batch: ['cpu_budget', 'ram_bytes', 'responsiveness'],
  model: ['weights_bytes', 'kv_format', 'context_tokens', 'kernels', 'quality_gates', 'saved_slots'],
  speculative: ['draft_bytes', 'kv_bytes', 'workspace_bytes', 'quality_gates'],
  graphs: ['workspace_bytes', 'kernel_cache_bytes', 'kernels', 'startup_cost'],
  adapters: ['weights_bytes', 'workspace_bytes', 'quality_gates'],
  session_cache_enabled: ['disk_bytes', 'saved_slots'], hardware: ['model', 'context_tokens', 'gpu_layers', 'parallel', 'graphs']
});
const hash = x => crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const integer = x => Number.isSafeInteger(x) && x >= 0;
const positive = x => integer(x) && x > 0;
function affected(keys) {
  const all = new Set(keys), pending = [...keys];
  while (pending.length) for (const key of DEPENDENCIES[pending.shift()] || []) if (!all.has(key)) {all.add(key); pending.push(key);}
  return [...all];
}
function policy(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(k => !Object.hasOwn(DEFAULT_POLICY, k))) throw Error('Unsupported resource policy');
  const p = {...DEFAULT_POLICY, ...input};
  if (!Number.isFinite(p.reserveFraction) || p.reserveFraction < 0 || p.reserveFraction > .90) throw Error('Invalid reserve fraction');
  for (const key of ['ramFloorBytes', 'gpuFloorBytes', 'maxSnapshotAgeMs', 'growthBytes']) if (!integer(p[key])) throw Error('Invalid resource policy ' + key);
  if (p.ramFloorBytes < DEFAULT_POLICY.ramFloorBytes || p.gpuFloorBytes < DEFAULT_POLICY.gpuFloorBytes) throw Error('Platform memory safety floors cannot be reduced');
  if (p.maxSnapshotAgeMs < 1000 || p.maxSnapshotAgeMs > 30000) throw Error('Resource staleness threshold must be 1–30 seconds');
  return p;
}
function geometry(fields = {}) {
  const arch = fields['general.architecture']; if (!arch) return {available: false, reason: 'Architecture metadata unavailable'};
  const get = key => fields[arch + '.' + key], layers = get('block_count'), heads = get('attention.head_count_kv'), embedding = get('embedding_length'), headCount = get('attention.head_count');
  const key = get('attention.key_length') ?? (positive(embedding) && positive(headCount) && embedding % headCount === 0 ? embedding / headCount : null), value = get('attention.value_length') ?? key;
  const hybrid = Object.keys(fields).some(k => k.startsWith(arch + '.ssm.')), interval = get('full_attention_interval') ?? get('attention.full_attention_interval');
  let attentionLayers = layers;
  if (hybrid) {if (!positive(interval) || !positive(layers) || layers % interval) return {available: false, reason: 'Hybrid attention layout is not fully described'}; attentionLayers = layers / interval;}
  if (![attentionLayers, heads, key, value].every(positive)) return {available: false, reason: 'Missing scalar attention dimensions; no KV guess made'};
  return {available: true, arch, layers, attentionLayers, heads, key, value, partial: hybrid, modelLimit: positive(get('context_length')) ? get('context_length') : null,
    slidingWindow: get('attention.sliding_window') ?? null,
    warning: hybrid ? 'Attention KV only; recurrent state and workspace need separate accounting.' : get('attention.sliding_window') ? 'Full-context KV estimate; allocator/sliding-window behavior needs calibration.' : 'Raw attention KV estimate; allocator/workspace accounting is separate.'};
}
function bytesPerToken(g, keyFormat, valueFormat = keyFormat) {
  const k = KV_TYPES[keyFormat], v = KV_TYPES[valueFormat]; if (!g?.available || !k || !v) return null;
  // Quantization blocks are padded for each head row, never across several heads.
  const bytes = g.attentionLayers * g.heads * (Math.ceil(g.key / k.block) * k.bytes + Math.ceil(g.value / v.block) * v.bytes);
  return integer(bytes) ? bytes : null;
}
function poolBudget(pool, p) {
  const total = pool.totalBytes, available = pool.availableBytes;
  if (!positive(total) || !integer(available) || available > total) return {id: pool.id, status: 'unknown', reason: 'Missing or inconsistent physical memory observations'};
  const floor = pool.kind === 'vram' ? p.gpuFloorBytes : p.ramFloorBytes;
  const own = pool.ownResidentVerified === true && integer(pool.ownResidentBytes) && pool.ownResidentBytes <= total - available ? pool.ownResidentBytes : 0;
  const otherUse = total - available - own;
  const growth = Math.max(p.growthBytes, integer(pool.growthBytes) ? pool.growthBytes : 0);
  const platformFloor = Math.max(floor, integer(pool.platformFloorBytes) ? pool.platformFloorBytes : 0);
  const reserve = Math.max(Math.ceil(total * p.reserveFraction), otherUse + growth, platformFloor);
  const explicit = integer(pool.explicitReservationsBytes) ? pool.explicitReservationsBytes : 0;
  let budget = Math.max(0, Math.min(total - reserve - explicit, available + own - platformFloor - explicit));
  if (integer(pool.hardLimitBytes)) budget = Math.min(budget, pool.hardLimitBytes);
  return {id: pool.id, kind: pool.kind, status: 'estimated', totalBytes: total, availableBytes: available, ownResidentCreditBytes: own,
    otherUseBytes: otherUse, reserveBytes: reserve, platformFloorBytes: platformFloor, explicitReservationsBytes: explicit, usableBytes: budget,
    source: pool.source || 'Unknown observation source', measuredPeakBytes: integer(pool.measuredPeakBytes) ? pool.measuredPeakBytes : null};
}
function evaluate(input, {now = Date.now()} = {}) {
  const p = policy(input.policy), current = input.current || {}, proposed = {...current, ...(input.proposed || {})}, engine = input.engine || {}, model = input.model || {};
  const violations = [], unknowns = [], warnings = [], gates = new Set(), add = (list, code, message, settings = []) => list.push({code, message, settings});
  const changed = Object.keys(proposed).filter(k => JSON.stringify(current[k]) !== JSON.stringify(proposed[k]));
  const age = now - Date.parse(input.observedAt || '');
  if (!Number.isFinite(age) || age < -1000 || age > p.maxSnapshotAgeMs || input.stale) add(unknowns, 'stale_inventory', 'Refresh the resource inventory before application.');
  const capabilities = engine.capabilities || {};
  for (const key of changed) {
    const cap = capabilities[key];
    if (!cap || cap.support === 'unknown' || cap.support === 'inferred') add(unknowns, 'capability_unknown', 'Support is not established for ' + key, [key]);
    else if (cap.support === 'unsupported' || cap.applyMode === 'unsupported') add(violations, 'unsupported_setting', 'Engine/build does not support ' + key, [key]);
    if (cap && (cap.type === 'integer' && !Number.isSafeInteger(proposed[key]) || cap.type === 'boolean' && typeof proposed[key] !== 'boolean' || cap.type === 'enum' && typeof proposed[key] !== 'string')) add(violations, 'setting_type', 'Wrong value type for ' + key, [key]);
    if (cap?.options && !cap.options.includes(proposed[key])) add(violations, 'unsupported_value', 'Unsupported ' + key + ' value', [key]);
    if (typeof proposed[key] === 'number' && (!Number.isFinite(proposed[key]) || cap?.type === 'integer' && !Number.isSafeInteger(proposed[key]) || cap?.min != null && proposed[key] < cap.min || cap?.max != null && proposed[key] > cap.max)) add(violations, 'setting_range', key + ' is outside its capability range', [key]);
    if (cap?.qualityChanging) {gates.add('quality'); if (!input.allowQualityChanging) add(violations, 'quality_policy', key + ' needs a separate quality-changing policy', [key]);}
  }
  if (changed.some(k => ['model', 'quantization', 'tokenizer', 'rope_scaling', 'rope_scale', 'yarn_orig_ctx'].includes(k)) && !input.allowQualityChanging) add(violations, 'model_identity_policy', 'Model, weight/tokenizer and context-extrapolation changes require separate authorization.', changed);
  if (proposed.batch_size != null && proposed.ubatch_size != null && proposed.ubatch_size > proposed.batch_size) add(violations, 'batch_dependency', 'Micro-batch cannot exceed logical batch size.', ['batch_size', 'ubatch_size']);
  if ([proposed.kv_format, proposed.kv_key_type, proposed.kv_value_type].filter(Boolean).some(type => !['f16', 'f32', 'bf16'].includes(type))) {
    gates.add('kv_quality'); if (proposed.flash_attention !== true && engine.quantizedKvRequiresFlash) add(violations, 'kv_kernel_dependency', 'Quantized KV requires explicitly supported Flash Attention.', ['kv_format', 'flash_attention']);
    if (changed.some(k => ['kv_format','kv_key_type','kv_value_type'].includes(k)) && !input.allowQualityChanging) add(violations, 'kv_quality_policy', 'Changing KV precision requires an explicit quality policy and validation.', ['kv_format']);
  }
  const slots = proposed.parallel, total = proposed.context_tokens;
  const perSlot = positive(total) && positive(slots) ? engine.contextSemantics === 'total' ? Math.floor(total / slots) : total : null;
  const limits = [model.nativeContextLimit, engine.maxContextPerSlot, input.workload?.maxContextTokens, input.verifiedContextLimit].filter(positive);
  const hardContextLimit = limits.length ? Math.min(...limits) : null;
  if (!hardContextLimit) add(unknowns, 'context_limit_unknown', 'No observed native/model context ceiling is available.');
  if (!perSlot) add(unknowns, 'context_unknown', 'Context and concurrency must be explicitly observed.');
  if (perSlot && hardContextLimit && perSlot > hardContextLimit) add(violations, 'context_limit', 'Proposed per-sequence context exceeds an established model/engine/workload bound.', ['context_tokens', 'parallel']);
  if (perSlot && positive(input.workload?.minContextTokens) && perSlot < input.workload.minContextTokens) add(violations, 'workload_context_floor', 'The proposal would reduce required context.', ['context_tokens', 'parallel']);
  if (positive(input.workload?.minParallel) && (!positive(slots) || slots < input.workload.minParallel)) add(violations, 'workload_concurrency_floor', 'The proposal violates required concurrency.', ['parallel']);
  if (positive(proposed.max_tokens) && perSlot && proposed.max_tokens >= perSlot) add(violations, 'reply_context_dependency', 'Reply reservation must leave input room in every slot.', ['max_tokens', 'context_tokens', 'parallel']);
  if (positive(input.cpuLogicalThreads)) for (const key of ['threads','threads_batch']) if (changed.includes(key) && proposed[key] > input.cpuLogicalThreads) add(violations, 'cpu_thread_budget', key + ' exceeds the observed logical CPU budget.', [key]);
  if (changed.some(k => ['context_tokens', 'parallel', 'kv_format', 'kv_key_type', 'kv_value_type', 'kv_gpu_offload', 'model', 'speculative'].includes(k))) {gates.add('full_context'); gates.add('concurrent_full_context');}
  if (input.savedSlots?.length && changed.some(k => ['kv_format', 'kv_key_type', 'kv_value_type', 'context_tokens', 'parallel', 'model', 'tokenizer', 'rope_scaling', 'rope_scale'].includes(k))) {
    gates.add('saved_slot_compatibility'); if (!input.allowSavedSlotInvalidation) add(violations, 'saved_slot_signature', 'Saved raw KV slots must be preserved; compatibility/invalidation requires explicit authorization.', changed);
  }
  const pools = (input.pools || []).map(pool => poolBudget(pool, p)), aliases = new Map();
  for (const pool of input.pools || []) {aliases.set(pool.id, pool.id); for (const alias of pool.aliases || []) {if (aliases.has(alias) && aliases.get(alias) !== pool.id) add(violations, 'pool_alias_conflict', 'Physical memory aliases overlap inconsistently.'); aliases.set(alias, pool.id);}}
  if (!pools.length) add(unknowns, 'memory_visibility_unknown', 'No physical memory pool has been observed.');
  if (input.topology === 'unknown' || !input.topology) add(unknowns, 'memory_topology_unknown', 'Dedicated versus shared/unified memory is not established.');
  for (const pool of pools) if (pool.status === 'unknown') add(unknowns, 'pool_visibility_unknown', pool.reason, [pool.id]);
  for (const pool of pools) if (pool.availableBytes != null && pool.availableBytes < pool.platformFloorBytes) add(violations, 'platform_floor_pressure', pool.id + ' is already below its protected available-memory floor.', [pool.id]);
  const allocations = new Map(), costs = Object.fromEntries(pools.map(pool => [pool.id, 0]));
  function allocate(term) {
    const id = aliases.get(term.poolId), key = id + ':' + term.id;
    if (!id || !integer(term.bytes)) {add(unknowns, 'allocation_unknown', 'Missing physical allocation bound for ' + term.id); return;}
    if (allocations.has(key)) {if (allocations.get(key) !== term.bytes) add(unknowns, 'overlap_inconsistent', 'Overlapping allocation observations disagree for ' + term.id); return;}
    allocations.set(key, term.bytes); costs[id] += term.bytes;
    if (!integer(costs[id])) add(violations, 'allocation_overflow', 'Memory calculation exceeds safe integer range.');
  }
  for (const term of input.allocations || []) allocate(term);
  const g = model.geometry || geometry(model.fields), bpt = bytesPerToken(g, proposed.kv_key_type || proposed.kv_format, proposed.kv_value_type || proposed.kv_format);
  const alignment = engine.contextAlignment ?? 1, padded = perSlot && positive(alignment) ? Math.ceil(perSlot / alignment) * alignment : null;
  const fragmentation = input.fragmentationFactor ?? 1.10;
  if (!Number.isFinite(fragmentation) || fragmentation < 1 || fragmentation > 4) add(violations, 'invalid_fragmentation', 'Invalid fragmentation/uncertainty allowance.');
  const kvBytes = bpt && padded && positive(slots) ? Math.ceil(bpt * padded * slots * fragmentation) : null;
  const kvPool = proposed.kv_gpu_offload === false ? input.ramPoolId : proposed.kv_gpu_offload === true ? input.gpuPoolId : null;
  if (kvBytes != null && kvPool) allocate({id: 'attention-kv', poolId: kvPool, bytes: kvBytes});
  else add(unknowns, 'kv_allocation_unknown', 'KV geometry, precision, placement or concurrency is unreported.');
  if (g.partial && input.recurrentStateAccounted !== true) add(unknowns, 'recurrent_state_unknown', 'Hybrid recurrent/checkpoint state needs a separate allocation bound.');
  if (input.topology === 'unified' && input.unifiedAccountingComplete !== true) add(unknowns, 'uma_residency_unknown', 'Physical anonymous/driver residency overlap must be accounted on unified memory.');
  if (input.allocationBoundsComplete !== true) add(unknowns, 'peak_allocation_unknown', 'Weights, auxiliary state, graph/allocator residency and overlapping transient peaks are not completely bounded.');
  for (const pool of pools) {
    pool.estimatedPeakBytes = costs[pool.id]; pool.remainingBytes = pool.usableBytes == null ? null : pool.usableBytes - pool.estimatedPeakBytes;
    if (pool.usableBytes != null && pool.estimatedPeakBytes > pool.usableBytes) add(violations, 'memory_budget', pool.id + ' requires ' + pool.estimatedPeakBytes + ' bytes; protected budget is ' + pool.usableBytes + '.', [pool.id, 'context_tokens', 'parallel', 'kv_format']);
  }
  const ranges = {};
  const budget = pools.find(pool => pool.id === aliases.get(kvPool));
  const baseCost = budget ? Math.max(0, costs[budget.id] - (kvBytes || 0)) : null;
  const contextMemoryBound = budget?.usableBytes != null && bpt && positive(slots) ? Math.max(0, Math.floor((budget.usableBytes - baseCost) / bpt / fragmentation / slots / alignment) * alignment) : null;
  const candidateMax = [hardContextLimit, contextMemoryBound].filter(x => integer(x));
  ranges.context_tokens = {min: input.workload?.minContextTokens || 1, max: candidateMax.length ? Math.min(...candidateMax) * (engine.contextSemantics === 'total' ? slots || 1 : 1) : null,
    perSlotMax: candidateMax.length ? Math.min(...candidateMax) : null, step: alignment, status: input.allocationBoundsComplete === true && !unknowns.length ? 'estimated' : 'unknown', source: 'inferint.constraint_solver'};
  ranges.parallel = {min: input.workload?.minParallel || 1, max: budget?.usableBytes != null && bpt && padded ? Math.max(0, Math.floor((budget.usableBytes - baseCost) / bpt / padded / fragmentation)) : null,
    status: input.allocationBoundsComplete === true && !unknowns.length ? 'estimated' : 'unknown', source: 'inferint.constraint_solver'};
  if (Number.isFinite(capabilities.context_tokens?.max) && ranges.context_tokens.max != null) ranges.context_tokens.max = Math.min(ranges.context_tokens.max, capabilities.context_tokens.max);
  if (Number.isFinite(capabilities.parallel?.max) && ranges.parallel.max != null) ranges.parallel.max = Math.min(ranges.parallel.max, capabilities.parallel.max);
  ranges.max_tokens = {min: 1, max: perSlot ? Math.min(perSlot - 1, capabilities.max_tokens?.max ?? Infinity) : null, status: perSlot ? 'context-bound' : 'unknown', source: 'inferint.constraint_solver'};
  if (positive(input.cpuLogicalThreads)) for (const key of ['threads','threads_batch']) ranges[key] = {min: 1, max: Math.min(input.cpuLogicalThreads, capabilities[key]?.max ?? Infinity), status: 'hardware-bound', source: 'inferint.constraint_solver'};
  const supported = violations.some(v => ['unsupported_setting', 'unsupported_value', 'setting_range', 'setting_type', 'context_limit', 'kv_kernel_dependency'].includes(v.code)) ? false : unknowns.some(u => u.code === 'capability_unknown') ? null : true;
  const feasibility = violations.length ? 'infeasible' : unknowns.length ? 'unknown' : 'feasible';
  const manageable = engine.manageable === true && changed.every(k => capabilities[k]?.applyMode && capabilities[k].applyMode !== 'unsupported');
  const snapshotId = hash({observedAt: input.observedAt, hardware: input.hardwareFingerprint, model: model.fingerprint, engine: engine.fingerprint, pools: input.pools, policy: p});
  const qualification = input.qualification, qualificationIdentity = hash({hardware:input.hardwareFingerprint,model:model.fingerprint,engine:engine.fingerprint,policy:p});
  const mandatoryGates = ['health','effective_config','chat','full_context','concurrent_full_context','memory_peak','workload_quality','reproducibility',...gates];
  const qualificationStatus = !qualification?.complete ? 'not-provided' : qualification.configurationHash !== hash(proposed) ? 'configuration-mismatch' : qualification.environmentFingerprint !== qualificationIdentity ? 'environment-mismatch' :
    mandatoryGates.some(gate => !qualification.passedGates?.includes(gate)) ? 'incomplete-gates' : 'qualified';
  return {schema: 'inferint.constraints/1', snapshotId, evaluatedAt: new Date(now).toISOString(), observedAt: input.observedAt || null,
    supported, manageable, feasibility, canApply: feasibility === 'feasible' && manageable,
    automaticApplicationAllowed: feasibility === 'feasible' && manageable && qualificationStatus === 'qualified', qualificationStatus,
    current, proposed, changed, affected: affected(changed), contextPerSlot: perSlot, totalContextTokens: perSlot && positive(slots) ? perSlot * slots : null,
    geometry: g, kvBytesPerTokenPerSequence: bpt, estimatedKvBytes: kvBytes, pools, ranges, requiredGates: [...gates], violations, unknowns, warnings, policy: p,
    fingerprints: {hardware: input.hardwareFingerprint || null, model: model.fingerprint || null, engine: engine.fingerprint || null},
    note: 'Analytical bounds are estimated, not measured reliability or full-context quality qualification.'};
}
module.exports = {DEFAULT_POLICY, KV_TYPES, DEPENDENCIES, affected, geometry, bytesPerToken, poolBudget, evaluate, policy, hash};
