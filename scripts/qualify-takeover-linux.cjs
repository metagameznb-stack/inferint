'use strict';
// M6b Linux qualification: native process takeover (authorize/read/temporaryUnload)
// against a real owned llama-server, using the production PlatformAdapter /proc discovery.
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),net=require('node:net'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {PlatformAdapter}=require('../src/platform.cjs');
const {createDrivers}=require('../src/control/native-drivers.cjs');
const project=path.resolve(__dirname,'..');
const bundle=path.join(project,'.cache/qwen-memory/bundle');
const root=path.resolve(process.argv[2]||'resources/parity/linux-takeover-m6b-2026-12-16');
const freePort=()=>new Promise((resolve,reject)=>{const l=net.createServer();l.once('error',reject);l.listen(0,'127.0.0.1',()=>{const p=l.address().port;l.close(()=>resolve(p));});});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 await fsp.mkdir(root,{recursive:true});
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-takeover-'));
 const port=await freePort(),base='http://127.0.0.1:'+port;
 const exe=path.join(bundle,'cpu','llama-server'),model=path.join(bundle,'model.gguf'),alias='inferint-takeover-qualify';
 const args=['-m',model,'--host','127.0.0.1','--port',String(port),'--alias',alias,'--embedding','--pooling','last','--parallel','1','--ctx-size','512','--threads','2','--no-warmup'];
 const child=spawn(exe,args,{cwd:path.dirname(exe),stdio:'ignore'});
 try{
  let healthy=false;
  for(let i=0;i<240;i++){try{const r=await fetch(base+'/health',{signal:AbortSignal.timeout(1500)});if(r.ok&&(await r.json()).status==='ok'){healthy=true;break;}}catch{}await delay(250);}
  assert.ok(healthy,'llama-server did not become healthy');
  // Negative gate: platforms outside win32/linux stay fail-closed.
  const darwin=createDrivers({store:{root:tmp,save(){}},platform:{platform:'darwin',processAt:async()=>({})},inspect:async()=>{throw Error('unused')},request:async()=>{throw Error('unused')}});
  await assert.rejects(darwin['llama.cpp'].authorize({base}),/not qualified on platform darwin/);
  const platform=new PlatformAdapter();
  const drivers=createDrivers({store:{root:tmp,save(){}},platform,inspect:async()=>{throw Error('inspect unused in this flow')},request:async()=>{throw Error('request unused in this flow')}});
  const cpp=drivers['llama.cpp'];
  const c={base,kind:'llama.cpp'};
  const authority=await cpp.authorize(c);
  assert.equal(authority.mode,'explicit-local-process-control');
  assert.equal(authority.recipe.pid,child.pid,'takeover must identify the owned child');
  assert.equal(authority.recipe.command,await fsp.realpath(exe));
  assert.ok(authority.recipe.startedAt&&!Number.isNaN(Date.parse(authority.recipe.startedAt)),'absolute creation time required');
  assert.ok(path.isAbsolute(authority.recipe.args[authority.recipe.args.indexOf('-m')+1]));
  const props=await (await fetch(base+'/props')).json();
  assert.ok(/11960/.test(props.build_info||''),'engine build mismatch: '+props.build_info);
  const cc={...c,version:props.build_info,props,slots:[],models:[{id:alias,metadata:{}}]};
  const b={id:'takeover-linux-qualify',base,model:alias,authority};
  const startedRead=performance.now();
  const before=await cpp.read(cc,b);
  const readMs=Math.round(performance.now()-startedRead);
  assert.equal(before.values.threads,2,'launch flag --threads 2 must be observed');
  assert.equal(before.values.parallel,1);
  assert.ok(Number.isSafeInteger(before.values.context_tokens)&&before.values.context_tokens>0,'context tokens must come from the runtime report');
  assert.equal(before.compatibility.session_cache_enabled.status,'supported','b11960 session-cache mapping must be supported');
  assert.equal(before.loaded,true);
  await cpp.temporaryUnload(b);
  let alive=true;try{process.kill(child.pid,0);}catch{alive=false;}
  assert.equal(alive,false,'owned llama-server must be stopped by takeover');
  const after=await platform.processAt(port);
  assert.ok(!after.pid.value,'endpoint must be released after stop');
  const result={passed:true,platform:'linux',phase:'native process takeover qualification',engineBuild:props.build_info,ownedPid:child.pid,recipe:{command:path.basename(authority.recipe.command),startedAt:authority.recipe.startedAt,argCount:authority.recipe.args.length,modelAbsolute:true},read:{context_tokens:before.values.context_tokens,parallel:before.values.parallel,threads:before.values.threads,session_cache:before.compatibility.session_cache_enabled.status,gpuDetected:before.performance.gpuDetected,readMs},negativeGate:{darwin:'rejected as not qualified'},temporaryUnload:{ownedProcessStopped:true,endpointReleased:true},scope:'Production PlatformAdapter /proc discovery + native-drivers flows against a real owned llama-server on Linux; same engine build b11960 as Windows'};
  await fsp.writeFile(path.join(root,'result.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));
 }finally{
  try{child.kill('SIGTERM');}catch{}
  await delay(500);
  fs.rmSync(tmp,{recursive:true,force:true});
 }
})().catch(error=>{console.error(error.stack);process.exitCode=1;});