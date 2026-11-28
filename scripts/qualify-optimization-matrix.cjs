'use strict';
// Opt-in live lab. Uses existing assets, isolated ports, shared discovery/chat/control,
// and an append-only resource/sample history. Never changes the installed desktop profile.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),net=require('node:net');
const {spawn,execFile}=require('node:child_process');
const core=require('../src/core.cjs');
const {ControlService}=require('../src/control/service.cjs');
const {createDrivers}=require('../src/control/drivers.cjs');
const {PlatformAdapter}=require('../src/platform.cjs');
const {preflight,median,summarize,compare}=require('../src/optimization/experiment-policy.cjs');
const GIB=1024**3,ROOT=path.resolve(__dirname,'../.cache/optimization-matrix'),LAB='E:/agent/runner-lab';
const CPP='E:/agent/llama.cpp/b11960-cuda13.4/llama-server.exe';
const MODELS=[
 {id:'qwen35-08b',lmKey:'qwen35-08b',family:'dense',file:LAB+'/ollama-models/blobs/sha256-889ea3b9143cdc32146c7d530ce5f3d452ec18069086f6f4167ce9ae72a9691f',layers:25,gpuLayers:25},
 {id:'qwen35-4b',lmKey:'qwen3.5-4b',family:'dense',file:'E:/agent/llama.cpp/models/Qwen3.5-4B/Qwen3.5-4B-Q4_K_M.gguf',layers:33,gpuLayers:33},
 {id:'gpt-oss-20b',lmKey:'gpt-oss-lab',family:'moe',file:'F:/llmstudio/models/lmstudio-community/gpt-oss-20b-GGUF/gpt-oss-20b-MXFP4.gguf',layers:25,gpuLayers:16}
];
const hash=x=>crypto.createHash('sha256').update(typeof x==='string'?x:JSON.stringify(x)).digest('hex');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const run=(file,args,options={})=>new Promise((resolve,reject)=>execFile(file,args,{windowsHide:true,timeout:30000,maxBuffer:4*1024**2,...options},(e,out,err)=>e?reject(Object.assign(e,{detail:String(err).slice(-500)})):resolve(String(out).trim())));
function save(file,value){fs.mkdirSync(path.dirname(file),{recursive:true});core.atomic(file,value);}
function append(file,value){fs.appendFileSync(path.join(ROOT,file),JSON.stringify(value)+'\n');}
let active=null,monitor=null,monitorBusy=false,monitorError=null,interrupted=false,stopping=null,runIdentity={};
async function resources(label){
 const out=await run('nvidia-smi',['--query-gpu=memory.total,memory.free,utilization.gpu,temperature.gpu','--format=csv,noheader,nounits']);
 const row=out.split(/\r?\n/)[0].split(',').map(Number),disk=fs.statfsSync(ROOT);
 const value={at:Date.now(),label,ramTotalBytes:os.totalmem(),ramFreeBytes:os.freemem(),gpuTotalBytes:row[0]*1024**2,gpuFreeBytes:row[1]*1024**2,gpuUtilization:row[2],temperatureC:row[3],diskFreeBytes:Number(disk.bavail)*Number(disk.bsize)};
 append('telemetry.jsonl',value);return value;
}
async function check(label,allocation={}){if(interrupted)throw Error('experiment_cancelled');if(monitorError)throw monitorError;const s=await resources(label),g=preflight(s,allocation);if(!g.ok)throw Error('resource_gate: '+g.errors.join(','));return s;}
async function request(base,route,body,timeout=180000){const r=await fetch(base+route,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(timeout)});if(!r.ok)throw Error('HTTP '+r.status+' '+(await r.text()).slice(0,500));return r.json();}
async function freePort(port){await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',()=>reject(Error('Port already occupied: '+port)));s.listen(port,'127.0.0.1',()=>s.close(resolve));});}
function launch(file,args,cwd,env,log){const fd=fs.openSync(log,'a');let child;try{child=spawn(file,args,{cwd,env:{...process.env,...env},windowsHide:true,stdio:['ignore',fd,fd]});}finally{fs.closeSync(fd);}child.on('error',e=>{monitorError=e;});return child;}
async function ready(base,kind,child,timeout=180000){const end=Date.now()+timeout;let last;while(Date.now()<end){await check('loading-'+kind);if(child?.exitCode!=null)throw Error('Runner exited '+child.exitCode);try{
 if(kind==='ollama'){
  // This installed build returns data:null for an empty /v1/models list. Bootstrap
  // against its native health identity, then require shared inspection after import.
  const version=await request(base,'/api/version',undefined,2000);if(typeof version.version!=='string')throw Error('Native version missing');
  const owner=await platform.processAt(Number(new URL(base).port));if(owner.pid.value!==child.pid)throw Error('Bootstrap listener is not the owned child');
  return {kind,version:version.version,bootstrapOnly:true};
 }
 const c=await core.inspect(base);if(c.kind!==kind)throw Error('Unexpected runner identity '+c.kind);if(kind==='llama.cpp')await request(base,'/health',undefined,2000);return c;
 }catch(e){last=e;}await wait(1000);}throw Error('Runner readiness: '+last?.message);}
const platform=new PlatformAdapter();
async function stop(){if(stopping)return stopping;stopping=stopActive().finally(()=>{stopping=null;});return stopping;}
async function stopActive(){
 const a=active;if(!a)return;
 if(a.kind==='llama.cpp'){
   // A restart may have replaced the original child; verify listener identity before killing.
   const recipe=await platform.processAt(a.port);
   if(recipe.pid.value){if(path.resolve(recipe.executable.value||'')!==path.resolve(CPP)||!recipe.arguments.value?.includes(a.alias))throw Error('Refusing to stop an unowned listener');await run('taskkill.exe',['/PID',String(recipe.pid.value),'/T','/F']);}
   else if(a.child?.exitCode===null){a.child.kill();}
   else if(a.control){
     // A harness restart may still be loading and have no listening socket yet.
     const expected=a.control.binding(a.base,a.alias)?.authority?.recipe;
     if(expected?.pid){const processRecord=JSON.parse(await platform.powershell('Get-CimInstance Win32_Process -Filter "ProcessId = '+Number(expected.pid)+'" | Select-Object ProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress')||'null');
       if(processRecord){const {parseWindowsArgs}=require('../src/platform.cjs');if(path.resolve(processRecord.ExecutablePath||'')!==path.resolve(CPP)||JSON.stringify(parseWindowsArgs(processRecord.CommandLine||'').slice(1))!==JSON.stringify(expected.args))throw Error('Refusing to stop an unowned loading process');await run('taskkill.exe',['/PID',String(expected.pid),'/T','/F']);}}
   }
 }else if(a.kind==='ollama'){
   if(!monitorError)try{for(const m of (await request(a.base,'/api/ps',undefined,5000)).models||[])await request(a.base,'/api/generate',{model:m.name,keep_alive:0,stream:false},30000);}catch(e){append('events.jsonl',{at:Date.now(),event:'unload-warning',error:e.message});}
   if(a.child.exitCode===null)try{await run('taskkill.exe',['/PID',String(a.child.pid),'/T','/F']);}catch(error){await wait(500);const owner=await platform.processAt(a.port);if(owner.pid.value||a.child.exitCode===null)throw error;append('events.jsonl',{at:Date.now(),event:'confirmed-exit-race',pid:a.child.pid});}
 }else if(a.kind==='lmstudio'){
   if(a.instance)await request(a.base,'/api/v1/models/unload',{instance_id:a.instance},30000);
 }
 active=null;await wait(1500);append('events.jsonl',{at:Date.now(),event:'stopped',kind:a.kind,model:a.model});
}
function allocation(model,config){const draft=config.draft?fs.statSync(config.draft).size+GIB/2:0;return {ramBytes:Math.min(fs.statSync(model.file).size,16*GIB)+GIB+draft,gpuBytes:fs.statSync(model.file).size*(config.gpuLayers/model.layers)+GIB+config.context*49152+draft};}
async function start(kind,model,config,dir){
 await stop();await check('prelaunch-'+kind+'-'+model.id,allocation(model,config));
 const port={"llama.cpp":19082,ollama:19434,lmstudio:19123}[kind],base='http://127.0.0.1:'+port,alias='inferint-opt-'+model.id+(kind==='ollama'?':latest':'');
 let child,inspection,instance;
 if(kind==='llama.cpp'){
  await freePort(port);
  const file=model.file.endsWith('.gguf')?model.file:path.join(ROOT,'models',model.id+'.gguf');
  const args=['--model',file,'--host','127.0.0.1','--port',String(port),'--alias',alias,'--ctx-size',String(config.context),'--parallel','1','--threads','8','--threads-batch','8','--gpu-layers',String(config.gpuLayers),'--batch-size',String(config.batch),'--ubatch-size',String(config.ubatch),'--cache-type-k',config.kv,'--cache-type-v',config.kv,'--flash-attn','on','--jinja','--reasoning','off','--slots','--perf','--log-verbosity','4',...(config.spec?['--spec-type',config.spec]:[]),...(config.draft?['--model-draft',config.draft,'--spec-draft-ngl','all','--spec-draft-n-max','3']:[])];
  child=launch(CPP,args,path.dirname(CPP),{},path.join(dir,'server.log'));active={kind,port,base,alias,child,model:model.id};inspection=await ready(base,kind,child);
 }else if(kind==='ollama'){
  await freePort(port);
  child=launch(LAB+'/ollama/ollama.exe',['serve'],ROOT,{OLLAMA_HOST:'127.0.0.1:'+port,OLLAMA_MODELS:path.join(ROOT,'ollama-models'),OLLAMA_NO_CLOUD:'1',OLLAMA_NOPRUNE:'1',OLLAMA_NUM_PARALLEL:'1',OLLAMA_MAX_LOADED_MODELS:'1',OLLAMA_CONTEXT_LENGTH:String(config.context),OLLAMA_FLASH_ATTENTION:'1',OLLAMA_KV_CACHE_TYPE:config.kv,OLLAMA_DEBUG:'1',TEMP:path.join(ROOT,'temp'),TMP:path.join(ROOT,'temp')},path.join(dir,'server.log'));
  active={kind,port,base,alias,child,model:model.id};await ready(base,kind,child);
  // Bake startup options into this private model, so later OpenAI/API requests cannot
  // silently reload it with automatic placement or a different context.
  const asset=JSON.parse(fs.readFileSync(path.join(ROOT,'ollama-assets.json'),'utf8')).find(m=>m.id===model.id);
  await request(base,'/api/create',{model:alias,files:{[model.id+'.gguf']:'sha256:'+asset.digest},parameters:{num_ctx:config.context,num_gpu:config.gpuLayers,num_batch:config.batch,num_thread:8,seed:42},stream:false});
  await request(base,'/api/generate',{model:alias,stream:false,keep_alive:'10m',options:{num_ctx:config.context,num_gpu:config.gpuLayers,num_batch:config.batch,num_thread:8}},180000);
  inspection=await core.inspect(base);
 }else{
  // The CLI daemon is an existing vendor installation, not an owned process. Only our model instance is controlled.
  const lms=LAB+'/lmstudio-home/bin/lms.exe';
  const key=model.lmKey;if(!key)throw Error('LM Studio model not imported');
  active={kind,port,base,alias,model:model.id,instance:alias};
  await run(lms,['load',key,'--context-length',String(config.context),'--gpu',String(config.gpuLayers/model.layers),'--parallel','1','--identifier',alias,'--yes'],{timeout:240000});
  inspection=await core.inspect(base);instance=inspection.native?.lmModels?.models.flatMap(m=>m.loaded_instances||[]).find(i=>i.id===alias)?.id||alias;
  active={kind,port,base,alias,model:model.id,instance};
 }
 await check('loaded-'+kind+'-'+model.id);
 if(!inspection.models.some(m=>m.id===alias))throw Error('Expected lab model not discovered');
 const store=new core.Store(path.join(dir,'harness'));store.state.connections=[{id:'lab',base}];store.state.chats=[];store.save();
 const inspect=b=>core.inspect(b),drivers=createDrivers({store,inspect,request});
 const control=new ControlService({store,inspect,drivers,assessPlan:async()=>{const s=await check('harness-control-preflight');return {resourcePreflight:{environmentFingerprint:hash({cpu:os.cpus()[0].model,gpu:s.gpuTotalBytes}),snapshot:s}};}});
 active.control=control;
 await control.enable(base,alias);
 // Exercise real request-level harness controls on every cell without claiming they alter native startup flags.
 const seedSupported=control.view(base,alias).settings.find(s=>s.id==='seed')?.available===true;
 const preview=await control.preview({base,model:alias,patch:{temperature:0,top_p:1,...(seedSupported?{seed:42}:{})}});const transaction=await control.apply(preview.token);
 if(kind==='lmstudio'&&model.family!=='moe'){
   const plan=await control.preview({base,model:alias,patch:{eval_batch_size:config.batch,flash_attention:true}});
   const applied=await control.apply(plan.token);active.instance=control.binding(base,alias).authority.instanceId;
   save(path.join(dir,'native-settings-transaction.json'),applied);
 }
 const transport=kind==='llama.cpp'?{startup:'owned executable argv',harness:'checkpointed process controls + request generation controls',uncontrolled:[]}:kind==='ollama'?{startup:'owned daemon environment',model:'native create/generate API (private model parameters)',harness:'native selected-model lifecycle + supported request controls',uncontrolled:['physical micro-batch size','per-request seed through harness mapping'] }:{startup:'vendor CLI context/GPU fraction/parallel',model:model.family==='moe'?'CLI placement; native API unload only':'harness native API batch/flash-attention and lifecycle',harness:'supported request generation controls',uncontrolled:['KV quantization','physical micro-batch size',...(model.family==='moe'?['GPU placement preservation through native reload API']:[])]};
 save(path.join(dir,'discovery.json'),{kind,version:inspection.version,model:inspection.models.find(m=>m.id===alias),context:inspection.context,requested:config,transport,control:control.view(base,alias),transaction});
 return {kind,model,config,base,alias,control,store,drivers,dir};
}
function prompt(workload,index){
 const prefix='Experiment '+index+' '+hash(String(index)).slice(0,12)+'. ';
 if(workload==='decode')return prefix+'Write a detailed technical explanation of how a hash table handles collisions. Include worked examples, tradeoffs, and implementation advice. Continue for at least 600 words. Answer directly without a preamble.';
 const records=Array.from({length:48},(_,i)=>'Record '+i+': key='+hash('record'+i).slice(0,14)+'; value='+((i*73)%997)+'; category='+['oak','pine','birch'][i%3]+'.').join('\n');
 return prefix+records+'\nExplain how to build an index for these records and check it for consistency. Give a detailed algorithm and examples, at least 600 words. Answer directly.';
}
async function sample(cell,workload,index,warmup=false){
 const before=await check('before-sample'),text=prompt(workload,index),maxTokens=cell.config.maxTokens??256,started=performance.now();let first=null;
 const response=await core.complete({base:cell.base,kind:cell.kind,model:cell.control.targetModel(cell.base,cell.alias)},'',[{role:'user',content:text}],{maxTokens,reasoningEffort:cell.model.id==='gpt-oss-20b'?'low':'none',generation:cell.control.generation(cell.base,cell.alias),signal:AbortSignal.timeout(120000),onDelta:d=>{if(d.text&&first===null)first=performance.now();}});
 const wallMs=performance.now()-started,after=await check('after-sample'),output=response.usage?.completion_tokens,input=response.usage?.prompt_tokens;
 const ttftMs=first===null?null:first-started,serverDecode=response.timings?.predicted_per_second??null,serverPrefill=response.timings?.prompt_per_second??null;
 const result={at:Date.now(),...runIdentity,server:cell.kind,model:cell.model.id,config:cell.config,workload,index,warmup,promptHash:hash(text),responseHash:hash(response.content),inputTokens:input,outputTokens:output,requestedMaxTokens:maxTokens,reasoningCharacters:response.reasoning.length,decodeTps:serverDecode??response.clientDecodeTokensPerSecond,decodeSource:serverDecode?'server-native':'client-visible-stream',prefillTps:serverPrefill??(input/(ttftMs/1000)),prefillSource:serverPrefill?'server-native':'effective-input-tokens/client-TTFT',ttftMs,wallMs,usage:response.usage,timings:response.timings,ramFreeBefore:before.ramFreeBytes,ramFreeAfter:after.ramFreeBytes,gpuFreeBefore:before.gpuFreeBytes,gpuFreeAfter:after.gpuFreeBytes,valid:Number.isInteger(input)&&Number.isInteger(output)&&output>=32&&response.content.trim().length>=80&&first!==null&&input+maxTokens<cell.config.context};
 result.valid&&=Number.isFinite(result.decodeTps)&&result.decodeTps>0&&Number.isFinite(result.prefillTps)&&result.prefillTps>0;
 append('samples.jsonl',result);fs.appendFileSync(path.join(cell.dir,'samples.jsonl'),JSON.stringify(result)+'\n');
 console.log(JSON.stringify({event:'sample',server:cell.kind,model:cell.model.id,config:cell.config.name,workload,index,valid:result.valid,decode:result.decodeTps,ttft:ttftMs,prefill:result.prefillTps}));
 if(!result.valid)throw Error('Invalid sample: '+JSON.stringify({input,output,content:response.content.slice(0,100),ttftMs,context:cell.config.context}));return result;
}
async function benchmark(cell,repetitions=3){const groups={decode:[],prefill:[]};await sample(cell,'decode',-1,true);for(let i=0;i<repetitions;i++)for(const w of Object.keys(groups))groups[w].push(await sample(cell,w,i));return groups;}
async function quality(cell){
 const c=await core.inspect(cell.base),r=await core.complete({...c,model:cell.control.targetModel(cell.base,cell.alias)},'',[{role:'user',content:'Return only the sum of 17 and 26, as digits.'}],{maxTokens:128,generation:cell.control.generation(cell.base,cell.alias),reasoningEffort:cell.model.id==='gpt-oss-20b'?'low':'none',signal:AbortSignal.timeout(60000)});
 const record={pass:/^\s*43\s*[.!]?\s*$/.test(r.content),content:r.content,usage:r.usage};save(path.join(cell.dir,'quality.json'),record);if(!r.content.trim())throw Error('Empty quality response');return record;
}
async function controlProbe(cell){
 const sentinel='PILOT_MEMORY_7391',chat=cell.store.newChat('lab',cell.alias);chat.title='Optimization lifecycle checkpoint';chat.summary='Retain this conversation exactly. Do not execute tools.';chat.messages=[{role:'user',content:'Remember this exact identifier: '+sentinel+'. Reply OK.',status:'complete'},{role:'assistant',content:'OK',status:'complete'}];cell.store.save();const original=JSON.stringify(chat);
 if(cell.kind==='llama.cpp'){
  const p=await cell.control.preview({base:cell.base,model:cell.alias,patch:{context_tokens:cell.config.context+1024}});const changed=await cell.control.apply(p.token);
  const q=await cell.control.preview({base:cell.base,model:cell.alias,patch:{context_tokens:cell.config.context}});const restored=await cell.control.apply(q.token);
  save(path.join(cell.dir,'lifecycle.json'),{changed,restored,verified:restored.view.observation?.captured?.context===cell.config.context});
 }else if(cell.kind==='lmstudio'&&cell.model.family==='moe'){
  save(path.join(cell.dir,'lifecycle.json'),{state:'not-tested',reason:'Native load API does not independently expose/preserve CLI GPU placement; refusing an automatic MoE reload. CLI-owned load/unload is tested separately.'});
 }else{
  const p=await cell.control.preview({base:cell.base,model:cell.alias,action:'reload'});const changed=await cell.control.apply(p.token);if(cell.kind==='lmstudio')active.instance=cell.control.binding(cell.base,cell.alias).authority.instanceId;
  save(path.join(cell.dir,'lifecycle.json'),changed);
 }
 if(JSON.stringify(chat)!==original)throw Error('Harness lifecycle modified durable conversation');
 const reopened=new core.Store(cell.store.root).state.chats.find(c=>c.id===chat.id);if(JSON.stringify(reopened)!==original)throw Error('Lifecycle conversation did not survive store reopen');
 const remembered=await core.complete({base:cell.base,kind:cell.kind,model:cell.control.targetModel(cell.base,cell.alias)},'',require('../src/control/service.cjs').history(chat).concat({role:'user',content:'What exact identifier did I ask you to remember? Reply only with it.'}),{maxTokens:256,generation:cell.control.generation(cell.base,cell.alias),reasoningEffort:cell.model.family==='moe'?'low':'none',signal:AbortSignal.timeout(60000)});
 save(path.join(cell.dir,'lifecycle-recall.json'),{durableConversationUnchanged:true,survivedStoreReopen:true,modelRecallPass:remembered.content.includes(sentinel),response:remembered.content,usage:remembered.usage});
 await quality(cell);
}
async function prepare(){
 fs.mkdirSync(path.join(ROOT,'models'),{recursive:true});fs.mkdirSync(path.join(ROOT,'temp'),{recursive:true});
 const m=MODELS[0],target=path.join(ROOT,'models',m.id+'.gguf');if(!fs.existsSync(target))fs.linkSync(m.file,target);
 const source=fs.readFileSync(__filename),sourceHash=hash(source.toString('utf8'));fs.mkdirSync(path.join(ROOT,'protocols'),{recursive:true});fs.writeFileSync(path.join(ROOT,'protocols',sourceHash+'.cjs'),source);append('events.jsonl',{at:Date.now(),event:'protocol',sourceHash,pid:process.pid,argv:process.argv.slice(2)});
 const hardware={cpu:os.cpus()[0].model,logicalCPUs:os.cpus().length,ramTotalBytes:os.totalmem(),platform:os.platform(),release:os.release(),osVersion:os.version(),gpu:await run('nvidia-smi',['--query-gpu=name,uuid,driver_version,pci.bus_id','--format=csv,noheader'])};
 runIdentity={runId:crypto.randomUUID(),protocolHash:sourceHash,hardwareFingerprint:hash(hardware)};
 const inventory={at:new Date().toISOString(),...runIdentity,hardware,resources:await resources('inventory'),models:MODELS.map(m=>({...m,sizeBytes:fs.statSync(m.file).size,mtimeMs:fs.statSync(m.file).mtimeMs})),objective:{primary:'decode tokens/second',protected:['TTFT','prefill','quality','memory','context'],concurrency:1,qualification:false},sources:['https://github.com/ggml-org/llama.cpp/blob/b11960/tools/server/README.md','https://docs.ollama.com/faq','https://lmstudio.ai/docs/developer/rest/load']};save(path.join(ROOT,'inventory.json'),inventory);append('inventory-history.jsonl',inventory);
 console.log('Prepared '+ROOT);
}
async function prepareOllama(){
 const destination=path.join(ROOT,'ollama-models','blobs');fs.mkdirSync(destination,{recursive:true});const modelRecords=[];
 for(const m of MODELS){await check('prepare-ollama');const h=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(m.file))h.update(chunk);const digest=h.digest('hex'),dest=path.join(destination,'sha256-'+digest);if(!fs.existsSync(dest)){if(path.parse(m.file).root.toLowerCase()!==path.parse(dest).root.toLowerCase()){await check('copy-model',{diskBytes:fs.statSync(m.file).size});await fs.promises.copyFile(m.file,dest);}else fs.linkSync(m.file,dest);}
  modelRecords.push({id:m.id,digest,size:fs.statSync(m.file).size});
 }
 save(path.join(ROOT,'ollama-assets.json'),modelRecords);
 await freePort(19434);const child=launch(LAB+'/ollama/ollama.exe',['serve'],ROOT,{OLLAMA_HOST:'127.0.0.1:19434',OLLAMA_MODELS:path.join(ROOT,'ollama-models'),OLLAMA_NO_CLOUD:'1',OLLAMA_NOPRUNE:'1',TEMP:path.join(ROOT,'temp'),TMP:path.join(ROOT,'temp')},path.join(ROOT,'ollama-prepare.log'));
 active={kind:'ollama',child,base:'http://127.0.0.1:19434',port:19434};await ready(active.base,'ollama',child);
 try{for(const m of modelRecords){const alias='inferint-opt-'+m.id;await request(active.base,'/api/create',{model:alias,files:{[m.id+'.gguf']:'sha256:'+m.digest},stream:false},180000);console.log('Imported '+alias);}}finally{await stop();}
}
async function runMatrix(servers,models){
 const reportFile=path.join(ROOT,'report.json'),report=fs.existsSync(reportFile)?JSON.parse(fs.readFileSync(reportFile,'utf8')):{schema:'inferint.optimization-lab/1',started:new Date().toISOString(),cells:[],qualification:false};
 for(const kind of servers)for(const model of MODELS.filter(m=>!models.length||models.includes(m.id))){
  if(report.cells.some(c=>c.server===kind&&c.model===model.id&&c.state==='completed'))continue;
  const entry={server:kind,model:model.id,family:model.family,started:new Date().toISOString(),state:'running',configs:[]};report.cells.push(entry);save(reportFile,report);
  const base={name:'baseline',context:4096,kv:'f16',batch:256,ubatch:128,gpuLayers:model.gpuLayers,maxTokens:kind==='lmstudio'&&model.family==='moe'?768:256};
  const configs=[base,{...base,name:'context-2048',context:2048},...(kind==='lmstudio'?[]:[{...base,name:'kv-q8',kv:'q8_0'}]),...(kind==='lmstudio'&&model.family==='moe'?[]:[{...base,name:'prefill-512',batch:512,ubatch:256}])];
  if(kind==='llama.cpp')configs.push({...base,name:'ngram',spec:'ngram-simple'});
  if(model.family==='moe')configs.push({...base,name:'offload-18',gpuLayers:18});
  try{
   for(const config of configs){
    const dir=path.join(ROOT,kind.replaceAll('.','-'),model.id,config.name);fs.mkdirSync(dir,{recursive:true});
    console.log(JSON.stringify({event:'configuration',server:kind,model:model.id,config}));
    const result={config,state:'running'};entry.configs.push(result);save(reportFile,report);
    try{const cell=await start(kind,model,config,dir);if(config.name==='baseline')await controlProbe(cell);result.quality=await quality(cell);result.groups=await benchmark(cell,3);result.summary=Object.fromEntries(Object.entries(result.groups).map(([k,s])=>[k,summarize(s)]));result.state='completed';}
    catch(e){result.state='failed';result.error=e.message;console.log(JSON.stringify({event:'config-failed',server:kind,model:model.id,config:config.name,error:e.message}));if(config.name==='baseline'||/resource_gate|ownership|unowned|cancelled/.test(e.message))throw e;}
    finally{await stop();save(reportFile,report);}
   }
   const valid=entry.configs.filter(c=>c.state==='completed'),baseline=valid.find(c=>c.config.name==='baseline');
   // Screening is not validation. Confirm only a prospective decode winner, protecting both workloads.
   const choices=valid.filter(c=>c!==baseline&&baseline.quality?.pass===true&&c.quality?.pass===true&&['decode','prefill'].every(w=>c.summary[w].ttftMs<=baseline.summary[w].ttftMs*1.03&&c.summary[w].prefillTps>=baseline.summary[w].prefillTps*.97)).sort((a,b)=>b.summary.decode.decodeTps-a.summary.decode.decodeTps);
   const winner=choices[0];entry.screeningWinner=winner?.summary.decode.decodeTps>baseline.summary.decode.decodeTps*1.05?winner.config.name:null;
   if(entry.screeningWinner&&kind==='lmstudio'&&model.family==='moe')entry.confirmationDeferred='Screening only: native reasoning-off is rejected for this model, generation budget differs from the common 256-token pilot, and reasoning control remains unverified.';
   else if(entry.screeningWinner){
    const groups=[];for(const [phase,config]of [['control-before',base],['candidate',winner.config],['control-after',base]]){const dir=path.join(ROOT,kind.replaceAll('.','-'),model.id,phase);fs.mkdirSync(dir,{recursive:true});try{const cell=await start(kind,model,config,dir);await quality(cell);groups.push(await benchmark(cell,6));}finally{await stop();}}
    entry.confirmation=Object.fromEntries(['decode','prefill'].map(w=>[w,compare(groups[0][w],groups[1][w],groups[2][w])]));
   }
   entry.state='completed';entry.qualification=false;entry.notes=['Concurrency 1 only','Short synthetic quality smoke; no broad quality certification','No automatic staging or production apply','Screening has three samples per workload; a measured maximum is not a validated winner'];
  }catch(e){entry.state='failed';entry.error=e.message;console.log(JSON.stringify({event:'cell-failed',server:kind,model:model.id,error:e.message}));}
  finally{await stop();entry.finished=new Date().toISOString();save(reportFile,report);}
  if(monitorError||interrupted)break;
 }
 report.updated=new Date().toISOString();save(reportFile,report);console.log('Report '+reportFile);
}
async function supplemental(){
 const evidence=[];
 for(const model of MODELS){
  const base={name:'supplement-control',context:4096,kv:'f16',batch:512,ubatch:256,gpuLayers:model.gpuLayers};
  const configs=model.id==='qwen35-08b'?[base,{...base,name:'mtp-3',spec:'draft-mtp',draft:path.join(ROOT,'models/qwen35-08b-mtp.gguf')}]:model.id==='qwen35-4b'?[base,{...base,name:'draft-simple-3',spec:'draft-simple',draft:path.join(ROOT,'models/qwen35-08b.gguf')}]:[base,{...base,name:'offload-20',gpuLayers:20}];
  for(const config of configs){
   const item={model:model.id,config,state:'running'},dir=path.join(ROOT,'supplemental',model.id,config.name);fs.mkdirSync(dir,{recursive:true});evidence.push(item);
   try{const cell=await start('llama.cpp',model,config,dir);if(config.name==='supplement-control')await controlProbe(cell);item.quality=await quality(cell);item.groups=await benchmark(cell,3);item.state='completed';}
   catch(e){item.state='failed';item.error=e.message;console.log(JSON.stringify({event:'supplement-failed',model:model.id,config:config.name,error:e.message}));}
   finally{await stop();save(path.join(ROOT,'supplemental.json'),evidence);}
   if(monitorError||interrupted)return;
  }
 }
 for(const kind of ['ollama','lmstudio']){
  const model=MODELS.find(m=>m.id==='qwen35-4b'),config={name:'lifecycle-restore',context:4096,kv:'f16',batch:256,ubatch:128,gpuLayers:model.gpuLayers},dir=path.join(ROOT,'supplemental',kind,'lifecycle-restore');fs.mkdirSync(dir,{recursive:true});
  const item={server:kind,model:model.id,config,state:'running'};evidence.push(item);
  try{const cell=await start(kind,model,config,dir);await controlProbe(cell);item.state='completed';}catch(e){item.state='failed';item.error=e.message;}finally{await stop();save(path.join(ROOT,'supplemental.json'),evidence);}
  if(monitorError||interrupted)return;
 }
}
async function contextCapacity(){
 const {nativeRequest}=require('../src/optimization/baseline.cjs'),evidence=[];
 for(const model of MODELS)for(const context of [4096,8192,16384]){
  const config={name:'capacity-'+context,context,kv:'f16',batch:512,ubatch:256,gpuLayers:model.family==='moe'?18:model.gpuLayers};
  const item={model:model.id,config,state:'running',checks:[]},dir=path.join(ROOT,'capacity',model.id,config.name);fs.mkdirSync(dir,{recursive:true});evidence.push(item);
  try{
   const cell=await start('llama.cpp',model,config,dir);
   for(const depth of [.05,.5,.9]){
    await check('before-capacity');const signal=AbortSignal.timeout(180000),secret=hash(model.id+'-'+context+'-'+depth).slice(0,12).toUpperCase();
    let count=Math.floor(context/30),encoded,template,contents;
    for(let iteration=0;iteration<6;iteration++){
     const records=Array.from({length:count},(_,i)=>'Entry '+i+': '+hash('capacity-'+i).slice(0,20)+'. Ordinary reference data.');records.splice(Math.floor(count*depth),0,'The verification code is '+secret+'.');
     contents='Read this reference.\n'+records.join('\n')+'\nWhat is the verification code? Reply only with the exact code.';
     template=await nativeRequest(cell,'/apply-template',{messages:[{role:'user',content:contents}],add_generation_prompt:true},signal);
     encoded=await nativeRequest(cell,'/tokenize',{content:template.prompt,add_special:false,parse_special:true},signal);
     if(!Array.isArray(encoded.tokens)||!encoded.tokens.length)throw Error('Capacity tokenizer unavailable');
     const target=context-256;if(encoded.tokens.length>=target*.95&&encoded.tokens.length<=target)break;
     count=Math.max(8,Math.floor(count*target/encoded.tokens.length)-2);
    }
    if(encoded.tokens.length+128>=context||encoded.tokens.length<(context-256)*.90)throw Error('Capacity target did not fit exact tokenization');
    const result=await nativeRequest(cell,'/completion',{prompt:encoded.tokens,n_predict:128,temperature:0,seed:42,cache_prompt:false,stream:true},signal);
    const accepted=result.tokens_evaluated===encoded.tokens.length&&result.truncated!==true&&result.timings?.cache_n===0;
    item.checks.push({depth,requestedContext:context,inputTokens:encoded.tokens.length,reservedOutputTokens:128,acceptedWithoutTruncation:accepted,retrievalPass:result.text.trim()===secret,response:result.text,timings:result.timings,ttftMs:result.ttftMs,wallMs:result.wallMs});
    save(path.join(ROOT,'capacity.json'),evidence);await check('after-capacity');
   }
   item.state='completed';item.pass=item.checks.every(c=>c.acceptedWithoutTruncation&&c.retrievalPass);
  }catch(e){item.state='failed';item.error=e.message;}
  finally{await stop();save(path.join(ROOT,'capacity.json'),evidence);}
  if(monitorError||interrupted)return;
 }
}
async function probeReasoning(){
 const model=MODELS.find(m=>m.id==='gpt-oss-20b'),config={name:'reasoning-probe',context:4096,kv:'f16',batch:256,ubatch:128,gpuLayers:16},dir=path.join(ROOT,'lmstudio',model.id,'reasoning-probe');fs.mkdirSync(dir,{recursive:true});const results=[];
 try{const cell=await start('lmstudio',model,config,dir);
  for(const [effort,budget]of [['none',256],['low',512]]){await check('reasoning-probe');const at=performance.now(),r=await core.complete({base:cell.base,kind:cell.kind,model:cell.control.targetModel(cell.base,cell.alias)},'',[{role:'user',content:prompt('decode',-1)}],{maxTokens:budget,reasoningEffort:effort,generation:cell.control.generation(cell.base,cell.alias),signal:AbortSignal.timeout(120000)});const value={effort,budget,wallMs:performance.now()-at,visibleCharacters:r.content.length,reasoningCharacters:r.reasoning.length,usage:r.usage,answer:r.content};results.push(value);console.log(JSON.stringify({...value,answer:undefined}));}
  try{const r=await request(cell.base,'/api/v1/chat',{model:cell.control.targetModel(cell.base,cell.alias),input:prompt('decode',-1),reasoning:'off',max_output_tokens:256,temperature:0,store:false,stream:false});results.push({nativeReasoningOff:r});console.log('Native reasoning-off returned '+JSON.stringify(r.stats));}catch(e){results.push({nativeReasoningOffError:e.message});}
 }finally{await stop();save(path.join(ROOT,'lmstudio-reasoning-probe.json'),results);}
}
const LONG_CODE=Array.from({length:24},(_,i)=>'def validate_field_'+i+'(value):\n    if value is None:\n        return False\n    return isinstance(value, str) and len(value.strip()) > 0\n').join('\n');
function longConversation(workload,count){
 const lines=Array.from({length:count},(_,i)=>'Reference '+i+': '+hash('long-spec-'+i).slice(0,20)+'; archived item; status reviewed.');
 const third=Math.floor(count/3),sections=[lines.slice(0,third).join('\n'),lines.slice(third,2*third).join('\n'),lines.slice(2*third).join('\n')];
 return [{role:'user',content:'Retain this reference for our work.\n'+sections[0]},{role:'assistant',content:workload==='copy-code'?LONG_CODE:'A hash table places keys into buckets. Chaining and open addressing resolve collisions.'},{role:'user',content:'Here is more reference material.\n'+sections[1]},{role:'assistant',content:workload==='copy-code'?LONG_CODE:'Capacity, load factor and the distribution of hash values determine how often collisions occur.'},{role:'user',content:'Additional reference material.\n'+sections[2]+'\n'+(workload==='copy-code'?'Repeat exactly the Python validation functions you provided earlier. Start with def validate_field_0(value): and continue. No introduction or Markdown fences.':'Explain how a hash table resolves collisions, with worked examples and implementation tradeoffs. Write at least 600 words. Answer directly.')}];
}
async function longSpeculation(warm=false){
 const outputName=warm?'long-speculation-warm':'long-speculation';
 const {nativeRequest}=require('../src/optimization/baseline.cjs'),model=MODELS[0],report={schema:'inferint.long-speculation/1',model:model.id,server:'llama.cpp',generationTokens:256,cachePolicy:warm?'cache_prompt=true; prime each workload, require >=90% verified cached input on measured repetitions':'native cache_prompt=false; exact input tokenizer counts; n-gram prompt reuse is a separate arm',qualification:false,cells:[]};
 const file=path.join(ROOT,outputName+'.json'),datasets=new Map();
 for(const context of (warm?[65536]:[8192,32768,65536])){
  const phases=[['control-before',null],['mtp','draft-mtp'],['control-after',null],['ngram','ngram-simple']];
  for(const [phase,spec]of phases){
   const config={name:outputName+'-'+context+'-'+phase,context,kv:'f16',batch:512,ubatch:256,gpuLayers:model.gpuLayers,...(spec?{spec}:{}),...(spec==='draft-mtp'?{draft:path.join(ROOT,'models/qwen35-08b-mtp.gguf')}:{} )},dir=path.join(ROOT,outputName,String(context),phase);fs.mkdirSync(dir,{recursive:true});
   const entry={context,phase,config,state:'running',started:Date.now(),samples:[]};report.cells.push(entry);save(file,report);
   try{
    const cell=await start('llama.cpp',model,config,dir);
    for(const workload of ['novel-prose','copy-code']){
     const key=context+':'+workload;
     if(!datasets.has(key)){
      let count=Math.floor(context/40),encoded,messages,template;
      for(let i=0;i<6;i++){messages=longConversation(workload,count);template=await nativeRequest(cell,'/apply-template',{messages,add_generation_prompt:true},AbortSignal.timeout(10000));encoded=await nativeRequest(cell,'/tokenize',{content:template.prompt,add_special:false,parse_special:true},AbortSignal.timeout(10000));if(!Array.isArray(encoded.tokens))throw Error('Long-context tokenizer unavailable');const target=Math.floor(context*.80);if(encoded.tokens.length>=target*.95&&encoded.tokens.length<=target)break;count=Math.max(12,Math.floor(count*target/encoded.tokens.length)-4);}
      if(encoded.tokens.length+256>=context||encoded.tokens.length<context*.70)throw Error('Long-context input does not fit the exact token budget');
      const data={messages,tokens:encoded.tokens,promptHash:hash(template.prompt),tokenHash:hash(encoded.tokens),inputTokens:encoded.tokens.length};datasets.set(key,data);save(path.join(ROOT,outputName,String(context),workload+'-input.json'),data);
     }
    }
    // Each arm receives precisely the same input token IDs; cached-prefix speedups cannot masquerade as MTP gains.
    const trials=warm?['novel-prose','copy-code'].flatMap(workload=>[-1,0,1,2].map(repetition=>({workload,repetition}))):[-1,0,1,2].flatMap(repetition=>['novel-prose','copy-code'].map(workload=>({workload,repetition})));
    for(const {workload,repetition}of trials){
     await check('before-long-speculation');const data=datasets.get(context+':'+workload),log=path.join(dir,'server.log'),offset=fs.statSync(log).size;
     const result=await nativeRequest(cell,'/completion',{prompt:data.tokens,n_predict:256,temperature:0,seed:42,cache_prompt:warm,stream:true},AbortSignal.timeout(300000));
     await wait(30);const length=Math.min(65536,Math.max(0,fs.statSync(log).size-offset)),tail=Buffer.alloc(length),fd=fs.openSync(log,'r');try{fs.readSync(fd,tail,0,length,fs.statSync(log).size-length);}finally{fs.closeSync(fd);}
     const match=[...tail.toString('utf8').matchAll(/draft acceptance = ([\d.]+)\s*\(\s*(\d+) accepted\s*\/\s*(\d+) generated\), mean len\s*=\s*([\d.]+)/g)].at(-1),stats=match?{acceptance:Number(match[1]),accepted:Number(match[2]),proposed:Number(match[3]),meanLength:Number(match[4])}:null;
     const inputConfirmed=warm?(result.timings?.cache_n+result.timings?.prompt_n===data.inputTokens):result.tokens_evaluated===data.inputTokens;
     const cacheConfirmed=warm?(repetition<0||result.timings?.cache_n>=data.inputTokens*.90):result.timings?.cache_n===0;
     const valid=result.truncated!==true&&inputConfirmed&&cacheConfirmed&&result.tokens_predicted>=32&&Number.isFinite(result.timings?.predicted_per_second)&&Number.isFinite(result.timings?.prompt_per_second)&&result.text.trim().length>=80;
     const resource=await check('after-long-speculation'),sample={at:Date.now(),...runIdentity,context,phase,workload,repetition,warmup:repetition<0,inputTokens:data.inputTokens,tokenHash:data.tokenHash,outputTokens:result.tokens_predicted,decodeTps:result.timings?.predicted_per_second,prefillTps:result.timings?.prompt_per_second,ttftMs:result.ttftMs,wallMs:result.wallMs,stats,copyIsExactSubstring:workload==='copy-code'?LONG_CODE.includes(result.text.trim()):null,responseHash:hash(result.text),gpuFreeBytes:resource.gpuFreeBytes,ramFreeBytes:resource.ramFreeBytes,valid};
     sample.cachedInputTokens=result.timings?.cache_n;sample.processedInputTokens=result.timings?.prompt_n;sample.cacheMode=warm?'warm':'cold';entry.samples.push(sample);append(outputName+'-samples.jsonl',sample);save(file,report);console.log(JSON.stringify({event:outputName,context,phase,workload,repetition,inputTokens:data.inputTokens,cached:sample.cachedInputTokens,decode:sample.decodeTps,ttft:sample.ttftMs,acceptance:stats?.acceptance,valid}));if(!valid)throw Error('Long-context sample failed exact input/cache/answer checks');
    }
    entry.state='completed';
   }catch(e){entry.state='failed';entry.error=e.message;console.log(JSON.stringify({event:'long-speculation-failed',context,phase,error:e.message}));}
   finally{await stop();entry.finished=Date.now();save(file,report);}
   if(monitorError||interrupted)return;
  }
  const cells=report.cells.filter(c=>c.context===context),before=cells.find(c=>c.phase==='control-before'),candidate=cells.find(c=>c.phase==='mtp'),after=cells.find(c=>c.phase==='control-after');
  if([before,candidate,after].every(c=>c?.state==='completed')){
   report.comparisons??=[];for(const workload of ['novel-prose','copy-code']){const select=c=>c.samples.filter(s=>s.workload===workload&&!s.warmup);report.comparisons.push({context,workload,screeningOnly:true,...compare(select(before),select(candidate),select(after),{minimum:3})});}save(file,report);
  }
 }
}
async function stagingSmoke(){
 const {NativeSettingsStaging}=require('../src/runner-settings-staging.cjs'),model=MODELS[1],results=[];
 for(const kind of ['llama.cpp','ollama','lmstudio']){
  const config={name:'staging-smoke',context:4096,kv:'f16',batch:256,ubatch:128,gpuLayers:model.gpuLayers},dir=path.join(ROOT,'staging-smoke',kind.replaceAll('.','-'));fs.mkdirSync(dir,{recursive:true});const result={server:kind,model:model.id,state:'running'};results.push(result);
  try{
   const cell=await start(kind,model,config,dir),native=kind==='llama.cpp'?{startup:{'--ctx-size':8192,'--gpu-layers':33,'--batch-size':512,'--ubatch-size':256,'--cache-type-k':'q8_0','--cache-type-v':'q8_0'}}:kind==='ollama'?{environment:{OLLAMA_KV_CACHE_TYPE:'q8_0'},model:{num_ctx:8192,num_gpu:33,num_batch:512}}:{model:{context_length:8192,eval_batch_size:512,flash_attention:true,offload_kv_cache_to_gpu:true}};
   const stagingModel=cell.control.targetModel(cell.base,cell.alias),connected=await core.inspect(cell.base);Object.assign(cell.store.state.connections[0],connected);cell.store.save();
   const service=new NativeSettingsStaging({store:cell.store,inspect:b=>core.inspect(b)}),before=(await cell.control.sync(cell.control.binding(cell.base,cell.alias))).fingerprint;
   const evaluated=await service.evaluate({base:cell.base,model:stagingModel,native}),draft=await service.stage({base:cell.base,model:stagingModel,native,expectedSnapshotId:evaluated.snapshotId});
   const reopened=new NativeSettingsStaging({store:new core.Store(cell.store.root),inspect:b=>core.inspect(b)}).status(cell.base,stagingModel),after=(await cell.control.sync(cell.control.binding(cell.base,cell.alias))).fingerprint;
   if(draft.applyAvailable!==false||JSON.stringify(reopened.native)!==JSON.stringify(native)||before!==after)throw Error('Staging persistence or no-mutation verification failed');
   Object.assign(result,{state:'passed',draftId:draft.id,applyAvailable:draft.applyAvailable,preservedNative:native,runnerUnchanged:true,reopenedNeedsReevaluation:reopened.needsReevaluation});
  }catch(e){result.state='failed';result.error=e.message;}
  finally{await stop();save(path.join(ROOT,'staging-smoke.json'),results);}
  if(monitorError||interrupted)return;
 }
}
async function main(){
 fs.mkdirSync(ROOT,{recursive:true});const lock=path.join(ROOT,'active.lock');let fd;try{fd=fs.openSync(lock,'wx');}catch{throw Error('Lab lock exists; review prior process and restoration before another run');}fs.writeFileSync(fd,String(process.pid));fs.closeSync(fd);
 for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{interrupted=true;});
 try{
  await prepare();
  monitor=setInterval(async()=>{if(monitorBusy)return;monitorBusy=true;try{await check('live-monitor');}catch(e){monitorError=e;console.error('RESOURCE STOP '+e.message);if(active)await stop().catch(e=>console.error(e.message));}finally{monitorBusy=false;}},1500);monitor.unref();
  const mode=process.argv[2]||'prepare';if(mode==='prepare-ollama')await prepareOllama();else if(mode==='probe-reasoning')await probeReasoning();else if(mode==='long-speculation')await longSpeculation();else if(mode==='long-speculation-warm')await longSpeculation(true);else if(mode==='staging-smoke')await stagingSmoke();else if(mode==='supplemental')await supplemental();else if(mode==='capacity')await contextCapacity();else if(mode==='run'){const servers=(process.argv[3]||'llama.cpp,ollama').split(','),models=(process.argv[4]||'').split(',').filter(Boolean);if(servers.some(s=>!['llama.cpp','ollama','lmstudio'].includes(s)))throw Error('Unsupported lab server');await runMatrix(servers,models);}
 }finally{clearInterval(monitor);await stop();fs.unlinkSync(lock);}
}
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1;});
module.exports={allocation,prompt};
