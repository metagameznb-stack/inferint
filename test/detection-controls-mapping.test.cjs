"use strict";
// Camp 7 — detection→controls mapping. Every environment Inferint can detect
// must expose its actual control branch: a native lifecycle driver where one
// exists (llama.cpp, lmstudio, ollama, strata, loom), or the environment-named
// scoped-request branch otherwise. A detected kind must never map to a dead
// end, and scoped environments must not share one anonymous panel.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const core=require('../src/core.cjs');
const {ControlService}=require('../src/control/service.cjs');
const adapters=require('../src/runner-adapters.cjs');
const {createDrivers}=require('../src/control/drivers.cjs');

const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-detection-controls-'));
const drivers=createDrivers({store:{root},inspect:async()=>{throw Error('unused')},request:async()=>{throw Error('unused')},audit:()=>{}});

// Kinds with a native lifecycle driver: defs must mirror the shipped runner
// schema (that environment's actual settings surface) and actions must match.
const NATIVE={
 'llama.cpp':{actions:['reload']},
 lmstudio:{actions:['reload','unload','load']},
 ollama:{actions:['reload','unload','load']},
 strata:{actions:['reload','unload','load']},
};
// Inference-only environments: no lifecycle authority; the scoped-request
// branch must name its environment so panels are never anonymous.
const SCOPED={
 'openai-compatible':'OpenAI-compatible server',
 tabbyapi:'TabbyAPI',
 koboldcpp:'KoboldCpp',
 tgi:'Text Generation Interface',
 vllm:'vLLM',
 sglang:'SGLang',
 halogen:'Halogen',
 'mlx-lm':'MLX-LM',
 lmdeploy:'LMDeploy',
};

function store(){const s=new core.Store(fs.mkdtempSync(path.join(os.tmpdir(),'inferint-detection-')));s.state.connections=[{id:'c',base:'http://127.0.0.1:1234',models:[{id:'qwen3'},{id:'koboldml'}]}];s.save();return s;}
async function detect(routes){return adapters.inspect(async route=>{if(!Object.hasOwn(routes,route))throw Error('HTTP 404 on '+route);return routes[route];});}

test('every detected environment maps to a real control branch (no dead ends)',()=>{
 for(const [kind,expected] of Object.entries(NATIVE)){
  const d=drivers[kind];
  assert.ok(d,kind+' must expose a native control driver');
  for(const fn of ['authorize','read','execute','verify','restore'])assert.equal(typeof d[fn],'function',kind+'.'+fn+' must be a function');
  assert.deepEqual(d.actions,expected.actions,kind+' actions');
  assert.equal(typeof d.scope,'string');
  const schema=JSON.parse(fs.readFileSync(path.join(__dirname,'..','schemas','runners',kind+'.json'),'utf8'));
  assert.deepEqual(d.defs,schema.control.settings,kind+' defs must mirror schemas/runners/'+kind+'.json');
 }
 for(const [kind,label] of Object.entries(SCOPED)){
  const d=drivers[kind];
  assert.ok(d,kind+' must expose the scoped-request branch');
  assert.deepEqual(d.actions,[],kind+' has no lifecycle authority');
  assert.deepEqual(d.defs,[]);
  assert.ok(d.scope.startsWith(label+':'),kind+' scope must name its environment, got: '+d.scope);
  assert.match(d.scope,/Inferint request settings only/);
 }
 assert.ok(drivers.loom,'loom keeps its dedicated local-process driver');
});

test('a detected Strata server exposes its controls end to end',async()=>{
 const found=await detect({'/v1/models':{data:[{id:'qwen3'}]},'/v1/status':{service:'strata',engine:'0.1.45',model:'qwen3',loaded:true,context:{native:32768},activity:{in_flight:0}},'/config':{}});
 assert.equal(found.kind,'strata');
 const status={service:'strata',engine:'0.1.45',model:'qwen3',loaded:true,context:{native:32768},activity:{in_flight:0}};
 const service=new ControlService({store:store(),drivers,inspect:async()=>({kind:'strata',version:'0.1.45',models:[{id:'qwen3'}],status}),busy:()=>false});
 await service.enable('http://127.0.0.1:1234','qwen3');
 const view=service.view('http://127.0.0.1:1234','qwen3');
 assert.deepEqual(view.actions,['reload','unload','load']);
 assert.match(view.scope,/Strata/);
 assert.ok(view.settings.some(s=>s.id==='temperature'),'Strata exposes scoped request controls');
 assert.ok(view.settings.some(s=>s.id==='top_p'),'Strata exposes scoped request controls');
});

test('a detected KoboldCpp server branches to environment-named scoped controls',async()=>{
 const found=await detect({'/v1/models':{data:[{id:'koboldml'}]},'/api/extra/version':{result:'KoboldCpp',version:'1.12.0',llm:true},'/api/v1/model':{result:'koboldml'},'/api/extra/true_max_context_length':{value:4096}});
 assert.equal(found.kind,'koboldcpp');
 const service=new ControlService({store:store(),drivers,inspect:async()=>({kind:'koboldcpp',models:[{id:'koboldml'}]}),busy:()=>false});
 await service.enable('http://127.0.0.1:1234','koboldml',{requestOnly:true});
 const view=service.view('http://127.0.0.1:1234','koboldml');
 assert.equal(view.requestOnly,true);
 assert.deepEqual(view.actions,[]);
 assert.match(view.scope,/^KoboldCpp:/);
});

test('detected llama.cpp and ollama map to their native branches',async()=>{
 const cpp=await detect({'/v1/models':{data:[{id:'model.gguf'}]},'/props':{default_generation_settings:{n_ctx:4096}},'/slots':[]});
 assert.equal(cpp.kind,'llama.cpp');
 const ollama=await detect({'/v1/models':{data:[{id:'llama3'}]},'/api/version':{version:'0.3.14'},'/api/tags':{models:[{name:'llama3'}]},'/api/ps':{models:[]},'/api/show':{}});
 assert.equal(ollama.kind,'ollama');
 const schema=JSON.parse(fs.readFileSync(path.join(__dirname,'..','schemas','runners','llama.cpp.json'),'utf8'));
 assert.equal(drivers['llama.cpp'].defs.length,schema.control.settings.length);
});

test('an unmapped detected kind names the environment instead of a bare dead end',async()=>{
 const registry={controls:()=>({'openai-compatible':require('../src/control/request-driver.cjs').create({kind:'openai-compatible'})})};
 const partial=createDrivers({store:{root},inspect:async()=>({kind:'koboldcpp',models:[{id:'koboldml'}]}),request:async()=>{throw Error('unused')},audit:()=>{}},{registry});
 const service=new ControlService({store:store(),drivers:partial,inspect:async()=>({kind:'koboldcpp',models:[{id:'koboldml'}]}),busy:()=>false});
 await assert.rejects(()=>service.enable('http://127.0.0.1:1234','koboldml'),/koboldcpp/);
});