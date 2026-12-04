'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawn}=require('node:child_process');
const {atomic}=require('../core.cjs');
function nativePlatform(platform=process.platform,arch=process.arch){return ['win32','linux'].includes(platform)&&arch==='x64';}
function helperPath(platform=process.platform){return path.resolve(__dirname,'../native/InferintWorker'+(platform==='win32'?'.exe':'')).replace('app.asar'+path.sep,'app.asar.unpacked'+path.sep);}
async function runNative({recipe,cwd,environment,policy,dataRoot,taskId,callId,signal,runtimeRoot=null,responseLimit=32768,onStart=()=>{}}){
 if(!Number.isSafeInteger(responseLimit)||responseLimit<1||responseLimit>1024**2)throw Error('Invalid native response limit');
 const helper=helperPath();if(!nativePlatform()||!fs.existsSync(helper))throw Error('Native worker launcher is unavailable; no execution fallback is allowed');signal?.throwIfAborted();
 if(process.platform==='linux'&&(policy.runtime.identity!=='current-user'||policy.runtime.isolation!=='none'))throw Error('Selected worker identity or isolation is unavailable on Linux; no fallback is allowed');
 if(policy.runtime.identity==='scoped-account'&&policy.runtime.isolation!=='none')throw Error('Account and AppContainer composition is unavailable; no fallback is allowed');
 const id=crypto.randomUUID(),directory=path.join(dataRoot,'task-processes',taskId);fs.mkdirSync(directory,{recursive:true});const log=path.join(directory,id+'.json'),receipt=path.join(directory,id+'.native.json');
 const child=spawn(helper,[policy.runtime.identity==='scoped-account'?'run-account':'run'],{windowsHide:true,shell:false,env:environment,stdio:['pipe','pipe','pipe']});
 let stdout='',stderr='',cancelled=false,forced=false,totalOutput=0;const {StringDecoder}=require('node:string_decoder'),outDecoder=new StringDecoder('utf8'),errDecoder=new StringDecoder('utf8');const append=(value,data,decoder)=>{totalOutput+=data.length;return (value+decoder.write(data)).slice(-(1024**2));};child.stdout.on('data',d=>stdout=append(stdout,d,outDecoder));child.stderr.on('data',d=>stderr=append(stderr,d,errDecoder));
 let finish;const completion=new Promise(resolve=>{finish=resolve;child.on('error',e=>resolve({exitCode:null,error:e.message}));child.on('close',(code,sig)=>resolve({exitCode:code,exitSignal:sig}));});
 const abort=()=>{cancelled=true;child.kill();};signal?.addEventListener('abort',abort,{once:true});
 const timeout=setTimeout(()=>{forced=true;child.kill();},recipe.timeoutMs+6000),watchdog=setTimeout(()=>{forced=true;child.unref();child.stdout.destroy();child.stderr.destroy();finish({exitCode:null,error:'Native launcher termination is unconfirmed'});},recipe.timeoutMs+12000);
 const started={schema:'harbor.process/1',id,callId,name:recipe.name,cwd,runtimeRoot,pid:child.pid,status:'starting',policyRevision:policy.revision,started:new Date().toISOString(),receipt};
 try{
  atomic(log,started);onStart(started);child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify({controllerPid:process.pid,expectedOwnerSid:policy.owner.sid,accountId:policy.runtime.accountId,executable:recipe.executable,args:recipe.args,cwd,reportPath:receipt,environment,isolation:policy.runtime.isolation,runtimeRoot,timeoutMs:recipe.timeoutMs,memoryMiB:policy.runtime.memoryMiB||1024,cpuPercent:policy.runtime.cpuPercent||80,maxProcesses:policy.runtime.maxProcesses||64}));
  const exit=await completion;stdout+=outDecoder.end();stderr+=errDecoder.end();let native=null;try{native=JSON.parse(fs.readFileSync(receipt,'utf8'));}catch{}
  if(native?.profile&&(!native.profileRemoved||native.grantsRemoved!==true)&&runtimeRoot){await new Promise(resolve=>{const cleanup=spawn(helper,['cleanup'],{windowsHide:true,shell:false,env:environment,stdio:['pipe','ignore','ignore']});const timer=setTimeout(()=>{cleanup.kill();resolve();},3000);cleanup.on('error',()=>{clearTimeout(timer);resolve();});cleanup.on('close',()=>{clearTimeout(timer);resolve();});cleanup.stdin.on('error',()=>{});cleanup.stdin.end(JSON.stringify({reportPath:receipt,cwd,runtimeRoot}));});try{native=JSON.parse(fs.readFileSync(receipt,'utf8'));}catch{}}
  const status=cancelled?'cancelled':(!native||(native.pid&&native.terminationConfirmed!==true))?'termination_unconfirmed':forced?'termination_unconfirmed':native?.status==='finished'?'finished':native?.status==='timeout'?'timeout':native?.status||'failed';
  const report={...started,...exit,status,native,stdout,stderr,ended:new Date().toISOString()};atomic(log,report);return {...report,log,stdout:stdout.slice(-responseLimit),stderr:stderr.slice(-responseLimit),truncated:totalOutput>1024**2||stdout.length>responseLimit||stderr.length>responseLimit};
 }catch(e){child.kill();throw e;}finally{clearTimeout(timeout);clearTimeout(watchdog);signal?.removeEventListener('abort',abort);}
}
module.exports={runNative,helperPath,nativePlatform};
