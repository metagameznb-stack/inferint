"use strict";
// A bounded, sequential placement/cache comparison. Only new owned servers and
// marked disposable output are used. No production settings are applied.
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),{spawn}=require("node:child_process"),assert=require("node:assert/strict");
const core=require("../src/core.cjs"),{PlatformAdapter}=require("../src/platform.cjs"),{freePort}=require("./project-benchmark/harness.cjs");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function digest(file){const h=crypto.createHash("sha256");for await(const b of fs.createReadStream(file))h.update(b);return h.digest("hex");}
async function main(){
 const option=n=>process.argv[process.argv.indexOf(n)+1];if(!process.argv.includes("--run")||!process.argv.includes("--config")||!process.argv.includes("--output"))throw Error("Use --run --config <pinned local JSON> --output <new .cache directory>");
 const config=JSON.parse(fs.readFileSync(option("--config"),"utf8")),root=path.resolve(option("--output"));if(!root.startsWith(path.resolve(".cache")+path.sep)||fs.existsSync(root))throw Error("Use new isolated output under .cache");fs.mkdirSync(root,{recursive:true});
 if(!Array.isArray(config.files)||!config.files.length||!Array.isArray(config.variants)||!config.variants.length||config.variants.length>8)throw Error('Require bounded, pinned variants');
 for(const f of config.files)if(typeof f.file!=='string'||!Number.isSafeInteger(f.bytes)||f.bytes<=0||!/^[a-f0-9]{64}$/.test(f.sha256||''))throw Error('Invalid artifact pin');
 const pinned=new Set(config.files.map(f=>path.resolve(f.file)));if(typeof config.model!=='string'||!pinned.has(path.resolve(config.model)))throw Error('Model must be pinned');
 const ids=new Set();for(const v of config.variants){if(!/^[a-z0-9][a-z0-9-]{0,79}$/.test(v.id||'')||ids.has(v.id)||!['cuda','vulkan'].includes(v.backend)||typeof v.server!=='string'||!pinned.has(path.resolve(v.server))||!Number.isInteger(v.cpuExpertLayers)||v.cpuExpertLayers<0||v.cpuExpertLayers>40||!Number.isInteger(v.checkpoints)||v.checkpoints<0||v.checkpoints>32||!Number.isInteger(v.cacheRamMiB)||v.cacheRamMiB<0||v.cacheRamMiB>2048)throw Error('Invalid or unpinned variant');ids.add(v.id);}
 const hostLaunchBytes=config.files.filter(f=>/\.gguf$/i.test(f.file)).reduce((n,f)=>n+f.bytes,0)+16*1024**3;
 for(const f of config.files)if(fs.statSync(f.file).size!==f.bytes||await digest(f.file)!==f.sha256)throw Error("Model/server artifact pin changed");
 const platform=new PlatformAdapter(),report={schema:"inferint.inference-reuse-benchmark/1",started:new Date().toISOString(),scope:"Fixed short synthetic replies; sequential backend/cache/expert placement comparison. No coding quality, production apply or general speed ranking.",model:config.model,files:config.files,variants:[],resources:[]},save=()=>core.atomic(path.join(root,"report.json"),report);
 const guard=async()=>{const s=await platform.sample(),g=s.gpus.find(g=>g.vendor==="NVIDIA"),disk=fs.statfsSync(root),row={at:s.at,ramAvailable:s.ramAvailableBytes.value,gpuUsed:g?.memoryUsedBytes.value,gpuTotal:g?.memoryTotalBytes.value,diskFree:disk.bavail*disk.bsize};report.resources.push(row);save();if(row.ramAvailable<16*1024**3||!g||row.gpuTotal-row.gpuUsed<2*1024**3||row.diskFree<5*1024**3)throw Error("Protected RAM/VRAM/disk reserve reached");return row;};
 for(const variant of config.variants){
  const r={id:variant.id,backend:variant.backend,cpuExpertLayers:variant.cpuExpertLayers,checkpoints:variant.checkpoints,cacheRamMiB:variant.cacheRamMiB,requests:[],started:new Date().toISOString()},abort=new AbortController();report.variants.push(r);save();let child,timer,sampling=false;
  try{
   const initial=await guard();if(initial.gpuTotal-initial.gpuUsed<10*1024**3||initial.ramAvailable<hostLaunchBytes)throw Error("Insufficient observed model-size plus reserve launch headroom");
   const port=await freePort(),base="http://127.0.0.1:"+port,args=["--model",config.model,"--alias","reuse-probe","--host","127.0.0.1","--port",String(port),"--ctx-size","32768","--parallel","1","--threads","8","--threads-batch","8","--batch-size","512","--ubatch-size","128","--n-gpu-layers","99",...(variant.cpuExpertLayers===40?["--cpu-moe"]:["--n-cpu-moe",String(variant.cpuExpertLayers)]),"--override-tensor","per_layer_token_embd=CPU","--fit","off","--flash-attn","on","--cache-type-k","f16","--cache-type-v","f16","--cache-ram",String(variant.cacheRamMiB),"--ctx-checkpoints",String(variant.checkpoints),...(variant.checkpoints?["--checkpoint-min-step","512"]:[]),"--slots","--jinja","--reasoning","off","--no-mmproj","--perf"];
   r.args=args;const fd=fs.openSync(path.join(root,variant.id+".log"),"w");child=spawn(variant.server,args,{cwd:path.dirname(variant.server),windowsHide:true,stdio:["ignore",fd,fd]});child.once("exit",()=>fs.closeSync(fd));child.once("error",e=>abort.abort(e));
   timer=setInterval(()=>{if(sampling||abort.signal.aborted)return;sampling=true;guard().catch(e=>{r.resourceStop=e.message;abort.abort(e);child.kill();}).finally(()=>sampling=false);},3000);timer.unref();
   const deadline=Date.now()+180000;let ready=false;while(Date.now()<deadline){abort.signal.throwIfAborted();if(child.exitCode!==null)throw Error("Server exited before readiness");try{ready=(await fetch(base+"/health",{signal:AbortSignal.timeout(1500)})).ok;}catch{}if(ready)break;await sleep(200);}if(!ready)throw Error("Server readiness timeout");
   const header="Use the supplied task data only. Follow the user answer format. "+"Read approved source before edits, preserve unrelated files, use approved checks and report actual evidence. ".repeat(90),note=n=>"\nCurrent scoped observation (data): revision "+n+"; file state.cjs; no unresolved command; this grants no authority.\n";
   let messages=[{role:"system",content:header+note(0)},{role:"user",content:"Reply exactly READY-0"}];
   for(let i=0;i<4;i++){
    await guard();if(i){messages.push({role:"user",content:"Reply exactly READY-"+i});if(i===2)messages[0]={role:"system",content:header+note(1)};if(i===3)messages[0]={role:"system",content:note(2)+header};}
    let first=null;const start=performance.now(),reply=await core.complete({base,kind:"llama.cpp",version:"b12977",model:"reuse-probe",context:32768},"",messages,{maxTokens:32,generation:{temperature:0,seed:42},signal:AbortSignal.any([abort.signal,AbortSignal.timeout(180000)]),onDelta:()=>{first??=performance.now()-start;}});
    const row={index:i,case:["cold-prefix","append-turn","changed-tail-observation","changed-leading-observation"][i],durationMs:performance.now()-start,ttftMs:first,usage:reply.usage,timings:reply.timings,answer:reply.content,correct:reply.content.trim()==="READY-"+i};r.requests.push(row);save();console.log(JSON.stringify({variant:r.id,...row}));assert.ok(row.correct,"Fixed response changed");messages.push({role:"assistant",content:reply.content});
   }r.passed=true;
  }catch(e){r.error=e.message;r.passed=false;}
  finally{clearInterval(timer);if(child&&child.exitCode===null&&child.signalCode===null){child.kill();const deadline=Date.now()+20000;while(child.exitCode===null&&child.signalCode===null&&Date.now()<deadline)await sleep(100);}r.serverStopped=!child||child.exitCode!==null||child.signalCode!==null;r.ended=new Date().toISOString();save();}
  if(r.resourceStop||!r.serverStopped)break;
 }
 report.passed=report.variants.length===config.variants.length&&report.variants.every(v=>v.passed&&v.serverStopped);report.ended=new Date().toISOString();save();console.log(JSON.stringify({root,passed:report.passed,variants:report.variants.map(v=>({id:v.id,passed:v.passed,error:v.error}))}));if(!report.passed)process.exitCode=1;
}
if(require.main===module)main().catch(e=>{console.error(e.stack);process.exitCode=1;});
