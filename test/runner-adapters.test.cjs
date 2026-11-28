"use strict";
const {test}=require('node:test'),assert=require('node:assert/strict');const {CATALOG,project,probe}=require('../src/runner-adapters.cjs');
const row=(p,id)=>p.rows.find(r=>r.id===id);
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const adapters=require('../src/runner-adapters.cjs');
const fixturePackage=({standardAttachment})=>({id:'fixture-native',ports:[19991],probes:[{key:'native.fixture',route:'/fixture/status'}],nativeModelList:true,
 detect:d=>d.native.fixture?.service==='fixture-native',fingerprint:'/fixture/status.service=fixture-native',version:d=>d.native.fixture.version,versionSource:'/fixture/status.version',
 project:n=>({rows:[],models:[{id:n.fixture.model,loaded:true,context:n.fixture.context}]}),
 attach:(list,d)=>list?standardAttachment(list,d):{models:d.adapter.models.map(m=>({...m,metadata:null})),context:d.native.fixture.context}});
const fixtureStatus={service:'fixture-native',version:'1.0',model:'fixture-model',context:4096};

test('a new local adapter file supplies detection and native model attachment without changing shared consumers',async t=>{
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-detection-adapter-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
 fs.mkdirSync(path.join(directory,'runner-adapters'));fs.copyFileSync(require.resolve('../src/runner-adapters.cjs'),path.join(directory,'registry.cjs'));
 fs.writeFileSync(path.join(directory,'runner-adapters','fixture.cjs'),'module.exports='+fixturePackage.toString());fs.writeFileSync(path.join(directory,'runner-adapters','ignored.txt'),'This is not executable adapter code');
 const registry=require(path.join(directory,'registry.cjs')),requests=[],result=await registry.inspect(async(api,body)=>{requests.push({api,body});if(api==='/v1/models')throw Error('HTTP 404');if(api==='/fixture/status')return fixtureStatus;throw Error('Unexpected route');});
 assert.equal(result.kind,'fixture-native');assert.equal(result.adapter.version,'1.0');assert.equal(result.adapter.mode,'read-only');assert.equal(result.context,4096);assert.deepEqual(result.models,[{id:'fixture-model',loaded:true,context:4096,metadata:null}]);assert.ok(requests.every(r=>r.body===undefined));
 assert.deepEqual(registry.ports(),[8080,8000,1234,5000,11434,3000,8082,19991]);
});

test('a registered server attaches through actual core.inspect with credentials and no lifecycle calls',async t=>{
 const remove=adapters.register(fixturePackage(adapters));t.after(remove);const calls=[];let standardList=true;
 const server=http.createServer((req,res)=>{calls.push({route:req.url,method:req.method,key:req.headers.authorization});res.setHeader('Content-Type','application/json');if(req.url==='/v1/models'&&standardList)return res.end(JSON.stringify({data:[{id:'fixture-model'}]}));if(req.url==='/fixture/status')return res.end(JSON.stringify(fixtureStatus));if(req.url==='/props')return res.end(JSON.stringify({build_info:'backend-only'}));res.statusCode=404;res.end('{}');});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});const result=await require('../src/core.cjs').inspect('http://127.0.0.1:'+server.address().port,'fixture-key');
 assert.equal(result.kind,'fixture-native');assert.equal(result.models[0].id,'fixture-model');assert.equal(result.models[0].loaded,true);assert.equal(result.context,4096);assert.equal(result.capabilities.remoteRestart,false);assert.equal(result.adapter.mode,'read-only');assert.ok(calls.every(c=>c.method==='GET'&&c.key==='Bearer fixture-key'));assert.ok(!calls.some(c=>/load|generate|chat|restart/.test(c.route)));
 standardList=false;const nativeOnly=await require('../src/core.cjs').inspect('http://127.0.0.1:'+server.address().port,'fixture-key');assert.equal(nativeOnly.kind,'fixture-native');assert.deepEqual(nativeOnly.models,result.models);assert.equal(nativeOnly.context,result.context);
});

test('native identity ambiguity retains generic attachment instead of choosing registration order',async()=>{
 const one={id:'one',probes:[{key:'native.health',route:'/health'}],detect:()=>true},two={...one,id:'two'},registry=adapters.createRegistry([one,two]);let requests=0;
 const result=await registry.inspect(async api=>{requests++;return api==='/v1/models'?{data:[{id:'generic'}]}:{service:'ambiguous'};});assert.equal(result.kind,'openai-compatible');assert.equal(result.models[0].loaded,null);assert.equal(result.context,null);assert.equal(requests,2);assert.ok(result.adapter.diagnostics.some(d=>/Ambiguous/.test(d.reason)));
});

test('adapter registration rejects duplicates, conflicting probe fields and nonlocal route definitions',()=>{
 const registry=adapters.createRegistry([{id:'first',probes:[{key:'native.health',route:'/health'}],detect:()=>false}]);
 assert.throws(()=>registry.register({id:'first',probes:[],detect:()=>false}),/Duplicate/);
 assert.throws(()=>registry.register({id:'second',probes:[{key:'native.health',route:'/other'}],detect:()=>false}),/Conflicting/);
 for(const api of ['https://other.example/health','//other.example/health','/../load'])assert.throws(()=>registry.register({id:'invalid',probes:[{key:'native.check',route:api}],detect:()=>false}),/relative/);
 assert.throws(()=>registry.register({id:'invalid',probes:[{key:'native.__proto__',route:'/health'}],detect:()=>false}),/probe key/);
 for(const ports of [[0],[65536],['8731']])assert.throws(()=>registry.register({id:'invalid',probes:[],ports,detect:()=>false}),/discovery ports/);
});

test('auth and ordinary model-list failures retain their previous failure path',async()=>{
 const registry=adapters.createRegistry([fixturePackage]);for(const status of [401,403]){const calls=[];await assert.rejects(registry.inspect(async api=>{calls.push(api);throw Error('HTTP '+status+' on '+api);}),new RegExp('HTTP '+status));assert.deepEqual(calls,['/v1/models']);}
 const standard=adapters.createRegistry([]),calls=[];await assert.rejects(standard.inspect(async api=>{calls.push(api);return {models:[]};}),/compatible model list/);assert.deepEqual(calls,['/v1/models']);
});

test('failed or non-boolean detectors cannot claim a native identity',async()=>{
 const registry=adapters.createRegistry([{id:'throws',probes:[],detect:()=>{throw Error('bad response');}},{id:'promise',probes:[],detect:async()=>{throw Error('bad async response');}}]);const result=await registry.inspect(async()=>({data:[{id:'generic'}]}));assert.equal(result.kind,'openai-compatible');assert.ok(result.adapter.diagnostics.some(d=>d.adapter==='throws'));assert.ok(result.adapter.diagnostics.some(d=>d.adapter==='promise'));
});
test('four sourced versioned schema skeletons preserve unknown defaults/ranges and deny editing',()=>{for(const kind of ['llama.cpp','strata','ollama','lmstudio']){const s=CATALOG[kind];assert.ok(s);assert.ok(s.sources.every(x=>x.startsWith('https://')));for(const f of s.settings){assert.equal(f.default,null);assert.equal(f.validRange,null);assert.equal(f.editable,false);assert.ok(f.validationRule);assert.ok(f.readSource);}}});
test('Ollama distinguishes metadata capacity/configuration from loaded context and allocation',()=>{const n={version:{version:'0.40.12'},tags:{models:[{name:'test'}]},running:{models:[{name:'test',context_length:4096,size_vram:0,size:100}]},shows:{test:{details:{family:'qwen35'},model_info:{'qwen35.context_length':262144},parameters:'num_ctx 8192',capabilities:['completion']}}};const p=project('ollama',n);assert.equal(row(p,'context.active').value,4096);assert.equal(row(p,'context.model_limit').value,262144);assert.equal(row(p,'memory.vram').value,0);assert.equal(row(p,'model.parameters').provenance,'configuration');assert.equal(p.models[0].loaded,true);});
test('unloaded and inaccessible Ollama runtime remain distinct without model loading',()=>{const n={tags:{models:[{name:'test'}]},running:{models:[]}};assert.equal(row(project('ollama',n),'model.loaded').value,false);assert.equal(row(project('ollama',n),'context.active').value,null);n.running=null;assert.equal(row(project('ollama',n),'model.loaded').value,null);});
test('LM Studio preserves per-instance scopes, false flags and excludes embedding models',()=>{const p=project('lmstudio',{lmModels:{models:[{type:'embedding',key:'embed',loaded_instances:[]},{type:'llm',key:'test',max_context_length:262144,loaded_instances:[{id:'a',config:{context_length:4096,parallel:1,flash_attention:false}},{id:'b',config:{context_length:8192,parallel:2}}]}]}});assert.equal(p.models.length,2);assert.equal(row(p,'context.active').value,4096);assert.equal(row(p,'context.active').instance,'a');assert.equal(row(p,'compute.flash_attention').value,false);assert.equal(row(p,'compute.flash_attention').provenance,'configuration');assert.equal(row(p,'context.model_limit').provenance,'model-metadata');assert.equal(p.models[1].context,8192);});
test('malformed native values remain unknown, not coerced into usable context',()=>{const p=project('lmstudio',{lmModels:{models:[{type:'llm',key:'test',loaded_instances:[{id:'a',config:{context_length:'262144',flash_attention:'true'}}]}]}});assert.equal(row(p,'context.active').value,null);assert.equal(p.models[0].context,null);assert.equal(row(p,'compute.flash_attention').value,null);});
test('runner fingerprint is structural, wrapper identity wins over backend properties',async()=>{const replies={'/props':{build_info:'backend'},'/api/v1/models':{models:[{key:'test',type:'llm',loaded_instances:[]}]}};const p=await probe(async route=>{if(replies[route])return replies[route];throw new Error('HTTP 404');});assert.equal(p.kind,'lmstudio');assert.ok(p.adapter.diagnostics.length);assert.equal(p.adapter.version,null);});
test('unsupported optional endpoints retain generic OpenAI compatibility and record diagnostics',async()=>{const called=[];const p=await probe(async route=>{called.push(route);throw new Error('HTTP 401');});assert.equal(p.kind,'openai-compatible');assert.equal(p.adapter.schemaId,null);assert.equal(p.adapter.diagnostics.length,new Set(called).size);assert.ok(called.includes('/props'));});
test('Ollama model detail POST is read-only, bounded and never issues load/generate',async()=>{const called=[];const p=await probe(async(route,body)=>{called.push({route,body});if(route==='/api/version')return {version:'0.40.12'};if(route==='/api/tags')return {models:[{name:'test'}]};if(route==='/api/ps')return {models:[]};if(route==='/api/show')return {capabilities:['completion']};throw new Error('HTTP 404');});assert.equal(p.kind,'ollama');assert.deepEqual(called.find(c=>c.route==='/api/show').body,{model:'test'});assert.ok(!called.some(c=>/generate|load|chat/.test(c.route)));});

test('Strata unloaded context is not reported as an active allocation',()=>{const p=project('strata',{}, {status:{service:'strata',loaded:false,context:{native:4096},model:'advertised'}});assert.equal(row(p,'context.active').value,null);assert.equal(row(p,'runner.loaded').value,false);assert.equal(row(p,'model.id').provenance,'model-metadata');});
