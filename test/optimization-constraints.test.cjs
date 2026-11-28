'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const C = require('../src/optimization/constraints.cjs');
const {CapabilityResolver} = require('../src/optimization/capabilities.cjs');
const G = 1024 ** 3;
function input() {
  const capabilities = Object.fromEntries(['context_tokens','parallel','batch_size','ubatch_size','threads','threads_batch','max_tokens'].map(key => [key, {type:'integer',min:1,max:key === 'parallel'?16:262144,support:'observed',applyMode:'model_reload'}]));
  capabilities.kv_format = {type:'enum',options:['f16','fp8','q8_0'],support:'advertised',applyMode:'model_reload'};
  capabilities.flash_attention = {type:'boolean',support:'observed',applyMode:'model_reload'};
  return {observedAt:new Date().toISOString(),hardwareFingerprint:'hardware',topology:'dedicated',cpuLogicalThreads:16,
    model:{fingerprint:'weights',nativeContextLimit:262144,geometry:{available:true,attentionLayers:24,heads:8,key:128,value:128}},
    engine:{fingerprint:'engine-build',manageable:true,contextSemantics:'per-slot',contextAlignment:256,quantizedKvRequiresFlash:true,capabilities},
    current:{context_tokens:32768,parallel:1,kv_format:'f16',kv_gpu_offload:true,flash_attention:true,batch_size:512,ubatch_size:128,threads:8},
    pools:[{id:'ram',kind:'ram',totalBytes:64*G,availableBytes:60*G},{id:'gpu',kind:'vram',totalBytes:32*G,availableBytes:28*G}],ramPoolId:'ram',gpuPoolId:'gpu',
    allocations:[{id:'weights',poolId:'gpu',bytes:4*G},{id:'persistent-workspace',poolId:'gpu',bytes:G},{id:'overlapping-prefill-scratch',poolId:'gpu',bytes:G}],allocationBoundsComplete:true,recurrentStateAccounted:true};
}
test('C-01 context growth raises peak memory and recomputes dependent concurrency and reply bounds', () => {
  const a = input(), before = C.evaluate(a), after = C.evaluate({...a,proposed:{context_tokens:131072}});
  assert.ok(after.estimatedKvBytes > before.estimatedKvBytes); assert.ok(after.ranges.parallel.max < before.ranges.parallel.max);
  assert.equal(after.ranges.max_tokens.max,131071); assert.ok(after.affected.includes('quality_gates'));
  assert.equal(after.feasibility,'feasible'); assert.equal(after.automaticApplicationAllowed,false);
});
test('C-02 full-length concurrency multiplies KV; native total-context semantics remain distinct', () => {
  const a = input(), one = C.evaluate(a), four = C.evaluate({...a,proposed:{parallel:4}});
  assert.ok(Math.abs(four.estimatedKvBytes - one.estimatedKvBytes*4) <= 4);
  const native = C.evaluate({...a,engine:{...a.engine,contextSemantics:'total'},proposed:{parallel:4}});
  assert.equal(native.contextPerSlot,8192); assert.equal(native.totalContextTokens,32768);
  assert.ok(Math.abs(native.estimatedKvBytes-one.estimatedKvBytes)<=4);
});
test('C-03 supported FP8 changes cost but requires explicit quality policy and kernels', () => {
  const a=input(), f16=C.evaluate(a), f8=C.evaluate({...a,proposed:{kv_format:'fp8'}});
  assert.ok(f8.estimatedKvBytes < f16.estimatedKvBytes); assert.ok(f8.violations.some(x=>x.code==='kv_quality_policy'));
  const allowed=C.evaluate({...a,allowQualityChanging:true,proposed:{kv_format:'fp8'}}); assert.ok(allowed.requiredGates.includes('kv_quality'));
  const noKernel=C.evaluate({...a,allowQualityChanging:true,proposed:{kv_format:'fp8',flash_attention:false}}); assert.ok(noKernel.violations.some(x=>x.code==='kv_kernel_dependency'));
});
test('C-04 unsupported graph capability is rejected with a reason, never treated as feasible', () => {
  const a=input();a.engine.capabilities.graphs={type:'boolean',support:'unsupported',applyMode:'unsupported'};
  const r=C.evaluate({...a,proposed:{graphs:true}});assert.equal(r.supported,false);assert.equal(r.feasibility,'infeasible');assert.ok(r.violations.some(x=>x.code==='unsupported_setting'));
});
test('C-05 UMA aliases deduplicate physical allocations while anonymous and driver allocations coexist', () => {
  const a=input();a.topology='unified';a.unifiedAccountingComplete=true;a.gpuPoolId='gpu-logical';a.pools=[{id:'ram',aliases:['gpu-logical'],kind:'shared',totalBytes:64*G,availableBytes:56*G}];
  a.allocations=[{id:'shared-weights',poolId:'ram',bytes:8*G},{id:'shared-weights',poolId:'gpu-logical',bytes:8*G},{id:'driver-residency',poolId:'gpu-logical',bytes:G}];
  const r=C.evaluate(a);assert.equal(r.pools.length,1);assert.equal(r.pools[0].estimatedPeakBytes,9*G+r.estimatedKvBytes);
  assert.equal(C.evaluate({...a,unifiedAccountingComplete:false}).feasibility,'unknown');
});
test('C-06 a competing GPU allocation makes the exact same proposal infeasible', () => {
  const a=input(), good=C.evaluate({...a,proposed:{context_tokens:131072}});assert.equal(good.feasibility,'feasible');
  a.pools[1].availableBytes=3*G;
  const pressure=C.evaluate({...a,proposed:{context_tokens:131072}});assert.equal(pressure.feasibility,'infeasible');assert.ok(pressure.violations.some(x=>x.code==='memory_budget'));
});
test('C-15 saved raw KV signatures are preserved and incompatible proposals are blocked', () => {
  const a=input();a.savedSlots=[{id:'do-not-overwrite'}];const original=JSON.stringify(a.savedSlots);
  const r=C.evaluate({...a,proposed:{context_tokens:65536}});assert.ok(r.violations.some(x=>x.code==='saved_slot_signature'));assert.equal(JSON.stringify(a.savedSlots),original);
});
test('C-16 an unverified engine build loses ready capabilities until its manifest is resolved', () => {
  const resolver=new CapabilityResolver(), definitions=[{id:'context_tokens',type:'integer',min:1,max:100000,available:true,scope:'reload'}];
  const old=resolver.resolve({kind:'llama.cpp',version:'b11960-8642541b2',definitions,captured:{values:{context_tokens:4096}},manageable:true});
  const newer=resolver.resolve({kind:'llama.cpp',version:'b99999-new',definitions,captured:{values:{context_tokens:4096}},manageable:true});
  assert.equal(old.capabilities.context_tokens.support,'observed');assert.equal(newer.capabilities.context_tokens.support,'unknown');assert.equal(newer.manageable,false);assert.notEqual(old.fingerprint,newer.fingerprint);
});
test('C-18 reserve preferences cannot bypass physical OS floors, even for an already stressed pool', () => {
  assert.throws(()=>C.policy({ramFloorBytes:0}),/cannot be reduced/);
  const a=input();a.policy={reserveFraction:0};a.pools[1].availableBytes=128*1024**2;
  const r=C.evaluate(a);assert.equal(r.feasibility,'infeasible');assert.ok(r.violations.some(v=>v.code==='platform_floor_pressure'));
});
test('quantization block overhead is rounded per head row rather than across different heads', () => {
  assert.equal(C.bytesPerToken({available:true,attentionLayers:1,heads:4,key:80,value:80},'q8_0'),816);
});
test('estimated current KV memory never earns verified resident-memory credit', () => {
  const p=C.policy(),pool={id:'gpu',kind:'vram',totalBytes:16*G,availableBytes:8*G,ownResidentBytes:4*G};
  const estimated=C.poolBudget(pool,p),verified=C.poolBudget({...pool,ownResidentVerified:true},p);
  assert.equal(estimated.ownResidentCreditBytes,0);assert.equal(verified.ownResidentCreditBytes,4*G);assert.ok(verified.usableBytes>estimated.usableBytes);
});
test('missing/stale probes and incomplete peak/recurrent accounting stay Unknown rather than ready', () => {
  const a=input();assert.equal(C.evaluate({...a,observedAt:new Date(Date.now()-60000).toISOString()}).feasibility,'unknown');
  assert.equal(C.evaluate({...a,allocationBoundsComplete:false}).automaticApplicationAllowed,false);
  assert.ok(C.evaluate({...a,model:{...a.model,geometry:{...a.model.geometry,partial:true}},recurrentStateAccounted:false}).unknowns.some(x=>x.code==='recurrent_state_unknown'));
});
test('dependency invalidation is transitive, finite and leaves the proposed configuration untouched', () => {
  const a=input();a.proposed={context_tokens:65536};const before=JSON.stringify(a);const r=C.evaluate(a);
  assert.ok(r.affected.includes('parallel'));assert.ok(r.affected.includes('max_tokens'));assert.equal(JSON.stringify(a),before);
});
test('all overlapping persistent and transient allocations count toward the peak', () => {
  const a=input(),withScratch=C.evaluate(a);a.allocations=a.allocations.filter(x=>x.id!=='overlapping-prefill-scratch');
  assert.equal(withScratch.pools[1].estimatedPeakBytes-C.evaluate(a).pools[1].estimatedPeakBytes,G);
});
test('a typed/API proposal cannot bypass batch, reply reservation or logical CPU constraints', () => {
  const a=input();assert.ok(C.evaluate({...a,proposed:{ubatch_size:1024}}).violations.some(x=>x.code==='batch_dependency'));
  assert.ok(C.evaluate({...a,proposed:{max_tokens:32768}}).violations.some(x=>x.code==='reply_context_dependency'));
  assert.ok(C.evaluate({...a,proposed:{threads:17}}).violations.some(x=>x.code==='cpu_thread_budget'));
  assert.ok(C.evaluate({...a,proposed:{parallel:'4'}}).violations.some(x=>x.code==='setting_type'));
});
test('model context limits intersect engine and workload bounds without enabling extrapolation', () => {
  const a=input();a.workload={maxContextTokens:65536};
  const r=C.evaluate({...a,proposed:{context_tokens:131072}});assert.ok(r.violations.some(x=>x.code==='context_limit'));assert.equal(r.ranges.context_tokens.max,65536);
});
test('separate GPUs never lend one another unaccounted free memory', () => {
  const a=input();a.pools.push({id:'gpu-2',kind:'vram',totalBytes:80*G,availableBytes:79*G});a.pools[1].availableBytes=2*G;
  const r=C.evaluate(a);assert.equal(r.feasibility,'infeasible');assert.ok(r.violations.some(v=>v.code==='memory_budget'&&v.settings.includes('gpu')));
});
test('monotone linear KV costs and calculated envelopes hold across context/concurrency combinations', () => {
  for(const n of [1,2,4]){let previous=0;for(const context of [4096,8192,16384,32768]){const a=input(),r=C.evaluate({...a,proposed:{context_tokens:context,parallel:n}});assert.ok(r.estimatedKvBytes>=previous);previous=r.estimatedKvBytes;assert.ok(r.ranges.context_tokens.perSlotMax<=262144);}}
});
