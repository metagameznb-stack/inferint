'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Suggestions,GATES}=require('../src/optimization/suggestions.cjs'),{hash}=require('../src/observability/journal.cjs');
function fixture(t,{candidateMs=800,ttft=100,missingGate=null,failSample=false,sample=(detail)=>detail,at}={}) {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-suggestions-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));let previews=0,changed=false,unknown=false;
 const current={context_tokens:4096,parallel:1,threads:4},patch={threads:6},identity={modelFingerprint:hash('model'),engineFingerprint:hash('engine'),hardwareFingerprint:hash('hardware'),workloadHash:hash('workload'),baselineHash:hash(current),candidateHash:hash({...current,...patch})};
 const assessed={current,proposed:{...current,...patch},environmentFingerprint:hash('environment'),feasibility:'feasible',manageable:true,requiredGates:[]};
 const s=new Suggestions({store:{root},resources:{evaluate:async()=>({inventory:{model:{fingerprint:identity.modelFingerprint},engine:{fingerprint:identity.engineFingerprint},hardwareFingerprint:changed?hash('changed'):identity.hardwareFingerprint},constraints:{...assessed,feasibility:unknown?'unknown':'feasible'}})},getControl:()=>({binding:()=>({id:'binding'}),sync:async()=>({online:true}),preview:async()=>{previews++;return {token:'fixture-preview',resourcePreflight:assessed};}})});
 const evidence=[];for(const phase of ['control-before','candidate','control-after'])for(let n=0;n<6;n++)evidence.push(s.journal.append('experiment.sample',sample({experimentId:'trial-1',phase,patch,base:'http://127.0.0.1:1234',model:'fixture',success:!(failSample&&phase==='candidate'&&n===0),tokenCountSource:'server-usage',completionTokens:101,decodeMs:phase==='candidate'?candidateMs:1000,ttftMs:phase==='candidate'?ttft:100},n),{context:identity,source:'benchmark-worker',...(at?{at}:{})}).id);
 for(const gate of GATES.filter(g=>g!==missingGate))evidence.push(s.journal.append('experiment.gate',{experimentId:'trial-1',gate,passed:true,configurationHash:identity.candidateHash},{context:identity,source:'validation-worker'}).id);
 return {s,evidence,identity,assessed,previews:()=>previews,change:()=>{changed=true;},unknown:()=>{unknown=true;}};
}

test('invalid, expired and future timestamps cannot qualify experiment evidence',t=>{
 for(const at of ['invalid-date',new Date(Date.now()-8*86400000).toISOString(),new Date(Date.now()+60000).toISOString()]){const f=fixture(t,{at});assert.throws(()=>f.s.review(f.evidence),/timestamp|expired/);}
});

test('fractional counts, unknown phases and inconsistent sample patches cannot be dropped from qualification',t=>{
 for(const change of [{completionTokens:100.5},{completionTokens:Number.MAX_SAFE_INTEGER+1},{phase:'warm-up'},{patch:null},{patch:{threads:7}},{base:'http://127.0.0.1:9999'},{model:'other'}]){const f=fixture(t,{sample:(d,n)=>n===0&&d.phase==='candidate'?{...d,...change}:d});const r=f.s.review(f.evidence);assert.equal(r.state,'inconclusive');assert.equal(r.code,'failed_or_unreliable_sample');}
});

test('a candidate beating both controls remains inconclusive when decode or latency baselines drift',t=>{
 for(const change of [{decodeMs:1100},{decodeMs:900},{ttftMs:110}]){const f=fixture(t,{sample:d=>d.phase==='control-after'?{...d,...change}:d}),r=f.s.review(f.evidence);assert.ok(r.gain>.05);assert.equal(r.code,'baseline_drift');assert.equal(r.state,'inconclusive');}
 const stable=fixture(t,{sample:d=>d.phase==='control-after'?{...d,ttftMs:105}:d});assert.equal(stable.s.review(stable.evidence).state,'validated');
});

function addGate(f,gate,passed=true,configurationHash=f.identity.candidateHash){f.evidence.push(f.s.journal.append('experiment.gate',{experimentId:'trial-1',gate,passed,configurationHash},{context:f.identity}).id);}

test('fresh solver requirements block staging until their candidate-bound gates pass',async t=>{
 const f=fixture(t);f.assessed.requiredGates=['saved_slot_compatibility'];let r=f.s.review(f.evidence);await assert.rejects(f.s.stage(r.id),/validation gates/);assert.equal(f.previews(),0);assert.equal(f.s.get(r.id).state,'inconclusive');
 addGate(f,'saved_slot_compatibility',true,hash('wrong-configuration'));r=f.s.review(f.evidence);await assert.rejects(f.s.stage(r.id),/validation gates/);
 addGate(f,'saved_slot_compatibility');r=f.s.review(f.evidence);assert.equal((await f.s.stage(r.id)).state,'staged');
});

test('failed additional gates cannot be hidden by a later success',async t=>{
 const f=fixture(t);f.assessed.requiredGates=['kv_quality'];addGate(f,'kv_quality',false);addGate(f,'kv_quality');const r=f.s.review(f.evidence);await assert.rejects(f.s.stage(r.id),/validation_gate_failed/);assert.equal(f.previews(),0);
});

test('a new preview requirement invalidates the token before recording a staged suggestion',async t=>{
 const f=fixture(t),r=f.s.review(f.evidence),control=f.s.getControl(),preview=control.preview;control.plans=new Map();control.preview=async()=>{const p=await preview();p.resourcePreflight={...p.resourcePreflight,requiredGates:['quality']};control.plans.set(p.token,p);return p;};f.s.getControl=()=>control;
 await assert.rejects(f.s.stage(r.id),/validation gates/);assert.equal(control.plans.size,0);assert.equal(f.s.get(r.id).state,'inconclusive');
});

test('reusing a preview rechecks requirements and removes a token whose gates no longer pass',async t=>{
 const f=fixture(t),r=f.s.review(f.evidence),control=f.s.getControl(),preview=control.preview;control.plans=new Map();control.preview=async()=>{const p=await preview();p.created=Date.now();control.plans.set(p.token,p);return p;};f.s.getControl=()=>control;await f.s.stage(r.id);f.assessed.requiredGates=['quality'];
 await assert.rejects(f.s.stage(r.id),/validation gates/);assert.equal(control.plans.size,0);
});

test('a reused preview must still match the fresh environment fingerprint',async t=>{
 const f=fixture(t),r=f.s.review(f.evidence),control=f.s.getControl(),preview=control.preview;control.plans=new Map();control.preview=async()=>{const p=await preview();p.created=Date.now();p.resourcePreflight={...p.resourcePreflight};control.plans.set(p.token,p);return p;};f.s.getControl=()=>control;const staged=await f.s.stage(r.id);control.plans.get(staged.previewToken).resourcePreflight.environmentFingerprint=hash('old-policy');
 await assert.rejects(f.s.stage(r.id),/changed during staging/);assert.equal(control.plans.size,0);
});
test('a controlled gain with all gates can stage one lever, without applying it',async t=>{const f=fixture(t),r=f.s.review(f.evidence);assert.equal(r.state,'validated');const staged=await f.s.stage(r.id);assert.equal(staged.state,'staged');assert.deepEqual(staged.patch,{threads:6});assert.equal(staged.previewToken,'fixture-preview');assert.equal(f.previews(),1);const reopened=new Suggestions({store:f.s.store});assert.equal(reopened.get(r.id).state,'staged');assert.equal(reopened.list()[0].needsReevaluation,true);});
test('noise, important latency regression, missing gates and request errors cannot stage',async t=>{
 for(const [options,code]of [[{candidateMs:980},'gain_within_noise'],[{ttft:110},'important_metric_regression'],[{missingGate:'full_context'},'validation_gates_missing'],[{failSample:true},'failed_or_unreliable_sample']]){const f=fixture(t,options),r=f.s.review(f.evidence);assert.equal(r.state,'inconclusive');assert.equal(r.code,code);await assert.rejects(f.s.stage(r.id),/Only a validated/);assert.equal(f.previews(),0);}
});
test('environment drift and incomplete memory accounting block validated suggestions before staging',async t=>{
 const drift=fixture(t),r=drift.s.review(drift.evidence);drift.change();await assert.rejects(drift.s.stage(r.id),/changed/);assert.equal(drift.previews(),0);
 const unknown=fixture(t),u=unknown.s.review(unknown.evidence);unknown.unknown();await assert.rejects(unknown.s.stage(u.id),/Fresh resource/);assert.equal(unknown.previews(),0);
});
test('mixed experiment identities, fabricated evidence IDs and storage gaps cannot validate',async t=>{
 const f=fixture(t),other=f.s.journal.append('experiment.gate',{experimentId:'other',gate:'chat',passed:true},{context:f.identity});assert.throws(()=>f.s.review([...f.evidence,other.id]),/different experiments/);
 const r=f.s.review(f.evidence);f.s.journal.failed(Error('disk full'));await assert.rejects(f.s.stage(r.id),/validated|storage|unavailable/);assert.equal(f.previews(),0);
});
test('ordinary missing measurements produce a durable non-stageable suggestion with linked evidence',async t=>{
 const f=fixture(t),e=f.s.journal.append('resources.evaluated',{unknowns:[{code:'recurrent_state_unknown'}]});
 const evaluation={inventory:{fingerprint:hash('inventory'),base:'http://127.0.0.1:1234',model:{id:'fixture',fingerprint:f.identity.modelFingerprint},engine:{fingerprint:f.identity.engineFingerprint},hardwareFingerprint:f.identity.hardwareFingerprint},constraints:{unknowns:[{code:'recurrent_state_unknown'}]}};
 f.s.assessment(evaluation,e.id);f.s.assessment(evaluation,e.id);const rows=f.s.list();assert.equal(rows.length,1);assert.equal(rows[0].state,'measurement-needed');assert.deepEqual(rows[0].evidenceIds,[e.id]);await assert.rejects(f.s.stage(rows[0].id),/Only a validated/);
});
test('engine-reported recurrent allocations inform scoped suggestions without becoming calibrated proof',async t=>{
 const f=fixture(t),context={...f.identity},currentHash=f.identity.baselineHash,evaluation={inventory:{fingerprint:hash('snapshot'),base:'http://127.0.0.1:1234',model:{id:'fixture',fingerprint:context.modelFingerprint},engine:{fingerprint:context.engineFingerprint},hardwareFingerprint:context.hardwareFingerprint},constraints:{current:{context_tokens:4096,parallel:1,threads:4},unknowns:[{code:'recurrent_state_unknown'}]}};
 const e=f.s.journal.append('resources.evaluated',{value:1});f.s.journal.append('engine.allocation.reported',{category:'rs',bytes:50.25*1024**2},{context:{...context,baselineHash:currentHash}});
 f.s.journal.append('engine.allocation.reported',{category:'rs',bytes:999*1024**2},{context:{...context,baselineHash:hash('different-config')}});
 f.s.assessment(evaluation,e.id);const r=f.s.list().find(r=>r.code==='recurrent_allocation_reported');assert.ok(r);assert.equal(r.state,'inferred');assert.equal(r.observedBytes,50.25*1024**2);assert.equal(r.evidenceIds.length,2);await assert.rejects(f.s.stage(r.id),/validated/);
});
test('a failed required gate cannot be hidden by another passing record for the same gate',t=>{
 const f=fixture(t),failed=f.s.journal.append('experiment.gate',{experimentId:'trial-1',gate:'full_context',passed:false,configurationHash:f.identity.candidateHash},{context:f.identity});
 const r=f.s.review([...f.evidence,failed.id]);assert.equal(r.state,'inconclusive');assert.equal(r.code,'validation_gate_failed');
});
test('a durable experiment close automatically stages its qualified incremental suggestion',async t=>{
 const f=fixture(t);f.s.journal.append('experiment.closed',{evidenceIds:f.evidence});await f.s.refresh();assert.equal(f.s.list()[0].state,'staged');assert.equal(f.previews(),1);
});
test('concurrent requests cannot create duplicate previews for one suggestion',async t=>{const f=fixture(t),r=f.s.review(f.evidence),outcomes=await Promise.allSettled([f.s.stage(r.id),f.s.stage(r.id)]);assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);assert.equal(f.previews(),1);});
test('engine drift between fresh evaluation and preview invalidates the resulting token',async t=>{
 const f=fixture(t),r=f.s.review(f.evidence),control=f.s.getControl(),preview=control.preview;control.plans=new Map();control.preview=async()=>{const p=await preview();p.resourcePreflight={...p.resourcePreflight,current:{...p.resourcePreflight.current,threads:5}};control.plans.set(p.token,p);return p;};f.s.getControl=()=>control;
 await assert.rejects(f.s.stage(r.id),/changed during staging/);assert.equal(control.plans.size,0);
});
test('scheduled review-only policy retains a validated recommendation without creating a preview',async t=>{const f=fixture(t);f.s.journal.append('experiment.closed',{evidenceIds:f.evidence});await f.s.refresh({stageValidated:false});assert.equal(f.s.list()[0].state,'validated');assert.equal(f.previews(),0);await f.s.refresh();assert.equal(f.s.list()[0].state,'staged');});
test('cancellation after preview creation invalidates its token before saving a staged suggestion',async t=>{
 const f=fixture(t),r=f.s.review(f.evidence),c=new AbortController(),control=f.s.getControl(),preview=control.preview;control.plans=new Map();control.preview=async()=>{const p=await preview();control.plans.set(p.token,p);c.abort(Error('Schedule revoked'));return p;};f.s.getControl=()=>control;
 await assert.rejects(f.s.stage(r.id,{signal:c.signal}),/Schedule revoked/);assert.equal(control.plans.size,0);assert.equal(f.s.get(r.id).state,'validated');
});
