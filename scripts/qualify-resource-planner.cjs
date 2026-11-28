'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const core=require('../src/core.cjs'),{ControlService}=require('../src/control/service.cjs'),{createDrivers}=require('../src/control/drivers.cjs'),{ResourceService}=require('../src/optimization/service.cjs'),{PlatformAdapter}=require('../src/platform.cjs');
const root=path.resolve(process.argv[2]||'.cache/hardware-optimization/live-run-01/qualification'),base='http://127.0.0.1:18085',model='inferint-resource-qwen35';
(async()=>{
 await fs.mkdir(root,{recursive:true});const store=new core.Store(path.join(root,'store')),platform=new PlatformAdapter(),key=process.env.INFERINT_RESOURCE_TEST_KEY||'';
 const inspect=base=>core.inspect(base,key),request=async(base,route,body)=>{const r=await fetch(base+route,{method:body?'POST':'GET',redirect:'error',headers:{...(body?{'Content-Type':'application/json'}:{}),...(key?{Authorization:'Bearer '+key}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('Native request '+r.status);return r.json();};
 const connection=await inspect(base);store.state.connections=[{id:'live-resource-model',...connection}];store.save();let control;
 const resources=new ResourceService({store,platform,getControl:()=>control});
 const diagnostics=require('../src/observability/journal.cjs'),{Suggestions}=require('../src/optimization/suggestions.cjs');diagnostics.journal(store.root).keepOpen();resources.suggestions=new Suggestions({store,resources,getControl:()=>control});
 control=new ControlService({store,drivers:createDrivers({store,platform,inspect,request}),inspect,assessPlan:(...args)=>resources.guard(...args),onResourceEvent:(phase,event)=>resources.transition(phase,event)});
 await control.enable(base,model);const b=control.binding(base,model),before=control.observations.get(b.id).captured;
 const baseline=await resources.evaluate({base,model,manual:true,fresh:true});assert.equal(baseline.constraints.policy.reserveFraction,.2);assert.equal(baseline.constraints.automaticApplicationAllowed,false);
 const proposal={context_tokens:before.values.context_tokens*2,parallel:before.values.parallel*2};
 const evaluated=await resources.evaluate({base,model,patch:proposal,manual:true});
 assert.equal(evaluated.constraints.contextPerSlot,baseline.constraints.contextPerSlot);assert.ok(evaluated.constraints.estimatedKvBytes>=baseline.constraints.estimatedKvBytes*1.99);
 const stage=await control.preview({base,model,patch:proposal});assert.ok(stage.resourcePreflight);
 const rechecked=await resources.guard(b,before,proposal,{fresh:true,expectedEnvironmentFingerprint:stage.resourcePreflight.environmentFingerprint});assert.ok(rechecked.resourcePreflight);
 const badModel={context_tokens:before.modelLimit*2,parallel:1};let modelRejected=false;try{await control.preview({base,model,patch:badModel});}catch(e){modelRejected=/range|context|limit/i.test(e.message);}assert.equal(modelRejected,true);
 const badMemory={context_tokens:before.modelLimit*8,parallel:8};let memoryError=null;try{await control.preview({base,model,patch:badMemory});}catch(e){memoryError=e;}
 assert.ok(memoryError?.resourceResult?.violations.some(v=>v.code==='memory_budget'),'Oversized full-context concurrency must be rejected before any restart');
 const response=await diagnostics.within(store.root,{category:'live-qualification'},()=>core.complete({...connection,model,diagnosticIdentity:resources.identityFor(base,model)},key,[{role:'user',content:'Reply with exactly P0_READY.'}],{maxTokens:32,generation:{temperature:0},reasoningEffort:'none',signal:AbortSignal.timeout(60000)}));
 assert.ok(response.content.includes('P0_READY'),'Connected model remained usable after read-only validation');
 const after=await control.sync(b);assert.deepEqual(after.captured.values,before.values);assert.equal(after.captured.recipe.pid,before.recipe.pid);
 const {Collector}=require('../src/observability/collector.cjs'),collector=new Collector(store.root),logStream=collector.stream(resources.identityFor(base,model),'stderr');logStream.write(await fs.readFile(path.join(root,'..','server.stderr.log')));logStream.end();
 await resources.evaluate({base,model,manual:true});
 const spans=diagnostics.journal(store.root).events({kind:'model.request.completed'}),allocationEvents=diagnostics.journal(store.root).events({kind:'engine.allocation.reported'});assert.equal(spans.length,1);assert.ok(spans[0].detail.completionTokens>0);assert.equal(diagnostics.journal(store.root).health().healthy,true);
 const output={schema:'inferint.resource-live-qualification/1',passed:true,finished:new Date().toISOString(),realLocalModel:true,model,modelSha256:baseline.inventory.model.fingerprint,executableSha256:baseline.inventory.engine.executableSha256,
   device:baseline.inventory.observations.gpus.map(g=>({id:g.id,name:g.name.value,driver:g.driver.value,totalBytes:g.memory.total.value,usedBytes:g.memory.used.value})),
   reserveFraction:.2,baseline:{context:baseline.constraints.contextPerSlot,concurrency:baseline.constraints.proposed.parallel,estimatedAttentionKvBytes:baseline.constraints.estimatedKvBytes,feasibility:baseline.constraints.feasibility,unknowns:baseline.constraints.unknowns},
   staged:{...proposal,contextPerSlot:evaluated.constraints.contextPerSlot,estimatedAttentionKvBytes:evaluated.constraints.estimatedKvBytes,feasibility:evaluated.constraints.feasibility,requiredGates:evaluated.constraints.requiredGates},
   modelLimitRejectedBeforeMutation:modelRejected,memoryBudgetRejectedBeforeMutation:true,physicalPoolBudgets:baseline.constraints.pools,realModelSmokeReply:response.content,
   noEngineMutation:true,noConversationMutation:true,sameProcessAndEffectiveSettings:true,proposalStagedOnly:true,automaticOptimizationPerformed:false,
   durableObservability:{healthy:true,modelRequestRecorded:true,completionTokens:spans[0].detail.completionTokens,ttftMs:spans[0].detail.ttftMs,engineAllocationRecords:allocationEvents.length,measurementSuggestions:resources.suggestions.list().map(r=>({state:r.state,code:r.code,evidenceCount:r.evidenceIds.length}))},
   scope:'P0 real hardware/model census and analytical preflight. No performance tuning, allocation calibration, quality or full-context stability claim.'};
 await fs.writeFile(path.join(root,'baseline.json'),JSON.stringify(baseline,null,2));await fs.writeFile(path.join(root,'proposal.json'),JSON.stringify(evaluated,null,2));await fs.writeFile(path.join(root,'rejected-memory.json'),JSON.stringify(memoryError.resourceResult,null,2));await fs.writeFile(path.join(root,'result.json'),JSON.stringify(output,null,2));diagnostics.journal(store.root).close();console.log(JSON.stringify(output,null,2));
})().catch(async e=>{await fs.mkdir(root,{recursive:true});await fs.writeFile(path.join(root,'failure.json'),JSON.stringify({message:e.message,stack:e.stack},null,2));console.error(e.stack);process.exitCode=1;});
