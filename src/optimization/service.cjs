'use strict';
const fs = require('node:fs'), fsp = require('node:fs/promises'), path = require('node:path'), crypto = require('node:crypto');
const constraints = require('./constraints.cjs');
const {CapabilityResolver} = require('./capabilities.cjs');
const {readGguf} = require('../context/metadata.cjs');
const {PlatformAdapter} = require('../platform.cjs');
const S = require('../runner-settings.cjs');
const RESOURCE_KEYS = new Set([...Object.keys(constraints.DEPENDENCIES), 'kv_key_type', 'kv_value_type', 'flash_attention']);
const legacyKeys = {'model.context_tokens': 'context_tokens', 'runner.parallel': 'parallel', 'runner.threads': 'threads', 'model.kv_format': 'kv_format', 'model.kv_key_type': 'kv_key_type', 'model.kv_value_type': 'kv_value_type'};
const val = x => x?.value ?? null;
function observation(value, source, at, reason = null) {return {value: value ?? null, source, timestamp: at, confidence: value == null ? 'unknown' : 'observed', authority: 'current-user read-only probe', reason: value == null ? reason || 'Not observed' : null};}
class ResourceService {
  constructor({store, getEnvironment = () => ({}), getControl = () => null, platform = new PlatformAdapter(), calibration = () => null}) {
    Object.assign(this, {store, getEnvironment, getControl, platform, calibration}); this.resolver = new CapabilityResolver(); this.artifacts = new Map(); this.snapshots = new Map(); this.last = new Map();
    this.root = path.join(store.root, 'resource-plans'); fs.mkdirSync(this.root, {recursive: true});
  }
  async artifact(file) {
    if (!file || !path.isAbsolute(file)) return {fingerprint: null, reason: 'No observed absolute model artifact path'};
    const real = await fsp.realpath(file), stat = await fsp.stat(real); if (!stat.isFile()) throw Error('Model artifact is not a regular file');
    const signature = [real, stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join('|');
    if (this.artifacts.has(signature)) return this.artifacts.get(signature);
    const task = (async () => {
      const h = crypto.createHash('sha256'); for await (const chunk of fs.createReadStream(real)) h.update(chunk);
      const after = await fsp.stat(real); if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs || after.ino !== stat.ino) throw Error('Model artifact changed during fingerprinting');
      let metadata = null; try {metadata = readGguf(real,{allowExtensionless:true});} catch {}
      return {path: real, fingerprint: h.digest('hex'), bytes: stat.size, modifiedAt: stat.mtimeMs, fields: metadata?.fields || {},
        source: 'SHA-256 of the artifact at the observed model/configuration path; not independent certification of loaded weights', completeMetadata: metadata?.complete || false};
    })();
    this.artifacts.set(signature, task); if (this.artifacts.size > 8) this.artifacts.delete(this.artifacts.keys().next().value);
    try {return await task;} catch (e) {this.artifacts.delete(signature); throw e;}
  }
  async collect({base, model, binding = null, captured = null, definitions = null, profile = null, fresh = false}) {
    const control = this.getControl(); if (!binding && !profile) binding = control?.binding(base, model);
    captured ||= binding && control?.observations.get(binding.id)?.captured || binding?.lastKnown || {};
    const environment = this.getEnvironment(), env = environment.observation || environment.approved;
    let telemetry = environment.telemetry;
    if (fresh || !telemetry || telemetry.stale || Date.now() - Date.parse(telemetry.at) > 2000) telemetry = {...await this.platform.sample(), stale: false};
    const age = Date.now() - Date.parse(env?.hardware?.at || '');
    const hardware = !fresh && Number.isFinite(age) && age <= 15000 ? env.hardware : await this.platform.inventory({refresh: fresh || !this.platform.staticInventory || Date.now() - Date.parse(this.platform.staticInventory.at) > 15000});
    const connection = this.store.state.connections.find(c => c.base === base) || {};
    const now = telemetry.at || new Date().toISOString();
    const hardwareFingerprint = constraints.hash({machine: this.store.state.machineId, platform: hardware.platform, release: hardware.release, arch: hardware.arch,
      cpu: val(hardware.cpu), logicalCPUs: val(hardware.logicalCPUs), ramTotalBytes: val(telemetry.ramTotalBytes), gpus: telemetry.gpus?.map(g => ({id: g.id, vendor: g.vendor, name: val(g.name), total: val(g.memoryTotalBytes), driver: val(g.driver)}))});
    const args = captured.recipe?.args || profile?.args || (env?.endpoint?.base === base ? env.process?.arguments?.value : []) || [];
    let file = captured.artifactPath || S.readFlag(args, ['--model', '-m', '--native']).value;
    if (!file && profile && S.kindOf(profile, connection) === 'strata') {
      try {const config = JSON.parse(fs.readFileSync(S.configPath(profile), 'utf8').replace(/^\uFEFF/, '')); file = S.readFlag(config.args || [], ['--native', '--model', '-m']).value;} catch {}
    }
    let artifact; try {artifact = {...await this.artifact(file),observedPath:file};} catch (e) {artifact = {fingerprint: null, fields: {}, reason: e.message};}
    const fields = artifact.fields || connection.native?.shows?.[model]?.model_info || {};
    const g = constraints.geometry(fields);
    const kind = binding?.kind || profile && S.kindOf(profile, connection) || connection.kind || 'openai-compatible';
    const defs = definitions || (binding ? control.view(base, model).settings : []);
    const engine = this.resolver.resolve({kind, version: captured.version || connection.version, captured, definitions: defs, manageable: !!binding});
    let executable = null; try {if (captured.recipe?.command) executable = await this.artifact(captured.recipe.command);} catch {}
    engine.reportedFingerprint = engine.fingerprint; engine.executableSha256 = executable?.fingerprint || null;
    let dependencies=null;try{if(captured.recipe&&this.calibration.dependencies&&(kind!=='llama.cpp'||/^b11960(?:-|$)/.test(engine.version||'')))dependencies=await this.calibration.dependencies(captured.recipe);}catch{}
    engine.dependencyFingerprint=dependencies;
    engine.fingerprint = constraints.hash({reported: engine.reportedFingerprint, executable: engine.executableSha256,...(dependencies?{dependencies}:{})});
    const pools = [{id: 'ram', kind: 'ram', totalBytes: val(telemetry.ramTotalBytes), availableBytes: val(telemetry.ramAvailableBytes), source: telemetry.ramAvailableBytes?.source || 'OS memory probe'}];
    const gpus = telemetry.gpus || []; let topology = 'unknown';
    // Treat dedicated NVIDIA VRAM as distinct. Unverified integrated/shared memory is not added to RAM.
    if (gpus.length && gpus.every(gpu => gpu.vendor === 'NVIDIA' && val(gpu.memoryTotalBytes) != null && !/GB10|Spark|Jetson|Tegra|Orin|Grace/i.test(val(gpu.name) || ''))) {
      topology = 'dedicated';
      for (const gpu of gpus) pools.push({id: gpu.id, kind: 'vram', totalBytes: val(gpu.memoryTotalBytes), availableBytes: val(gpu.memoryTotalBytes) == null || val(gpu.memoryUsedBytes) == null ? null : val(gpu.memoryTotalBytes) - val(gpu.memoryUsedBytes), source: gpu.memoryUsedBytes?.source});
    }
    const current = {...captured.values, ...(binding?.overrides || {})};
    if (!gpus.length && current.gpu_layers === 0 && current.kv_gpu_offload === false) topology = 'cpu-only';
    if (!current.parallel && kind === 'llama.cpp' && connection.props?.total_slots) current.parallel = connection.props.total_slots;
    if (!current.context_tokens && captured.context) current.context_tokens = engine.contextSemantics === 'total' && current.parallel ? captured.context * current.parallel : captured.context;
    const sourceObservations = {cpu: observation(val(hardware.cpu), hardware.cpu?.source || 'OS inventory', hardware.at),
      isa: observation(val(hardware.avx2), hardware.avx2?.source || 'OS inventory', hardware.at),
      ram: observation({totalBytes: val(telemetry.ramTotalBytes), availableBytes: val(telemetry.ramAvailableBytes)}, 'Live OS memory', now),
      gpus: gpus.map(gpu => ({id: gpu.id, name: observation(val(gpu.name),gpu.name?.source||'GPU inventory',gpu.name?.at||now), driver: observation(val(gpu.driver),gpu.driver?.source||'GPU inventory',gpu.driver?.at||now),
        memory: {total: observation(val(gpu.memoryTotalBytes),gpu.memoryTotalBytes?.source||'GPU memory',gpu.memoryTotalBytes?.at||now), used: observation(val(gpu.memoryUsedBytes),gpu.memoryUsedBytes?.source||'GPU memory',gpu.memoryUsedBytes?.at||now)},
        temperature: observation(val(gpu.temperatureC),gpu.temperatureC?.source||'Platform probe',gpu.temperatureC?.at||now,'No temperature observation'), power: observation(val(gpu.powerWatts),gpu.powerWatts?.source||'Platform probe',gpu.powerWatts?.at||now,'No power observation')})),
      topology: observation(topology === 'unknown' ? null : topology, 'Physical pool classification', now, 'Shared/unified memory residency is not independently established'),
      measuredBandwidth: observation(null, 'No bandwidth calibration', now), measuredCompute: observation(null, 'No compute calibration', now),
      serviceMemoryLimits: observation(null, 'No calibrated container/service budget', now, 'Process/container quotas are not established by host RAM alone'),
      unifiedResidency: observation(null, 'No deduplicated process/driver residency provider', now, 'Host available RAM alone does not establish UMA residency'),
      artifact: observation(artifact.fingerprint, artifact.source || 'No artifact probe', now, artifact.reason), engine: observation(engine.version, 'Versioned adapter and observed runner', now),
      executable: observation(engine.executableSha256,'SHA-256 of observed executable where exposed; runtime dependency closure is not certified',now),
      os: observation({platform:hardware.platform,release:hardware.release,arch:hardware.arch},'OS inventory',hardware.at)};
    const modelInfo = {id: model, fingerprint: artifact.fingerprint || null, fields, geometry: g, nativeContextLimit: g.modelLimit || captured.modelLimit || null};
    const fingerprint = constraints.hash({hardwareFingerprint, model: modelInfo.fingerprint, modelId: model, engine: engine.fingerprint, manifest: engine.manifestId, policy: constraints.policy(this.store.state.resourcePolicy)});
    const snapshot = {schema: 'inferint.inventory/1', id: constraints.hash({fingerprint, at: now, pools, current}), fingerprint, observedAt: now, stale: !!telemetry.stale,
      base, model: modelInfo, engine, hardwareFingerprint, topology, pools, ramPoolId: 'ram', gpuPoolId: pools.filter(p => p.kind === 'vram').length === 1 ? pools.find(p => p.kind === 'vram').id : null,
      current, artifact, recipe:captured.recipe || null, processId:captured.recipe?.pid || null, cpuLogicalThreads: val(hardware.logicalCPUs), observations: sourceObservations, source: 'InferInt-owned read-only probes; missing capabilities remain Unknown',
      authority: binding ? {manageable: true, bindingId: binding.id, scope: binding.authority?.mode} : {manageable: false, reason: 'No approved control binding; recommendations only'},
      allocationBoundsComplete: false, allocations: [], recurrentStateAccounted: false};
    const stamp = value => {if (!value || typeof value !== 'object') return; if (Object.hasOwn(value,'value') && value.source) value.snapshot_id = snapshot.id; else for (const child of Object.values(value)) stamp(child);}; stamp(snapshot.observations);
    for (const cap of Object.values(engine.capabilities)) {cap.snapshot_id=snapshot.id;cap.timestamp=now;cap.authority='Versioned adapter plus observed API/process evidence';}
    if (!['127.0.0.1','localhost','[::1]'].includes(new URL(base).hostname)) {
      snapshot.pools = []; snapshot.topology = 'unknown'; snapshot.gpuPoolId = snapshot.ramPoolId = null;
      snapshot.authority = {manageable:false,reason:'Remote/inference-only endpoint; local host probes are not remote hardware observations'};
    }
    snapshot.savedSlots = this.store.state.chats.filter(chat => this.store.state.connections.find(c => c.id === chat.connectionId)?.base === base && chat.model === model)
      .flatMap(chat => (this.store.state.sessionStates?.[chat.id] || []).filter(s => s.native?.bytes > 0 || s.native?.status === 'saved').map(s => ({id: s.id, chatId: chat.id, evidence: 'Saved native-state index; compatibility requires revalidation'})));
    if (artifact.bytes) {
      const gpu = current.gpu_layer_mode === 'all' || typeof current.gpu_layers === 'number' && current.gpu_layers > 0;
      snapshot.allocations.push({id: 'model-file-upper-bound', poolId: 'ram', bytes: artifact.bytes});
      if (gpu && snapshot.gpuPoolId) snapshot.allocations.push({id: 'model-file-upper-bound', poolId: snapshot.gpuPoolId, bytes: artifact.bytes});
    }
    const calibrated = await this.calibration(snapshot);
    if (calibrated && calibrated.fingerprint === snapshot.fingerprint && constraints.hash(calibrated.current) === constraints.hash(current)) {
      for (const key of ['allocations', 'allocationBoundsComplete', 'recurrentStateAccounted', 'unifiedAccountingComplete', 'fragmentationFactor','calibration']) if (Object.hasOwn(calibrated, key)) snapshot[key] = calibrated[key];
    }
    const inventoryFacts={model:{id:model,fingerprint:modelInfo.fingerprint,geometry:g,nativeContextLimit:modelInfo.nativeContextLimit,weightBytes:artifact.bytes || null},
      engine:{id:engine.id,version:engine.version,manifestId:engine.manifestId,fingerprint:engine.fingerprint,executableSha256:engine.executableSha256,capabilities:Object.values(engine.capabilities).map(c=>({id:c.key,type:c.type,min:c.min ?? null,max:c.max ?? null,options:c.options || null,support:c.support,applyMode:c.applyMode}))},
      hardware:{fingerprint:hardwareFingerprint,platform:hardware.platform,release:hardware.release,arch:hardware.arch,cpu:{name:val(hardware.cpu)},logicalThreads:val(hardware.logicalCPUs),devices:gpus.map(g=>({id:g.id,name:val(g.name),driver:val(g.driver),totalBytes:val(g.memoryTotalBytes)}))},
      current,topology,manageable:snapshot.authority.manageable};
    const inventoryId=constraints.hash({kind:'inventory',facts:inventoryFacts});this.inventoryEvidenceIds ||= new Set();
    if(!this.inventoryEvidenceIds.has(inventoryId)) {const evidence=require('../observability/journal.cjs').observe(this.store.root,'environment.inventory',inventoryFacts,{id:inventoryId,source:'inventory-probes',context:{modelFingerprint:modelInfo.fingerprint,engineFingerprint:engine.fingerprint,hardwareFingerprint,baselineHash:constraints.hash(current)}});if(evidence){this.inventoryEvidenceIds.add(inventoryId);if(this.inventoryEvidenceIds.size>128)this.inventoryEvidenceIds.delete(this.inventoryEvidenceIds.values().next().value);}}
    snapshot.inventoryEvidenceId=this.inventoryEvidenceIds.has(inventoryId)?inventoryId:null;
    this.snapshots.set(snapshot.id, snapshot); if (this.snapshots.size > 128) this.snapshots.delete(this.snapshots.keys().next().value);
    return snapshot;
  }
  evaluateSnapshot(snapshot, patch = {}, options = {}) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch) || Object.keys(patch).length > 64) throw Error('Invalid configuration proposal');
    const scoped=snapshot.calibration;
    if(scoped?.method?.startsWith('pinned-dense-fixed-shape')){const next={...snapshot.current,...patch},omit=o=>Object.fromEntries(Object.entries(o).filter(([k])=>!['threads','threads_batch'].includes(k)));if(constraints.hash(omit(next))!==constraints.hash(omit(snapshot.current))||next.threads>scoped.maxThreads||next.threads_batch>scoped.maxThreadsBatch)snapshot={...snapshot,allocationBoundsComplete:false,recurrentStateAccounted:false,calibration:null};}
    let allocations = snapshot.allocations;
    if (!snapshot.allocationBoundsComplete && snapshot.artifact.bytes) {
      const values = {...snapshot.current, ...patch}; allocations = [{id: 'model-file-upper-bound', poolId: 'ram', bytes: snapshot.artifact.bytes}];
      if ((values.gpu_layer_mode === 'all' || values.gpu_layer_mode === 'auto' || values.gpu_layers > 0) && snapshot.gpuPoolId) allocations.push({id: 'model-file-upper-bound', poolId: snapshot.gpuPoolId, bytes: snapshot.artifact.bytes});
    }
    const result = constraints.evaluate({...snapshot, allocations, proposed: patch, policy: this.store.state.resourcePolicy || {},
      allowQualityChanging: options.manual === true, savedSlots: snapshot.savedSlots || [], allowSavedSlotInvalidation: options.allowSavedSlotInvalidation === true});
    result.inventorySnapshotId = snapshot.id; result.environmentFingerprint = snapshot.fingerprint;
    return result;
  }
  async evaluate({base, model, patch = {}, expectedSnapshotId = null, fresh = false, ...options}) {
    const snapshot = await this.collect({base, model, fresh});
    if (expectedSnapshotId) {
      const old = this.snapshots.get(expectedSnapshotId);
      if (!old || old.fingerprint !== snapshot.fingerprint || Date.now() - Date.parse(old.observedAt) > constraints.policy(this.store.state.resourcePolicy).maxSnapshotAgeMs) throw Error('Environment snapshot expired or hardware/model/engine changed; evaluate again');
    }
    const evaluation={inventory: snapshot, constraints: this.evaluateSnapshot(snapshot, patch, options)};
    const evidence=this.recordEvaluation(evaluation);evaluation.evidenceId=evidence?.id || null;
    if(evidence&&this.suggestions)this.suggestions.assessment(evaluation,evidence.id);
    return evaluation;
  }
  identityFor(base,model) {
    const snapshots=[...this.snapshots.values()].filter(s=>s.base===base&&s.model.id===model),s=snapshots.at(-1);
    return s?{modelFingerprint:s.model.fingerprint,engineFingerprint:s.engine.fingerprint,hardwareFingerprint:s.hardwareFingerprint,baselineHash:constraints.hash(s.current),snapshotId:s.id,inventoryEvidenceId:s.inventoryEvidenceId,pid:s.processId,identityAgeMs:Date.now()-Date.parse(s.observedAt)}:{modelFingerprint:null,engineFingerprint:null,hardwareFingerprint:null};
  }
  recordEvaluation({inventory:s,constraints:c}) {
    return require('../observability/journal.cjs').observe(this.store.root,'resources.evaluated',{feasibility:c.feasibility,manageable:c.manageable,supported:c.supported,current:c.current,proposed:c.proposed,pools:c.pools,estimatedKvBytes:c.estimatedKvBytes,violations:c.violations.map(v=>({code:v.code})),unknowns:c.unknowns.map(v=>({code:v.code})),requiredGates:c.requiredGates},
      {context:{...this.identityFor(s.base,s.model.id),snapshotId:s.id,baselineHash:constraints.hash(c.current),candidateHash:constraints.hash(c.proposed)},source:'shared-constraint-solver',confidence:c.feasibility==='feasible'?'estimated':'inferred'});
  }
  async guard(binding, before, changes, {automatic = false, fresh = false, action = 'apply', expectedEnvironmentFingerprint = null} = {}) {
    if (action === 'unload' || !['load', 'reload'].includes(action) && !Object.keys(changes).some(k => RESOURCE_KEYS.has(k))) return [];
    const snapshot = await this.collect({base: binding.base, model: binding.model, binding, captured: before, fresh});
    if (expectedEnvironmentFingerprint && expectedEnvironmentFingerprint !== snapshot.fingerprint) throw Error('Hardware, model artifact, engine or resource policy changed after staging; evaluate again');
    const result = this.evaluateSnapshot(snapshot, changes, {manual: !automatic});
    this.recordEvaluation({inventory:snapshot,constraints:result});
    if (result.violations.length) throw Object.assign(new Error('Resource constraints: ' + result.violations.map(v => v.message).join(' ')), {resourceResult: result});
    if (automatic && result.feasibility !== 'feasible') throw Object.assign(new Error('Automatic application refused: resource feasibility is Unknown.'), {resourceResult: result});
    if (automatic && !result.automaticApplicationAllowed) throw Object.assign(new Error('Automatic application refused: required performance/quality/stability qualification is not available.'), {resourceResult: result});
    this.last.set(binding.id, result);
    const warnings = [...result.unknowns.map(r => r.message), ...result.requiredGates.map(gate => 'Validation gate required: ' + gate)];
    warnings.resourcePreflight = result;
    return warnings;
  }
  transition(phase, {binding, plan, job}) {
    const b = binding, file = path.join(this.root, constraints.hash({base: b.base, model: b.model}) + '.json');
    let state = {}; try {state = JSON.parse(fs.readFileSync(file, 'utf8'));} catch {}
    state.schema = 'inferint.configuration-state/1'; state.bindingId = b.id; state.updated = new Date().toISOString(); state.phase = phase;
    if (plan) {state.desired_config = {...plan.before.values, ...plan.generation, ...plan.changes}; state.staged_config = state.desired_config; state.previewToken = plan.token; state.stagedAt = new Date(plan.created).toISOString(); state.preflight_result = plan.resourcePreflight || null;}
    if (job) {
      state.transactionId = job.id; state.observed_config = phase === 'rolled-back' ? job.before.values : job.verification?.values || null;
      state.verified_config = phase === 'committed' && job.verification ? {values: job.verification.values || null, verification: job.verification, resourceFeasibility: job.resourcePreflight?.feasibility || 'unknown', scope: 'Effective settings only; quality/full-context qualification separate'} : state.verified_config || null;
      state.rollback_config = {values: job.before.values, source: 'Observed working configuration before transaction', qualification: 'not independently quality-qualified'};
      if (phase === 'committed' || phase === 'rolled-back') state.staged_config = null;
    }
    state.last_known_good ||= null; // P1 may set this only after all qualification gates pass.
    require('../core.cjs').atomic(file, state);
  }
  status(base, model) {
    const file = path.join(this.root, constraints.hash({base, model}) + '.json');
    let state = {}; try {state = JSON.parse(fs.readFileSync(file, 'utf8'));} catch {}
    return {...state, latestConstraints: this.last.get(this.getControl()?.binding(base, model)?.id) || null,
      stagedNeedsReevaluation: !!state.staged_config && (!this.getControl()?.plans?.has(state.previewToken) || Date.now() - Date.parse(state.stagedAt) > 300000)};
  }
  setPolicy(value) {
    this.store.state.resourcePolicy = constraints.policy(value); this.snapshots.clear(); this.last.clear(); this.store.save();
    this.store.audit('resources.policy-changed', {policy: this.store.state.resourcePolicy}); return this.store.state.resourcePolicy;
  }
  async evaluateProfile(profile, connection = {}, changes = [], {fresh = false} = {}) {
    const kind = S.kindOf(profile, connection), schema = S.schema(profile, connection, {}), values = {}, declared = {}, definitions = [];
    for (const d of schema.settings) {
      const key = legacyKeys[d.id]; if (!key) continue;
      if (d.current != null) values[key] = d.current;
      if (d.configured != null) declared[key] = d.configured;
      definitions.push({id: key, type: d.type === 'enum' ? 'enum' : 'integer', min: d.validRange?.min, max: d.validRange?.max, options: d.validRange?.options, available: true, scope: 'reload'});
    }
    if (kind === 'llama.cpp') {
      values.kv_format = values.kv_key_type && values.kv_key_type === values.kv_value_type ? values.kv_key_type : null;
      const gpu = S.readFlag(profile.args || [], ['--gpu-layers', '--n-gpu-layers', '-ngl']).value;
      values.gpu_layer_mode = gpu === 'all' ? 'all' : gpu !== null ? 'custom' : null; values.gpu_layers = gpu !== null && Number.isFinite(Number(gpu)) ? Number(gpu) : null;
      declared.gpu_layer_mode = values.gpu_layer_mode; declared.gpu_layers = values.gpu_layers;
      for (const [key, flags] of [['batch_size', ['--batch-size','-b']], ['ubatch_size', ['--ubatch-size','-ub']], ['threads_batch', ['--threads-batch','-tb']]]) {
        const raw = S.readFlag(profile.args || [], flags).value;
        if (raw !== null) declared[key] = Number(raw);
        definitions.push({...require('../../schemas/performance-settings.json').find(d => d.id === key), available: true});
      }
      const offload = (profile.args || []).filter(arg => ['--kv-offload','-kvo','--no-kv-offload','-nkvo'].includes(arg)).at(-1);
      if (offload) declared.kv_gpu_offload = ['--kv-offload','-kvo'].includes(offload);
      const flash = S.readFlag(profile.args || [], ['--flash-attn','-fa']).value;
      if (flash === 'on' || flash === 'off') declared.flash_attention = flash === 'on';
      if (declared.kv_key_type && declared.kv_key_type === declared.kv_value_type) declared.kv_format = declared.kv_key_type;
      definitions.push({id:'gpu_layer_mode',type:'enum',options:['custom','all','auto'],available:true,scope:'reload'}, {id:'gpu_layers',type:'integer',min:0,max:256,available:true,scope:'reload'}, {id:'kv_gpu_offload',type:'boolean',available:true,scope:'reload'}, {id:'flash_attention',type:'boolean',available:true,scope:'reload'}, {id:'kv_format',type:'enum',options:['f16','q8_0','q4_0'],available:true,scope:'reload'});
    }
    const proposed = {...Object.fromEntries(Object.entries(declared).filter(([, value]) => value != null)), ...Object.fromEntries(changes.filter(c => legacyKeys[c.id]).map(c => [legacyKeys[c.id], c.to]))};
    const snapshot = await this.collect({base: profile.base, model: connection.models?.[0]?.id || 'profile-not-yet-loaded', profile, captured: {values, model: connection.models?.[0]?.id, version: connection.version, context: connection.context}, definitions, fresh});
    const result = this.evaluateSnapshot(snapshot, proposed, {manual: true});
    this.recordEvaluation({inventory:snapshot,constraints:result});
    if (result.violations.length) throw Object.assign(new Error('Resource constraints: ' + result.violations.map(v => v.message).join(' ')), {resourceResult: result});
    return result;
  }
}
module.exports = {ResourceService, RESOURCE_KEYS, legacyKeys, observation};
