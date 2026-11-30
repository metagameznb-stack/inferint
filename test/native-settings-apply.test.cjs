"use strict";
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const core=require('../src/core.cjs'),adapters=require('../src/runner-adapters.cjs');
const {NativeSettingsStaging}=require('../src/runner-settings-staging.cjs'),{NativeSettingsApply}=require('../src/native-settings-apply.cjs'),{ControlService}=require('../src/control/service.cjs'),{createDrivers}=require('../src/control/drivers.cjs');
async function fixture(t,kind='ollama'){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-native-apply-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const store=new core.Store(root),base='http://127.0.0.1:19881',model='fixture',calls=[],resources=[];
 let approved=true,busy=false,failCreate=false;
 const observed={base,kind,version:'fixture-1',models:[{id:model}],context:8192,status:kind==='strata'?{service:'strata',engine:'fixture-1',model,loaded:true,context:{native:8192},activity:{in_flight:0}}:undefined,native:kind==='ollama'?{tags:{models:[{name:model,digest:'sha256:fixture'}]},running:{models:[{name:model,context_length:8192}]}}:{}};
 store.state.connections=[{id:'connection',...structuredClone(observed)}];
 const inspect=async()=>structuredClone(observed),request=async(base,route,body)=>{calls.push({base,route,body:structuredClone(body)});if(route==='/api/create'){if(failCreate)throw Error('fixture create failed');observed.models.push({id:body.model});observed.native.tags.models.push({name:body.model,digest:'derived'});return {status:'success'};}if(route==='/api/generate'){observed.native.running.models=body.keep_alive===0?observed.native.running.models.filter(m=>m.name!==body.model):[{name:body.model,context_length:body.options?.num_ctx||8192}];return {done:true};}throw Error('Unexpected route');};
 const control=new ControlService({store,inspect,drivers:createDrivers({store,inspect,request}),busy:()=>busy,assessPlan:async(_b,_before,changes,options)=>{resources.push({changes,options});const a=[];a.resourcePreflight={environmentFingerprint:'hardware-fixture'};return a;}});
 await control.enable(base,model);
 const staging=new NativeSettingsStaging({store,inspect}),runtime={previewNative:async p=>{calls.push({previewNative:true,native:p.native});return {token:'profile-token',warnings:[]};},transactions:{apply:async token=>{calls.push({profileApply:token});return {ok:true,transaction:'profile-fixture'};}}};
 const service=new NativeSettingsApply({store,staging,control,runtime,inspect,request,approved:()=>approved});
 const stage=async native=>{const e=await staging.evaluate({base,model,native});return staging.stage({base,model,native,expectedSnapshotId:e.snapshotId});};
 const preview=async native=>{const d=await stage(native);return service.preview({base,model,draftId:d.id});};
 return {store,base,model,calls,observed,resources,control,staging,service,stage,preview,setApproved:x=>approved=x,setBusy:x=>busy=x,setFailCreate:x=>failCreate=x};
}
test('applied request settings persist, affect generation, and can be explicitly cleared without native mutation',async t=>{
 const f=await fixture(t),p=await f.preview({request:{temperature:0,num_predict:256,stop:['END']}});assert.equal(p.type,'request');assert.equal(p.applyAvailable,true);assert.equal(f.control.generation(f.base,f.model).nativeSettings,undefined);
 await f.service.apply(p.token);assert.deepEqual(f.control.generation(f.base,f.model).nativeSettings.values,{temperature:0,num_predict:256,stop:['END']});assert.equal(f.control.generation(f.base,f.model).max_tokens,256);assert.equal(f.staging.status(f.base,f.model).phase,'applied');assert.equal(f.calls.length,0);await f.control.enable(f.base,f.model);assert.equal(f.control.generation(f.base,f.model).nativeSettings.values.temperature,0);
 assert.deepEqual(new core.Store(f.store.root).state.runnerControls[f.control.binding(f.base,f.model).id].nativeRequest.values,{temperature:0,num_predict:256,stop:['END']});
 await assert.rejects(f.service.apply(p.token),/expired/);const clear=await f.preview({request:{}});await f.service.apply(clear.token);assert.equal(f.control.generation(f.base,f.model).nativeSettings,undefined);
});
test('native apply rejects stale drafts, server drift, authority changes, busy targets and revoked approval before writes',async t=>{
 for(const change of ['draft','version','authority','busy','approval','expiry']){
  const f=await fixture(t),p=await f.preview({request:{temperature:0.5}});
  if(change==='draft')await f.stage({request:{temperature:0.6}});
  if(change==='version')f.observed.version='fixture-2';
  if(change==='authority')f.control.binding(f.base,f.model).approvedAt='changed';
  if(change==='busy')f.setBusy(true);
  if(change==='approval')f.setApproved(false);
  if(change==='expiry')f.service.plans.get(p.token).created-=300001;
  await assert.rejects(f.service.apply(p.token));assert.equal(f.control.generation(f.base,f.model).nativeSettings,undefined);assert.equal(f.calls.length,0);
 }
});
test('native requests cannot replace protected host fields, unsupported Ollama options or unbounded budgets',async t=>{
 const f=await fixture(t);for(const request of [{model:'other'},{messages:[]},{stream:false},{tools:[]},{options:{}},{num_predict:-1},{num_predict:8192},{num_ctx:0},{stop:[1]},{future_option:true}])await assert.rejects(f.preview({request}));
 assert.equal(f.calls.length,0);await assert.rejects(f.preview({request:{temperature:0.5},model:{seed:1}}),/separate drafts/);
});
test('context settings run resource checks at preview and fresh apply, and cannot truncate saved conversations',async t=>{
 const f=await fixture(t),p=await f.preview({request:{num_ctx:4096,num_predict:128}});assert.equal(f.resources[0].changes.context_tokens,4096);await f.service.apply(p.token);assert.equal(f.resources[1].options.fresh,true);assert.equal(f.control.context(f.base,f.model,8192),4096);
 f.store.state.chats.push({id:'long',connectionId:'connection',model:f.model,title:'Large history',messages:[{role:'user',content:'x'.repeat(20000),status:'complete'}]});await assert.rejects(f.preview({request:{num_ctx:512}}),/exceeds the target context/);
});
test('Ollama model parameters create a separate profile and select it only after native load',async t=>{
 const f=await fixture(t),p=await f.preview({model:{temperature:0.2,num_ctx:4096,seed:42,num_predict:256}});assert.match(p.alias,/^inferint-settings-/);await f.service.apply(p.token);
 assert.equal(f.control.targetModel(f.base,f.model),p.alias);assert.equal(f.control.context(f.base,f.model),4096);assert.equal(f.control.generation(f.base,f.model).max_tokens,256);const create=f.calls.find(c=>c.route==='/api/create');assert.equal(create.body.from,f.model);assert.equal(create.body.model,p.alias);assert.deepEqual(create.body.parameters,{temperature:0.2,num_ctx:4096,seed:42,num_predict:256});assert.ok(f.observed.models.some(m=>m.id===f.model));
});
test('failed model creation restores the original selection, leaves no request overrides and records recovery outcome',async t=>{
 const f=await fixture(t),p=await f.preview({model:{temperature:0.2}});f.setFailCreate(true);await assert.rejects(f.service.apply(p.token),/create failed/);assert.equal(f.control.targetModel(f.base,f.model),f.model);assert.equal(f.control.binding(f.base,f.model).nativeRequest,undefined);assert.equal(f.control.locks.size,0);
});
test('startup and environment drafts route through the owned-process transaction instead of model lifecycle APIs',async t=>{
 const f=await fixture(t,'strata'),p=await f.preview({startup:{'--kv':'k8v4',reasoning_budget_tokens:1024}});assert.equal(p.type,'profile');assert.equal(p.restart,true);await f.service.apply(p.token);assert.equal(f.calls[1].profileApply,'profile-token');assert.ok(!f.calls.some(c=>c.route));
});
test('startup compilation preserves unrelated config, removes duplicate aliases and rejects identity or unverified settings',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-native-compile-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const file=path.join(root,'strata.json'),raw=JSON.stringify({args:['--native','fixture.model','--kv','int8'],parallel:1,custom:'preserved'});fs.writeFileSync(file,raw);
 const profile={id:'profile',runnerKind:'strata',base:'http://127.0.0.1:19881',command:process.execPath,args:['--config',file]},S=require('../src/runner-settings.cjs'),mapping=adapters.nativeSettings('strata'),before=S.capture(profile,{kind:'strata'}),catalog=adapters.settings('strata');
 const p=mapping.profile('strata',before,{startup:{'--kv':'k8v4',parallel:2,reasoning_budget_tokens:1024}},catalog);assert.equal(S.readFlag(p.config.args,['--kv']).value,'k8v4');assert.equal(p.config.parallel,2);assert.equal(p.config.reasoning_budget_tokens,1024);assert.equal(p.config.custom,'preserved');assert.equal(fs.readFileSync(file,'utf8'),raw);
 for(const startup of [{'--host':'0.0.0.0'},{host:'0.0.0.0'},{'--unknown':1},{parallel:0},{'--max-context':-1}])assert.throws(()=>mapping.profile('strata',before,{startup},catalog));
 assert.throws(()=>mapping.profile('strata',before,{environment:{PATH:'unsafe'}},catalog));
 const cpp=adapters.nativeSettings('llama.cpp').profile('llama.cpp',{profile:{...profile,runnerKind:'llama.cpp',args:['-c','4096','--ctx-size=8192','--model','keep.gguf']}},{startup:{'--ctx-size':2048}},adapters.settings('llama.cpp'));assert.deepEqual(cpp.next.args,['--model','keep.gguf','--ctx-size','2048']);
});
test('native apply audit records omit private values and interrupted operations block further model requests',async t=>{
 const f=await fixture(t,'strata'),secret='fixture-private-stop-sequence',p=await f.preview({request:{stop:[secret]}});await f.service.apply(p.token);const events=f.store.logs().filter(e=>e.action.startsWith('settings.native-'));assert.ok(events.length>0);assert.ok(!JSON.stringify(events).includes(secret));
 const b=f.control.binding(f.base,f.model);core.atomic(path.join(f.service.root,'interrupted.json'),{id:'interrupted',base:f.base,model:f.model,bindingId:b.id,type:'model',phase:'applying',settings:[]});f.service.reconcile();assert.equal(b.status,'recovery-required');assert.throws(()=>f.control.assertCanSend(f.base,f.model),/recovery-required/);
});
test('actual Ollama request transport nests options and normalizes streamed text, reasoning, tools and usage',async t=>{
 let captured;const server=http.createServer((req,res)=>{let raw='';req.on('data',b=>raw+=b);req.on('end',()=>{captured={url:req.url,key:req.headers.authorization,body:JSON.parse(raw)};res.setHeader('Content-Type','application/x-ndjson');for(const frame of [{message:{content:'Hello',thinking:'Thinking'}},{message:{tool_calls:[{function:{name:'lookup',arguments:{key:'value'}}}]}},{done:true,prompt_eval_count:10,eval_count:3}])res.write(JSON.stringify(frame)+'\n');res.end();});});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});
 const result=await core.complete({base:'http://127.0.0.1:'+server.address().port,kind:'ollama',version:'fixture-1',model:'fixture'},'private-fixture-key',[{role:'user',content:'Hi'}],{maxTokens:128,generation:{nativeSettings:{kind:'ollama',version:'fixture-1',values:{temperature:0,stop:['END'],num_predict:256}}},tools:[{type:'function',function:{name:'lookup',parameters:{type:'object'}}}]});
 assert.equal(captured.url,'/api/chat');assert.deepEqual(captured.body.options,{temperature:0,stop:['END'],num_predict:128});assert.equal(captured.body.model,'fixture');assert.equal(captured.key,'Bearer private-fixture-key');assert.equal(result.content,'Hello');assert.equal(result.reasoning,'Thinking');assert.equal(result.tool_calls[0].function.name,'lookup');assert.deepEqual(JSON.parse(result.tool_calls[0].function.arguments),{key:'value'});assert.equal(result.usage.total_tokens,13);
});
test('OpenAI native fields remain request extras while guarded fields and version drift are rejected at dispatch',()=>{
 const {compile}=require('../src/native-request.cjs'),connection={kind:'strata',version:'1'},generation={nativeSettings:{kind:'strata',version:'1',values:{samplers:['top_k'],temperature:0.4}}},body={model:'fixture',messages:[],stream:true,max_tokens:128};const compiled=compile(connection,generation,body);assert.equal(compiled.route,'/v1/chat/completions');assert.deepEqual(compiled.body.samplers,['top_k']);assert.equal(compiled.body.model,'fixture');const structured={build:1,commit:'fixture'};assert.equal(compile({...connection,version:structured},{nativeSettings:{...generation.nativeSettings,version:structuredClone(structured)}},body).route,'/v1/chat/completions');assert.throws(()=>compile({...connection,version:'2'},generation,body),/need review/);assert.throws(()=>compile(connection,{nativeSettings:{kind:'strata',version:'1',values:{model:'other'}}},body),/managed by Inferint/);
});
test('inference-only families can apply request settings without acquiring lifecycle authority',async t=>{
 for(const kind of ['halogen','vllm','sglang']){
  const f=await fixture(t,kind),b=f.control.binding(f.base,f.model);assert.equal(b.authority.mode,'inferint-request-settings-only');assert.deepEqual(f.control.view(f.base,f.model).actions,[]);
  const p=await f.preview({request:{temperature:0.25}});await f.service.apply(p.token);assert.equal(f.control.generation(f.base,f.model).nativeSettings.values.temperature,0.25);await assert.rejects(f.control.preview({base:f.base,model:f.model,action:'reload'}),/Unsupported action/);assert.equal(f.calls.length,0);
 }
});
test('native applies serialize on the same endpoint and keep values out of unrelated changes',async t=>{
 const f=await fixture(t),a=await f.preview({request:{temperature:0.25}}),b=await f.service.preview({base:f.base,model:f.model,draftId:f.staging.status(f.base,f.model).id});const first=f.service.apply(a.token);await assert.rejects(f.service.apply(b.token),/busy/);await first;assert.equal(f.control.locks.size,0);
});
test('native environment compilation preserves the existing map and only accepts reviewed native names',()=>{
 const mapping=adapters.nativeSettings('ollama'),before={profile:{id:'p',base:'http://127.0.0.1:11434',command:process.execPath,args:['serve'],environment:{OLLAMA_NO_CLOUD:'true'}}};
 const p=mapping.profile('ollama',before,{environment:{OLLAMA_NUM_PARALLEL:'1',OLLAMA_KV_CACHE_TYPE:'q8_0'}},adapters.settings('ollama'));assert.deepEqual(p.next.environment,{OLLAMA_NO_CLOUD:'true',OLLAMA_NUM_PARALLEL:'1',OLLAMA_KV_CACHE_TYPE:'q8_0'});assert.equal(p.changes.find(c=>c.id==='parallel').to,1);
 for(const environment of [{NODE_OPTIONS:'--require arbitrary.js'},{OLLAMA_HOST:'0.0.0.0:11434'},{OLLAMA_NUM_PARALLEL:'-1'},{PATH:'elsewhere'}])assert.throws(()=>mapping.profile('ollama',before,{environment},adapters.settings('ollama')));
});
