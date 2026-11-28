'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Store}=require('../src/core.cjs'),{ControlService}=require('../src/control/service.cjs'),{ResourceService}=require('../src/optimization/service.cjs');
const G=1024**3,base='http://127.0.0.1:18099';
function gguf(file){const fields={'general.architecture':'llama','llama.block_count':4,'llama.attention.head_count_kv':2,'llama.attention.key_length':64,'llama.attention.value_length':64,'llama.context_length':65536};const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32LE(n);return b;},u64=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return b;},str=s=>Buffer.concat([u64(Buffer.byteLength(s)),Buffer.from(s)]);const data=[Buffer.from('GGUF'),u32(3),u64(0),u64(Object.keys(fields).length)];for(const[k,v]of Object.entries(fields))data.push(str(k),u32(typeof v==='string'?8:4),typeof v==='string'?str(v):u32(v));fs.writeFileSync(file,Buffer.concat(data));}
async function fixture(t,{calibrated=false}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-resources-')),store=new Store(root),file=path.join(root,'fixture.gguf');gguf(file);
 let context=4096,used=2*G,driverVersion='test-driver-1',count=0;
 store.state.connections=[{id:'c',base,kind:'llama.cpp',version:'b11960-8642541b2',models:[{id:'fixture'}]}];
 const e=value=>({value,source:'controlled unit-test observation'}),platform={inventory:async()=>({platform:'win32',release:'fixture',arch:'x64',cpu:e('test CPU'),logicalCPUs:e(16),at:new Date().toISOString()}),sample:async()=>({at:new Date().toISOString(),ramTotalBytes:e(64*G),ramAvailableBytes:e(60*G),gpus:[{id:'gpu0',vendor:'NVIDIA',name:e('test dedicated GPU'),driver:e(driverVersion),memoryTotalBytes:e(16*G),memoryUsedBytes:e(used)}]})};
 let service;
 const resources=new ResourceService({store,platform,getControl:()=>service,calibration:calibrated?s=>({fingerprint:s.fingerprint,current:s.current,allocationBoundsComplete:true,recurrentStateAccounted:true,allocations:[{id:'bounded-test-runtime',poolId:'gpu0',bytes:G}]}):()=>null});
 const driver={defs:[{id:'context_tokens',label:'Total context',type:'integer',min:1024,max:65536,scope:'reload'},{id:'parallel',label:'Slots',type:'integer',min:1,max:8,scope:'reload'}],actions:['reload'],scope:'controlled fixture only',authorize:async()=>({mode:'controlled-test'}),
 read:async()=>({loaded:true,context,model:'fixture',modelLimit:65536,version:'b11960-8642541b2',recipe:{args:['--model',file]},values:{context_tokens:context,parallel:1,kv_format:'f16',kv_gpu_offload:true,flash_attention:true}}),
 execute:async(_b,_before,changes)=>{count++;context=changes.context_tokens??context;},verify:async()=>({values:{context_tokens:context,parallel:1}}),restore:async(_b,before)=>{context=before.context;}};
 service=new ControlService({store,drivers:{'llama.cpp':driver},inspect:async()=>({kind:'llama.cpp',models:[{id:'fixture'}]}),assessPlan:(...args)=>resources.guard(...args),onResourceEvent:(phase,event)=>resources.transition(phase,event)});
 await service.enable(base,'fixture');t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 return{store,file,service,resources,count:()=>count,pressure:()=>{used=16*G-128*1024**2;},upgrade:()=>{driverVersion='test-driver-2';}};
}
test('observed extensionless Ollama blobs require real GGUF metadata rather than a filename guess',async t=>{
 const f=await fixture(t),blob=path.join(f.store.root,'sha256-blob');fs.copyFileSync(f.file,blob);const a=await f.resources.artifact(blob);assert.equal(a.completeMetadata,true);assert.equal(a.fields['general.architecture'],'llama');
 const invalid=path.join(f.store.root,'sha256-not-a-model');fs.writeFileSync(invalid,'not GGUF');assert.equal((await f.resources.artifact(invalid)).completeMetadata,false);
});
test('API evaluation is read-only, pins selected artifact and explains uncalibrated allocation terms',async t=>{
 const f=await fixture(t),result=await f.resources.evaluate({base,model:'fixture',patch:{context_tokens:8192},manual:true});
 assert.equal(f.count(),0);assert.match(result.inventory.model.fingerprint,/^[a-f0-9]{64}$/);assert.equal(result.constraints.feasibility,'unknown');assert.equal(result.constraints.automaticApplicationAllowed,false);
 assert.ok(result.constraints.unknowns.some(r=>r.code==='peak_allocation_unknown'));
});
test('inventory facts are durable and deduplicated while fresh evaluations retain their evidence link',async t=>{
 const f=await fixture(t),a=await f.resources.evaluate({base,model:'fixture',manual:true}),b=await f.resources.evaluate({base,model:'fixture',manual:true});
 assert.ok(a.inventory.inventoryEvidenceId);assert.equal(a.inventory.inventoryEvidenceId,b.inventory.inventoryEvidenceId);
 const j=require('../src/observability/journal.cjs').journal(f.store.root),facts=j.evidence([a.inventory.inventoryEvidenceId])[0];assert.equal(facts.kind,'environment.inventory');assert.equal(facts.detail.model.geometry.attentionLayers,4);assert.equal(facts.detail.hardware.devices[0].name,'test dedicated GPU');assert.equal(j.events({kind:'environment.inventory'}).length,1);
 assert.equal(j.evidence([b.evidenceId])[0].context.inventoryEvidenceId,b.inventory.inventoryEvidenceId);
});
test('qualified evidence stages through actual ControlService and shared calibrated constraints without execution',async t=>{
 const f=await fixture(t,{calibrated:true}),{Suggestions,GATES}=require('../src/optimization/suggestions.cjs'),{hash}=require('../src/observability/journal.cjs');
 const patch={context_tokens:8192},e=await f.resources.evaluate({base,model:'fixture',patch,manual:true}),identity={modelFingerprint:e.inventory.model.fingerprint,engineFingerprint:e.inventory.engine.fingerprint,hardwareFingerprint:e.inventory.hardwareFingerprint,workloadHash:hash('controlled-workload'),baselineHash:hash(e.constraints.current),candidateHash:hash(e.constraints.proposed)},s=new Suggestions({store:f.store,resources:f.resources,getControl:()=>f.service}),ids=[];
 for(const phase of ['control-before','candidate','control-after'])for(let n=0;n<6;n++)ids.push(s.journal.append('experiment.sample',{experimentId:'actual-control',phase,patch,base,model:'fixture',success:true,tokenCountSource:'server-usage',completionTokens:101,decodeMs:phase==='candidate'?800:1000,ttftMs:100},{context:identity}).id);
 for(const gate of GATES)ids.push(s.journal.append('experiment.gate',{experimentId:'actual-control',gate,passed:true,configurationHash:identity.candidateHash},{context:identity}).id);
 const r=s.review(ids),staged=await s.stage(r.id);assert.equal(staged.state,'staged');assert.equal(f.count(),0);assert.equal(f.service.plans.get(staged.previewToken).resourcePreflight.feasibility,'feasible');
});
test('request-only output reservations also enter the shared preflight guard',async t=>{
 const f=await fixture(t),binding=f.service.binding(base,'fixture'),before=await f.service.drivers['llama.cpp'].read();
 await assert.rejects(f.resources.guard(binding,before,{max_tokens:8192}),/Reply reservation/);assert.equal(f.count(),0);
});
test('C-06 pressure after a staged preview is rejected before any lifecycle mutation',async t=>{
 const f=await fixture(t,{calibrated:true}),p=await f.service.preview({base,model:'fixture',patch:{context_tokens:8192}});
 f.pressure();await assert.rejects(f.service.apply(p.token),/Resource constraints/);assert.equal(f.count(),0);
});
test('C-16 hardware/driver or model artifact changes invalidate the staged environment fingerprint',async t=>{
 const f=await fixture(t,{calibrated:true});let p=await f.service.preview({base,model:'fixture',patch:{context_tokens:8192}});
 f.upgrade();await assert.rejects(f.service.apply(p.token),/changed after staging/);assert.equal(f.count(),0);
 p=await f.service.preview({base,model:'fixture',patch:{context_tokens:8192}});fs.appendFileSync(f.file,'changed');
 await assert.rejects(f.service.apply(p.token),/changed after staging/);assert.equal(f.count(),0);
});
test('staged, observed and runtime-verified configuration remain distinct and survive reopening',async t=>{
 const f=await fixture(t,{calibrated:true}),p=await f.service.preview({base,model:'fixture',patch:{context_tokens:8192}});
 let s=f.resources.status(base,'fixture');assert.equal(s.staged_config.context_tokens,8192);assert.equal(s.last_known_good,null);
 await f.service.apply(p.token);s=f.resources.status(base,'fixture');assert.equal(s.staged_config,null);assert.equal(s.verified_config.values.context_tokens,8192);assert.equal(s.last_known_good,null);
 const reopened=new ResourceService({store:f.store,getControl:()=>f.service});assert.equal(reopened.status(base,'fixture').verified_config.values.context_tokens,8192);
});
test('automatic execution cannot upgrade incomplete analytical evidence into qualified application',async t=>{
 const f=await fixture(t),b=f.service.binding(base,'fixture'),before=f.service.observations.get(b.id).captured;
 await assert.rejects(f.resources.guard(b,before,{context_tokens:8192},{automatic:true}),/Unknown/);
});
test('imported profile values cannot hide behind a smaller current runtime context',async t=>{
 const f=await fixture(t),profile={id:'preset',runnerKind:'llama.cpp',base,command:process.execPath,args:['--model',f.file,'--ctx-size','1048576','--parallel','1']};
 await assert.rejects(f.resources.evaluateProfile(profile,{...f.store.state.connections[0],context:4096,props:{total_slots:1,default_generation_settings:{n_ctx:4096}}}),/Resource constraints/);assert.equal(f.count(),0);
});
test('resource-policy edits invalidate snapshots and cannot reduce platform floors',async t=>{
 const f=await fixture(t),a=await f.resources.evaluate({base,model:'fixture'});f.resources.setPolicy({reserveFraction:.3});
 await assert.rejects(f.resources.evaluate({base,model:'fixture',expectedSnapshotId:a.inventory.id}),/snapshot expired/);
 assert.throws(()=>f.resources.setPolicy({ramFloorBytes:0}),/cannot be reduced/);
});
test('live multi-GPU observations never assume the first device owns a model allocation',async t=>{
 const f=await fixture(t);const original=f.resources.platform.sample;f.resources.platform.sample=async()=>{const s=await original();s.gpus.push({...s.gpus[0],id:'gpu1'});return s;};
 const a=await f.resources.evaluate({base,model:'fixture',fresh:true});assert.equal(a.inventory.gpuPoolId,null);assert.equal(a.constraints.feasibility,'unknown');
});
test('remote endpoints do not acquire local host memory as their available hardware budget',async t=>{
 const f=await fixture(t);f.store.state.connections.push({base:'https://remote.example',kind:'generic',models:[{id:'remote'}]});
 const a=await f.resources.evaluate({base:'https://remote.example',model:'remote'});assert.equal(a.inventory.pools.length,0);assert.equal(a.constraints.manageable,false);assert.equal(a.constraints.feasibility,'unknown');
});
module.exports={gguf};
