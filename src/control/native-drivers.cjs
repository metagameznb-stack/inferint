"use strict";

const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');const {spawn,execFile}=require('node:child_process');const S=require('../runner-settings.cjs');const {PlatformAdapter}=require('../platform.cjs');

const extension=require('./context-extension.cjs'),{readGguf}=require('../context/metadata.cjs');
const performance=require('./performance.cjs');
const children=new Map();

const wait=ms=>new Promise(r=>setTimeout(r,ms));const clone=x=>JSON.parse(JSON.stringify(x));

const NUM=(id,label,min,max)=>({id,label,type:'integer',min,max,scope:'reload'});const BOOL=(id,label)=>({id,label,type:'boolean',scope:'reload'});

function createDrivers({store,inspect,request,platform=new PlatformAdapter(),audit=()=>{}}){
 const cacheDirectory=()=>require('../sessions/native-slots.cjs').privateDirectory(store.root);

 async function poll(fn,timeout=180000){const deadline=Date.now()+timeout;let last;do{try{return await fn();}catch(e){last=e;await wait(600);}}while(Date.now()<deadline);throw new Error('Verification timed out: '+last?.message);}

 async function processRecipe(c){if(!['win32','linux'].includes(platform.platform))throw new Error('Local process takeover is not qualified on platform '+platform.platform);const p=await platform.processAt(Number(new URL(c.base).port));if(!p.pid.value||!p.executable.value||!p.startedAt?.value||!Array.isArray(p.arguments.value))throw new Error('Process identity/arguments are unavailable');if(!/^llama-server(?:\.exe)?$/i.test(path.basename(p.executable.value)))throw new Error('Only a directly identified llama-server can be process-managed');if(p.arguments.value.some(a=>a.includes('[REDACTED]')))throw new Error('Cannot reconstruct a launch containing redacted credentials');for(const flag of ['--model','-m','--mmproj','-mm','--chat-template-file']){const value=S.readFlag(p.arguments.value,[flag]).value;if(value&&!path.isAbsolute(value))throw new Error('Relative model/projector/template paths need an explicit owned launch profile');}return {pid:p.pid.value,startedAt:p.startedAt.value,command:p.executable.value,args:p.arguments.value,cwd:path.dirname(p.executable.value)};}

 function processMatches(a,b){return a.pid===b.pid&&a.startedAt===b.startedAt&&a.command===b.command&&JSON.stringify(a.args)===JSON.stringify(b.args);}

 async function stopProcess(b){let now;const owned=children.get(b.id);try{now=await processRecipe({base:b.base});}catch(e){if(owned&&owned.exitCode===null){owned.kill();await poll(async()=>{if(owned.exitCode===null)throw new Error('Owned child is exiting');return true;},20000);return;}throw e;}if(!processMatches(now,b.authority.recipe)){if(owned?.pid===now.pid&&owned.exitCode===null&&now.command===b.authority.recipe.command&&JSON.stringify(now.args)===JSON.stringify(b.authority.recipe.args)){owned.kill();await poll(async()=>{if(owned.exitCode===null)throw new Error('Owned child is exiting');return true;},20000);return;}throw new Error('Process identity changed; re-authorize controls');}if(process.platform==='win32')await new Promise((resolve,reject)=>execFile('taskkill.exe',['/PID',String(now.pid),'/T','/F'],{windowsHide:true,timeout:15000},e=>e?reject(e):resolve()));else process.kill(now.pid,'SIGTERM');await poll(async()=>{const p=await platform.processAt(Number(new URL(b.base).port));if(p.pid.value)throw new Error('Old listener is still present');return true;},20000);}

 async function launch(b,recipe){const p=await platform.processAt(Number(new URL(b.base).port));if(p.pid.value)throw new Error('Endpoint occupied; refusing to launch a duplicate');const log=path.join(store.root,'runner-control','process-'+b.id+'.log'),fd=fs.openSync(log,'a',0o600);let child;try{child=spawn(recipe.command,recipe.args,{cwd:recipe.cwd,windowsHide:true,detached:true,shell:false,stdio:['ignore',fd,fd]});}finally{fs.closeSync(fd);}children.set(b.id,child);child.on('error',e=>audit('control.process-error',{id:b.id,error:e.message}));if(!child.pid)throw new Error('Runner launch failed');b.authority.recipe={...clone(recipe),pid:child.pid};store.save();child.unref();await poll(async()=>{const c=await inspect(b.base);if(!c.models.some(m=>m.id===b.model))throw new Error('Expected model missing');const response=await fetch(b.base+'/health',{redirect:'error',signal:AbortSignal.timeout(2000)});if(!response.ok||(await response.json()).status!=='ok')throw new Error('Model health is not ready');const observed=await processRecipe(c);if(observed.pid!==child.pid)throw new Error('New endpoint is not the launched child');b.authority.recipe=observed;store.save();return c;});}

 const cpp={defs:[NUM('context_tokens','Total context tokens',1024,65536),NUM('parallel','Concurrent slots',1,8),NUM('threads','CPU threads',1,256)],actions:['reload'],scope:'Verified local process restart',
 temporaryUnload:async(b)=>{await stopProcess(b);const p=await platform.processAt(Number(new URL(b.base).port));if(p.pid.value)throw Error('The saved process has not released its endpoint');},

 authorize:async c=>({mode:'explicit-local-process-control',recipe:await processRecipe(c)}),

 read:async(c,b)=>{const recipe=await processRecipe(c);if(!processMatches(recipe,b.authority.recipe))throw new Error('Authorized process changed; re-authorize controls');let fields={};try{const file=S.readFlag(recipe.args,['--model','-m']).value;if(file)fields=readGguf(file).fields;}catch{}const ext=extension.observe(recipe.args,fields,c.version),perf=performance.observe(recipe.args,fields,c.version,await platform.inventory?.(),await performance.devices(recipe.command));const n=c.props?.default_generation_settings?.n_ctx,parallel=c.props?.total_slots,k=S.readFlag(recipe.args,['--cache-type-k','-ctk']).value,v=S.readFlag(recipe.args,['--cache-type-v','-ctv']).value,flash=S.readFlag(recipe.args,['--flash-attn','-fa']).value,offload=recipe.args.filter(a=>['--kv-offload','-kvo','--no-kv-offload','-nkvo'].includes(a)).at(-1),formats=/^b11960(?:-|$)/.test(c.version||'')?['f16','q8_0','q4_0']:['f16'];return {loaded:true,busy:Array.isArray(c.slots)?c.slots.filter(s=>s.is_processing===true).length:null,context:n,extension:ext.extension,performance:perf.performance,compatibility:{...require('./generation.cjs').samplerCompatibility(c.props?.default_generation_settings?.params?.samplers),session_cache_enabled:{status:/^b11960(?:-|$)/.test(c.version||'')?'supported':'unsupported',reason:'Native slot-state mapping is validated only for llama.cpp b11960; enabling requires a reviewed restart.'}},vocabSize:c.models.find(m=>m.id===b.model)?.metadata?.n_vocab??null,sources:{...ext.sources,...perf.sources,session_cache_enabled:'Observed --slot-save-path; private Inferint directory match',context_tokens:'Runtime report (per-slot context × active slots)',parallel:'Runtime report',threads:'Observed launch flag',kv_format:'Observed launch flags (K + V)',flash_attention:'Observed launch flag; runtime activation unverified',kv_gpu_offload:'Observed launch flag; actual placement unverified'},values:{...ext.values,...perf.values,session_cache_enabled:S.readFlag(recipe.args,['--slot-save-path']).value===cacheDirectory(),context_tokens:Number.isInteger(n)&&Number.isInteger(parallel)?n*parallel:null,parallel:parallel??null,threads:Number(S.readFlag(recipe.args,['--threads','-t']).value)||null,kv_format:k&&k===v&&['f16','q8_0','q4_0'].includes(k)?k:null,flash_attention:flash==='on'?true:flash==='off'?false:null,kv_gpu_offload:offload?['--kv-offload','-kvo'].includes(offload):null},kv:{keyType:k,valueType:v},kv_formats:formats,modelLimit:c.models.find(m=>m.id===b.model)?.metadata?.n_ctx_train??null,recipe,model:b.model,version:c.version,public:{values:{context_tokens:n&&parallel?n*parallel:null,parallel},pid:recipe.pid,command:recipe.command,args:recipe.args}};},

 targetContext:(before,changes)=>Math.floor((changes.context_tokens??before.values.context_tokens)/(changes.parallel??before.values.parallel)),

 validateChanges:(before,changes)=>{if(!before)return;if(Object.hasOwn(changes,'session_cache_enabled')&&!/^b11960(?:-|$)/.test(before.version||''))throw new Error('Native session storage is not mapped for this runner version');extension.validate(before,changes);performance.validate(before,changes);const format=changes.kv_format??before.values.kv_format,flash=changes.flash_attention??before.values.flash_attention;if(changes.kv_format&&!before.kv_formats.includes(changes.kv_format))throw new Error('KV format is not validated for this runner build');if(format&&format!=='f16'&&flash!==true)throw new Error('Quantized KV requires explicitly enabled Flash Attention in this control policy');},

 execute:async(b,before,changes)=>{let args=performance.argsFor(clone(before.recipe.args),before,changes);for(const [id,names]of [['context_tokens',['--ctx-size','-c']],['parallel',['--parallel','-np']],['threads',['--threads','-t']]])if(changes[id]!=null)args=S.writeFlag(args,names,changes[id]);for(const def of extension.defs)if(Object.hasOwn(changes,def.id))args=S.writeFlag(args,[def.flag],changes[def.id]);if(changes.kv_format){args=S.writeFlag(args,['--cache-type-k','-ctk'],changes.kv_format);args=S.writeFlag(args,['--cache-type-v','-ctv'],changes.kv_format);}if(changes.flash_attention!==undefined)args=S.writeFlag(args,['--flash-attn','-fa'],changes.flash_attention?'on':'off');if(changes.kv_gpu_offload!==undefined){args=args.filter(a=>!['--kv-offload','-kvo','--no-kv-offload','-nkvo'].some(n=>a===n||a.startsWith(n+'=')));args.push(changes.kv_gpu_offload?'--kv-offload':'--no-kv-offload');}if(changes.session_cache_enabled!==undefined){if(changes.session_cache_enabled){fs.mkdirSync(cacheDirectory(),{recursive:true});args=S.writeFlag(args,['--slot-save-path'],cacheDirectory());}else{for(let i=args.length-1;i>=0;i--)if(args[i]==='--slot-save-path'){args.splice(i,2);}else if(args[i].startsWith('--slot-save-path='))args.splice(i,1);}}await stopProcess(b);await launch(b,{...before.recipe,args});},

 verify:async(c,b,before,changes)=>{if(c.kind!=='llama.cpp'||!c.models.some(m=>m.id===b.model))throw new Error('Runner/model identity mismatch');const actual=await cpp.read(c,b);if(actual.recipe.pid!==b.authority.recipe.pid)throw new Error('Unexpected listening process');for(const [id,v]of Object.entries({...before.values,...changes}))if(!(id==='gpu_layers'&&(changes.gpu_layer_mode??before.values.gpu_layer_mode)!=='custom')&&v!=null&&actual.values[id]!==v)throw new Error(id+' verification mismatch');return {values:actual.values,method:'Runtime context/slots; threads confirmed in launch arguments',kv:'rebuild'};},

 restore:async(b,before)=>{try{await stopProcess(b);}catch(e){const p=await platform.processAt(Number(new URL(b.base).port));if(p.pid.value)throw e;}await launch(b,before.recipe);}

 };

 function lmTarget(c,b){const m=c.native?.lmModels?.models.find(m=>m.key===b.authority.modelKey);if(!m)throw new Error('Authorized LM Studio model key disappeared');return {m,inst:m.loaded_instances?.find(i=>i.id===b.authority.instanceId)||null};}

 const lm={defs:[NUM('context_tokens','Instance context tokens',512,65536),NUM('eval_batch_size','Evaluation batch size',32,4096),BOOL('flash_attention','Flash attention'),BOOL('offload_kv_cache_to_gpu','KV GPU offload')],actions:['reload','unload','load'],scope:'LM Studio model instance unload/load; daemon stays running',

 authorize:async(c,model)=>{const m=c.native?.lmModels?.models.find(m=>m.type==='llm'&&(m.key===model||m.loaded_instances?.some(i=>i.id===model)));if(!m)throw new Error('LM Studio model key unavailable');const inst=m.loaded_instances?.find(i=>i.id===model)||(m.loaded_instances?.length===1?m.loaded_instances[0]:null);return {mode:'native-model-instance-control',modelKey:m.key,instanceId:inst?.id||model};},

 read:async(c,b)=>{const {m,inst}=lmTarget(c,b),cfg=inst?.config||b.lastKnown?.config||{};return {loaded:!!inst,modelLimit:m.max_context_length??null,context:cfg.context_length??null,values:{context_tokens:cfg.context_length??null,parallel:cfg.parallel??null,eval_batch_size:cfg.eval_batch_size??null,num_experts:cfg.num_experts??null,flash_attention:cfg.flash_attention??null,offload_kv_cache_to_gpu:cfg.offload_kv_cache_to_gpu??null},config:clone(cfg),...(b.authority.optimization?.protocol===3?{sdkConfig:clone(b.authority.optimization.nativeConfig)}:{}),modelKey:m.key,identity:{architecture:m.architecture??null,quantization:m.quantization??null,size:m.size_bytes??null},instanceId:inst?.id||null,public:{modelKey:m.key,instanceId:inst?.id,config:cfg}};},

 execute:async(b,before,changes,action)=>{if(b.authority.optimization?.protocol===3){if(!lm.sdkReload)throw Error('SDK-aware control bridge is unavailable');return lm.sdkReload(b,before,changes,action);}if(before.loaded)await request(b.base,'/api/v1/models/unload',{instance_id:before.instanceId});if(action==='unload')return;const config=clone(before.config||{});for(const [k,v]of Object.entries(changes))config[k==='context_tokens'?'context_length':k]=v;if(!config.context_length)throw new Error('Select context length before loading an unconfigured instance');const result=await request(b.base,'/api/v1/models/load',{model:before.modelKey,...config,echo_load_config:true});if(!result.instance_id)throw new Error('Runner did not return a loaded instance ID');b.authority.instanceId=result.instance_id;store.save();},

 verify:async(c,b,before,changes,action)=>{const actual=await lm.read(c,b);if(action==='unload'){if(actual.loaded)throw new Error('Instance is still loaded');return {loaded:false};}if(!actual.loaded)throw new Error('Expected instance not loaded');for(const [id,value]of Object.entries({...before.values,...changes}))if(value!=null&&actual.values[id]!==value)throw new Error(id+' was not applied or preserved');if(before.identity&&JSON.stringify(actual.identity)!==JSON.stringify(before.identity))throw new Error('LM Studio model metadata changed');const expectedConfig={...before.config};for(const [key,value]of Object.entries(changes))expectedConfig[key==='context_tokens'?'context_length':key]=value;for(const [key,value]of Object.entries(expectedConfig))if(JSON.stringify(actual.config[key])!==JSON.stringify(value))throw new Error(key+' configuration was not preserved');return {loaded:true,values:actual.values,instanceId:actual.instanceId,method:'Loaded-instance configuration report; device placement not independently verified',kv:'rebuild'};},

 restore:async(b,before)=>{if(before.sdkConfig&&b.authority.optimization?.protocol===3){if(!lm.sdkReload)throw Error('SDK-aware control bridge is unavailable');return lm.sdkReload(b,before,{},before.loaded?'load':'unload',true);}const c=await inspect(b.base),current=await lm.read(c,b);if(current.loaded)await request(b.base,'/api/v1/models/unload',{instance_id:current.instanceId});if(before.loaded)await lm.execute(b,{...before,loaded:false},{},'load');}

 };

 const oll={defs:[],actions:['reload','unload','load'],scope:'Ollama selected-model unload/load; daemon stays running',authorize:async(c,model)=>{if(!c.native?.tags?.models.some(m=>(m.name||m.model)===model))throw new Error('Ollama model missing');return {mode:'native-selected-model-control'};},

 read:async(c,b)=>{
  const target=ollamaTarget(b);
  const state=require('../inference/ollama-state.cjs').inventory(c.native,target);
  if(state.loaded===null)throw Error('Ollama runtime state unavailable');
  const tag=c.native?.tags?.models?.find(m=>(m.name||m.model)===b.model);
  if(!tag)throw Error('Ollama model no longer installed');
  const identity=tag.digest??null;
  const prior=b.lastKnown;
  const resumeContext=state.context??(identity&&prior?.identity===identity&&prior.target===target?prior.context:null);
  return {loaded:state.loaded,loadedBytes:state.loadedBytes,vramBytes:state.vramBytes,context:state.context,resumeContext,modelLimit:state.modelLimit,
   values:{context_tokens:state.context},identity,target,model:b.model,version:c.version,
   public:{loaded:state.loaded,context:state.context,resumeContext}};
 },
 targetContext:before=>before.resumeContext,
 execute:async(b,before,changes,action)=>{
  const model=ollamaTarget(b);
  if(before.loaded){
   await request(b.base,'/api/generate',{model,keep_alive:0,stream:false});
   await waitForOllama(b,false,before);
  }
  if(action!=='unload'){
   const context=before.resumeContext??before.context;
   await request(b.base,'/api/generate',{model,keep_alive:'10m',stream:false,...(context?{options:{num_ctx:context}}:{})});
   await waitForOllama(b,true,before);
  }
 },
 verify:async(c,b,before,changes,action)=>{
  const actual=await oll.read(c,b);
  if(actual.loaded!==(action!=='unload'))throw Error('Ollama load state mismatch');
  if(before.identity&&actual.identity!==before.identity)throw Error('Ollama model digest changed');
  const expected=before.resumeContext??before.context;
  if(action!=='unload'&&expected&&actual.context!==expected)throw Error('Reload changed active context; native configuration reconciliation required');
  return {loaded:actual.loaded,context:actual.context,method:'/api/ps runtime observation',kv:'rebuild'};
 },
 restore:async(b,before)=>{
  const current=await oll.read(await inspect(b.base),b);
  if(before.identity&&current.identity!==before.identity)throw Error('Ollama model digest changed during recovery');
  await oll.execute(b,{...current,resumeContext:before.context},{},before.loaded?'load':'unload');
 }};
 function ollamaTarget(b){return b.authority.nativeSettingsModel?.instanceId||b.authority.optimization?.instanceId||b.model;}
 async function waitForOllama(b,loaded,before){
  for(let i=0;i<20;i++){
   const state=await oll.read(await inspect(b.base),b);
   if(before.identity&&state.identity!==before.identity)throw Error('Ollama model digest changed');
   if(state.loaded===loaded)return;
   await wait(150);
  }
  throw Error('Ollama did not confirm '+(loaded?'load':'unload')+' in /api/ps');
 }

 const strata={defs:[],actions:['reload','unload','load'],scope:'Strata engine unload/load; API server stays running',authorize:async(c,model)=>{if(c.status?.service!=='strata'||c.status.model!==model)throw new Error('Strata native model identity unavailable');return {mode:'native-selected-model-control'};},

 read:async(c,b)=>{if(c.status?.service!=='strata'||c.status.model!==b.model)throw new Error('Strata model changed');return {loaded:c.status.loaded===true,busy:c.status.activity?.in_flight??null,context:c.status.context?.native??null,values:{context_tokens:c.status.loaded===true?c.status.context?.native:null},version:c.version,model:b.model,public:{loaded:c.status.loaded,context:c.status.context?.native}};},

 execute:async(b,before,changes,action)=>{if(before.loaded)await request(b.base,'/v1/unload',{model:b.model});if(action!=='unload')await request(b.base,'/v1/load',{model:b.model});},

 verify:async(c,b,before,changes,action)=>{const actual=await strata.read(c,b);if(actual.loaded!==(action!=='unload'))throw new Error('Strata load state mismatch');if(action!=='unload'&&before.context!==actual.context)throw new Error('Strata context changed');return {loaded:actual.loaded,context:actual.context,method:'/v1/status',kv:'rebuild'};},

 restore:async(b,before)=>strata.execute(b,await strata.read(await inspect(b.base),b),{},before.loaded?'load':'unload')};

 const drivers={'llama.cpp':cpp,lmstudio:lm,ollama:oll,strata};for(const [kind,driver]of Object.entries(drivers))driver.defs=require('../../schemas/runners/'+kind+'.json').control.settings;return drivers;

}

module.exports={createDrivers};
