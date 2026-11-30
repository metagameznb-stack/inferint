'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const adapters=require('../src/runner-adapters.cjs'),{NativeSettingsStaging}=require('../src/runner-settings-staging.cjs');
const base='http://127.0.0.1:19990',model='fixture';
function fixture(t,kind='vllm',registry=adapters){const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-native-stage-')),audits=[],store={root,state:{connections:[{base,kind,models:[{id:model}]}]},audit:(kind,detail)=>audits.push({kind,detail})};let time=10000,observed={kind,version:'test-build-1',models:[{id:model}]},reads=0;const service=new NativeSettingsStaging({store,registry,inspect:async()=>{reads++;return structuredClone(observed);},now:()=>time});t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return {store,service,audits,observed,reads:()=>reads,advance:ms=>{time+=ms;}};}
const proposal={request:{temperature:0,extra_feature:{enabled:false,options:[0,null,'value']}},startup:{'--tensor-parallel-size':2,'--new-engine-flag':['a','b']},environment:{CUDA_VISIBLE_DEVICES:'0,1',PRIVATE_SETTING:'secret-value'},model:{config:{rope_scaling:{type:'yarn',factor:4}}}};

test('every first adapter stages arbitrary native values without reducing them to a fixed setting whitelist',()=>{
 for(const kind of ['halogen','vllm','sglang','strata','llama.cpp','ollama','lmstudio']){const p=adapters.stageSettings(kind,proposal);assert.deepEqual(p.native,proposal);assert.equal(p.mode,'stage-only');assert.equal(p.applyAvailable,false);assert.equal(p.feasibility,'unknown');assert.equal(p.settings.find(s=>s.key==='extra_feature').support,'unverified');assert.equal(p.catalog.additionalSettings,'unverified');}
});
test('known definitions validate types, ranges and unavailable fields while environment strings remain exact',()=>{
 assert.throws(()=>adapters.stageSettings('vllm',{startup:{'--tensor-parallel-size':'2'}}),/integer/);
 assert.throws(()=>adapters.stageSettings('vllm',{startup:{'--gpu-memory-utilization':1.2}}),/documented values/);
 assert.throws(()=>adapters.stageSettings('sglang',{startup:{'--context-length':0}}),/documented values/);
 assert.deepEqual(adapters.stageSettings('sglang',{startup:{'--context-length':'32k','--mem-fraction-static':null}}).native,{startup:{'--context-length':'32k','--mem-fraction-static':null}});
 assert.throws(()=>adapters.stageSettings('halogen',{environment:{HALOGEN_CTX:262144}}),/strings/);
 const p=adapters.stageSettings('halogen',{environment:{HALOGEN_CTX:'262144'}});assert.equal(p.settings[0].support,'documented');assert.equal(p.native.environment.HALOGEN_CTX,'262144');
 assert.equal(adapters.stageSettings('openai-compatible',proposal).settings.find(s=>s.key==='extra_feature').support,'unverified');
 for(const invalid of [null,[],{unknown:{}},{request:[]},{request:{bad:Infinity}},{request:{bad:()=>true}},{request:{bad:'x'.repeat(256*1024)}}])assert.throws(()=>adapters.stageSettings('vllm',invalid));
});
test('a new adapter can provide dynamic staging constraints without edits to consumers',()=>{
 const registry=adapters.createRegistry([{id:'custom',probes:[],detect:()=>true,staging:c=>({scopes:['request'],settings:[{scope:'request',key:'custom',type:'integer',min:0,max:c.limit},{scope:'request',key:'disabled',type:'boolean',available:false}]})}]);
 assert.equal(registry.stageSettings('custom',{request:{custom:0,new_field:[false]}},{limit:10}).settings[0].support,'documented');
 assert.throws(()=>registry.stageSettings('custom',{request:{custom:11}},{limit:10}),/documented values/);assert.throws(()=>registry.stageSettings('custom',{request:{disabled:true}},{limit:10}),/unsupported/);assert.throws(()=>registry.stageSettings('custom',{startup:{custom:1}},{limit:10}),/scope/);
});
test('nested JSON schemas remain inert data, including valid property names resembling JavaScript prototypes',()=>{
 const native=JSON.parse('{"request":{"response_format":{"schema":{"properties":{"constructor":{"type":"string"},"__proto__":{"type":"string"}}}}}}');const p=adapters.stageSettings('vllm',native);assert.deepEqual(p.native,native);assert.equal({}.type,undefined);
});
test('drafts persist with setting provenance and no live control token; values stay out of activity logs',async t=>{
 const f=fixture(t),evaluated=await f.service.evaluate({base,model,native:proposal});assert.equal(f.audits.length,0);assert.equal(f.service.status(base,model),null);
 const draft=await f.service.stage({base,model,native:proposal,expectedSnapshotId:evaluated.snapshotId});assert.equal(f.reads(),2);assert.equal(draft.phase,'staged');assert.equal(draft.applyAvailable,false);assert.equal(draft.token,undefined);assert.deepEqual(draft.native,proposal);assert.equal(f.service.status(base,model).needsReevaluation,false);assert.ok(!JSON.stringify(f.audits).includes('secret-value'));
 const reopened=new NativeSettingsStaging({store:f.store,inspect:async()=>f.observed});assert.deepEqual(reopened.status(base,model).native,proposal);assert.equal(reopened.status(base,model).needsReevaluation,true);
});
test('stage pins the exact reviewed proposal, target, version, catalog and expiry',async t=>{
 const f=fixture(t),e=await f.service.evaluate({base,model,native:proposal});
 await assert.rejects(f.service.stage({base,model,native:{request:{temperature:1}},expectedSnapshotId:e.snapshotId}),/changed after evaluation/);
 f.observed.version='new-build';await assert.rejects(f.service.stage({base,model,native:proposal,expectedSnapshotId:e.snapshotId}),/version or adapter schema changed/);assert.equal(f.service.status(base,model),null);
 f.observed.version='test-build-1';f.advance(300001);await assert.rejects(f.service.stage({base,model,native:proposal,expectedSnapshotId:e.snapshotId}),/expired/);
 const latest=await f.service.evaluate({base,model,native:proposal});f.observed.models=[];await assert.rejects(f.service.stage({base,model,native:proposal,expectedSnapshotId:latest.snapshotId}),/Runner or model changed/);
});
test('adapter schema changes invalidate reviews and empty documents cannot create staged drafts',async t=>{
 const descriptor={id:'custom',probes:[],detect:()=>true,staging:{revision:1,scopes:['request'],settings:[]}},registry=adapters.createRegistry([descriptor]),f=fixture(t,'custom',registry),native={request:{new_setting:true}},e=await f.service.evaluate({base,model,native});
 descriptor.staging.revision=2;await assert.rejects(f.service.stage({base,model,native,expectedSnapshotId:e.snapshotId}),/schema changed/);
 const empty=await f.service.evaluate({base,model,native:{}});await assert.rejects(f.service.stage({base,model,native:{},expectedSnapshotId:empty.snapshotId}),/at least one/);
});
test('authenticated HTTP inspection and native draft staging issue only metadata GETs',async t=>{
 const f=fixture(t),calls=[],server=http.createServer((req,res)=>{calls.push({route:req.url,method:req.method,key:req.headers.authorization});res.setHeader('Content-Type','application/json');if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:model,owned_by:'vllm',root:'/models/test'}]}));if(req.url==='/version')return res.end(JSON.stringify({version:'test-vllm'}));res.statusCode=404;res.end('{}');});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});const endpoint='http://127.0.0.1:'+server.address().port;f.store.state.connections[0].base=endpoint;
 const service=new NativeSettingsStaging({store:f.store,inspect:url=>require('../src/core.cjs').inspect(url,'fixture-key')}),e=await service.evaluate({base:endpoint,model,native:proposal});const draft=await service.stage({base:endpoint,model,native:proposal,expectedSnapshotId:e.snapshotId});assert.equal(draft.version,'test-vllm');assert.ok(calls.every(c=>c.method==='GET'&&c.key==='Bearer fixture-key'));assert.ok(!calls.some(c=>/completion|restart|generate/.test(c.route)));
});
