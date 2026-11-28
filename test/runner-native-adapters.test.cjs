'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const adapters=require('../src/runner-adapters.cjs');
// Minimal response fixtures from the primary sources pinned in each shipped descriptor.
// Halogen /health fields are published in upstream issue #199, not an engine source implementation.
const halogen={status:'ok',model:'renamed-main',version:{api:'0.18.13',engine:'0.18.13',match:true},checkpoint_format:'hgn',cache_counters:'/cache',drafters_available:['serial','mtp'],engine:{responds:true},slot_ctx:262144,kv_pool_positions:1048576,slots:8,kv_cache:'bf16',vision:{enabled:true}};
const sgModel={model_path:'/models/qwen',served_model_name:'renamed-main',is_generation:true,architectures:['QwenForCausalLM'],has_image_understanding:false};
const sgServer={version:'0.5.8',model_path:'/models/qwen',context_length:32768,max_total_num_tokens:131072,internal_states:[]};
const vllmList={object:'list',data:[{id:'renamed-main',object:'model',owned_by:'vllm',root:'/models/qwen',parent:null,max_model_len:32768},{id:'adapter',object:'model',owned_by:'vllm',root:'/lora/adapter',parent:'/models/qwen',max_model_len:null}]};
const fixtures={
 halogen:{'/v1/models':{data:[{id:'renamed-main'},{id:'sidecar'}]},'/props':{build_info:'backend',default_generation_settings:{n_ctx:1048576},total_slots:8},'/health':halogen},
 sglang:{'/v1/models':{data:[{id:'renamed-main'},{id:'unmatched'}]},'/model_info':sgModel,'/server_info':sgServer},
 vllm:{'/v1/models':vllmList,'/version':{version:'0.12.0'}}
};
async function inspect(replies){const calls=[],result=await adapters.inspect(async(route,body)=>{calls.push({route,body});if(Object.hasOwn(replies,route))return structuredClone(replies[route]);throw Error('HTTP 404');});return {result,calls};}
const row=(result,id)=>result.adapter.rows.find(r=>r.id===id);

test('Halogen overrides llama-shaped props and attaches only the exact main model',async()=>{
 const {result:r,calls}=await inspect(fixtures.halogen);assert.equal(r.kind,'halogen');assert.equal(r.adapter.version,'0.18.13');assert.equal(r.adapter.mode,'read-only');
 assert.deepEqual(r.models.map(({id,loaded,context})=>({id,loaded,context})),[{id:'renamed-main',loaded:true,context:262144},{id:'sidecar',loaded:null,context:null}]);assert.equal(r.context,262144);
 assert.equal(row(r,'context.per_slot').value,262144);assert.equal(row(r,'cache.token_pool').value,1048576);assert.equal(row(r,'runner.parallel').value,8);assert.equal(calls.filter(c=>c.route==='/health').length,1);assert.ok(calls.every(c=>c.body===undefined));
});
test('Halogen preserves unavailable engines, version mismatch, invalid limits and model aliases as unknown',async()=>{
 for(const change of [{engine:{responds:false}},{version:{api:'1',engine:'2',match:false}},{version:{api:'1',engine:'1',match:'true'}},{version:{api:'1',engine:'1'}},{slot_ctx:'262144'},{slot_ctx:0},{model:'different-alias'}]){const {result:r}=await inspect({...fixtures.halogen,'/health':{...halogen,...change}});assert.equal(r.kind,'halogen');assert.equal(r.models[0].context,null);assert.equal(r.context,null);}
 const {result:r}=await inspect({...fixtures.halogen,'/health':{...halogen,engine:{responds:false}}});assert.equal(r.models[0].loaded,false);
});
test('generic health, model names, version-only and partial fingerprints never identify Halogen',async()=>{
 for(const change of [{version:{api:'1'}},{checkpoint_format:'unknown'},{cache_counters:'/other'},{drafters_available:['serial']},{engine:{responds:'true'}}]){const {result:r}=await inspect({...fixtures.halogen,'/health':{...halogen,...change}});assert.notEqual(r.kind,'halogen');}
 const {result:r,calls}=await inspect({'/v1/models':{data:[{id:'halogen-qwen3.8-flash-next'}]},'/health':halogen});assert.equal(r.kind,'openai-compatible');assert.ok(!calls.some(c=>c.route==='/health'));
});
test('SGLang current and legacy metadata attach aliases without treating pool or configured context as active',async()=>{
 for(const legacy of [false,true]){const replies={'/v1/models':fixtures.sglang['/v1/models'],[legacy?'/get_model_info':'/model_info']:sgModel,[legacy?'/get_server_info':'/server_info']:sgServer};const {result:r,calls}=await inspect(replies);assert.equal(r.kind,'sglang');assert.equal(r.adapter.version,'0.5.8');assert.equal(r.context,null);assert.ok(r.models.every(m=>m.loaded===null&&m.context===null));assert.equal(row(r,'context.configured').value,32768);assert.equal(row(r,'context.configured').provenance,'configuration');assert.equal(row(r,'cache.token_pool').value,131072);assert.equal(row(r,'capability.vision').value,false);assert.ok(row(r,'runner.version').source.includes(legacy?'/get_server_info':'/server_info'));assert.ok(!calls.some(c=>c.route.includes('health')));}
});
test('SGLang discovery never calls health even when llama-shaped props coexist',async()=>{
 const {result:r,calls}=await inspect({...fixtures.sglang,'/props':fixtures.halogen['/props'],'/health':halogen});assert.equal(r.kind,'sglang');assert.ok(!calls.some(c=>c.route==='/health'||c.route==='/health_generate'));
});
test('SGLang requires both typed metadata surfaces and consistent model identity',async()=>{
 for(const change of [{version:1},{internal_states:{}},{max_total_num_tokens:'131072'},{model_path:'/other'}]){const {result:r}=await inspect({...fixtures.sglang,'/server_info':{...sgServer,...change}});assert.equal(r.kind,'openai-compatible');}
 for(const change of [{model_path:null},{is_generation:'true'}]){const {result:r}=await inspect({...fixtures.sglang,'/model_info':{...sgModel,...change}});assert.equal(r.kind,'openai-compatible');}
 const {result:r}=await inspect({...fixtures.sglang,'/server_info':{...sgServer,context_length:null}});assert.equal(r.kind,'sglang');assert.equal(row(r,'context.configured').value,null);assert.equal(row(r,'context.configured').provenance,'unknown');
});
test('vLLM combines native version with branded model metadata, reuses listing and preserves unknown loaded state',async()=>{
 const {result:r,calls}=await inspect(fixtures.vllm);assert.equal(r.kind,'vllm');assert.equal(r.adapter.version,'0.12.0');assert.equal(calls.filter(c=>c.route==='/v1/models').length,1);assert.equal(row(r,'context.model_limit').value,32768);assert.equal(row(r,'context.model_limit').provenance,'model-metadata');assert.equal(r.context,null);assert.ok(r.models.every(m=>m.loaded===null&&m.context===null));assert.equal(r.adapter.models[1].modelLimit,null);
 for(const change of [{max_model_len:'32768'},{max_model_len:0}]){const {result:bad}=await inspect({...fixtures.vllm,'/v1/models':{data:[{...vllmList.data[0],...change}]}});assert.equal(bad.kind,'vllm');assert.equal(row(bad,'context.model_limit').value,null);}
});
test('vLLM is not inferred from version, alias or generic owner alone',async()=>{
 for(const replies of [
  {'/v1/models':{data:[{id:'vllm-model'}]},'/version':{version:'1'}},
  {...fixtures.vllm,'/version':{version:1}},
  {...fixtures.vllm,'/v1/models':{data:[{...vllmList.data[0],owned_by:'generic'}]}},
  {...fixtures.vllm,'/v1/models':{data:[{...vllmList.data[0],root:null}]}}
 ])assert.equal((await inspect(replies)).result.kind,'openai-compatible');
});
test('existing wrapper identity still wins and conflicting new native identities remain generic',async()=>{
 const {result:r}=await inspect({...fixtures.halogen,'/v1/status':{service:'strata'}});assert.equal(r.kind,'strata');
 const {result:lm}=await inspect({...fixtures.vllm,'/api/v1/models':{models:[{key:'renamed-main',type:'llm',loaded_instances:[]}]}});assert.equal(lm.kind,'lmstudio');
 const {result:ambiguous}=await inspect({...fixtures.sglang,...fixtures.vllm});assert.equal(ambiguous.kind,'openai-compatible');assert.ok(ambiguous.adapter.diagnostics.some(d=>/Ambiguous/.test(d.reason)));
});
test('new adapters declare read-only schemas and discovery ports without editing control drivers',()=>{
 for(const id of ['halogen','vllm','sglang']){const s=adapters.CATALOG[id];assert.equal(s.id,id+'/read-only-v1');assert.ok(s.sources.every(u=>u.startsWith('https://')));for(const f of s.settings){assert.equal(f.editable,false);assert.equal(f.default,null);assert.equal(f.validRange,null);assert.ok(f.readSource);}}
 assert.ok(adapters.ports().includes(8731));assert.ok(adapters.ports().includes(30000));assert.equal(adapters.ports().filter(p=>p===8000).length,1);
});
test('conditional probes run after passive metadata, share requests and reject unsafe condition results',async()=>{
 const calls=[],registry=adapters.createRegistry([{id:'conditional',probes:[{key:'native.props',route:'/props'},{key:'native.health',route:'/health',when:d=>d.native.props?.passive===true},{key:'native.other',route:'/health',when:()=>true},{key:'native.skipped',route:'/skipped',when:()=>false},{key:'native.async',route:'/async',when:async()=>{throw Error('bad');}},{key:'native.throws',route:'/throws',when:()=>{throw Error('bad');}}],detect:d=>d.native.health?.service==='conditional'}]);
 const result=await registry.probe(async route=>{calls.push(route);return route==='/props'?{passive:true}:{service:'conditional'};});assert.equal(result.kind,'conditional');assert.deepEqual(calls,['/props','/health']);assert.equal(result.native.skipped,null);assert.equal(result.adapter.diagnostics.length,2);
 assert.throws(()=>registry.register({id:'invalid',probes:[{key:'native.invalid',route:'/health',when:true}],detect:()=>false}),/condition/);
});
for(const kind of Object.keys(fixtures))test(kind+' attaches through authenticated core.inspect using only metadata GETs',async t=>{
 const calls=[],server=http.createServer((req,res)=>{calls.push({route:req.url,method:req.method,auth:req.headers.authorization});res.setHeader('Content-Type','application/json');if(Object.hasOwn(fixtures[kind],req.url))return res.end(JSON.stringify(fixtures[kind][req.url]));res.statusCode=404;res.end('{}');});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});
 const result=await require('../src/core.cjs').inspect('http://127.0.0.1:'+server.address().port,'native-key');assert.equal(result.kind,kind);assert.equal(result.capabilities.remoteRestart,false);assert.equal(result.adapter.mode,'read-only');assert.ok(calls.every(c=>c.method==='GET'&&c.auth==='Bearer native-key'));assert.ok(!calls.some(c=>/chat|generate|restart|load|tokenize/.test(c.route)));assert.equal(calls.filter(c=>c.route==='/v1/models').length,1);
});
test('new native probes never bypass a rejected model-list credential',async()=>{
 for(const status of [401,403]){const calls=[];await assert.rejects(adapters.inspect(async route=>{calls.push(route);throw Error('HTTP '+status);}),new RegExp('HTTP '+status));assert.deepEqual(calls,['/v1/models']);}
});
