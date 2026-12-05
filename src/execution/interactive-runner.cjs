'use strict';
// Linux streaming helper transport. Versioned separately from harbor.process/1:
// no launcher JSON, status line, or BOM is ever inserted into the helper streams.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),{spawn}=require('node:child_process');
const {helperPath}=require('./native-runner.cjs');
function startInteractive({executable,args=[],cwd,environment={},timeoutMs=60000,memoryMiB=1024,cpuPercent=80,maxProcesses=64,signal}={}){
 if(process.platform!=='linux')throw Error('The Linux interactive provider is unavailable on this platform');
 signal?.throwIfAborted();
 if(!Number.isInteger(timeoutMs)||timeoutMs<100||timeoutMs>1800000)throw Error('Choose a bounded helper lifetime of at most 30 minutes');
 const directory=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-interactive-'));fs.chmodSync(directory,0o700);
 const file=path.join(directory,'request.json'),receipt=path.join(directory,'receipt.json');
 const request={schema:'inferint.interactive-launch/1',controllerPid:process.pid,expectedOwnerSid:'uid:'+os.userInfo().uid,executable,args,cwd,reportPath:receipt,environment,isolation:'none',timeoutMs,memoryMiB,cpuPercent,maxProcesses};
 const bytes=Buffer.from(JSON.stringify(request));fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600});
 const child=spawn(helperPath(),['interactive-v1',file,crypto.createHash('sha256').update(bytes).digest('hex')],{env:environment,shell:false,stdio:['pipe','pipe','pipe']});
 let finish,settled=false,cleanupTimer;
 const abort=()=>{child.kill();if(!cleanupTimer){cleanupTimer=setTimeout(()=>{child.kill('SIGKILL');child.stdout.destroy();child.stderr.destroy();child.unref();finish(Error('Helper cleanup deadline expired; termination is unconfirmed. Inspect '+directory));},12000);cleanupTimer.unref();}};
 const timer=setTimeout(abort,timeoutMs+6000);timer.unref();
 // Keep the receipt until the caller acknowledges it. Unconfirmed termination
 // is an error, never a success inferred from an empty stdout or exit code.
 child.completion=new Promise((resolve,reject)=>{
  finish=(error,code)=>{if(settled)return;settled=true;clearTimeout(timer);clearTimeout(cleanupTimer);signal?.removeEventListener('abort',abort);let report;try{report=JSON.parse(fs.readFileSync(receipt,'utf8'));}catch{}
   if(error||report?.terminationConfirmed!==true)reject(error||Error('Helper termination is unconfirmed; inspect '+directory));else resolve({code,receipt:report});};
  child.once('error',error=>finish(error));child.once('close',code=>finish(null,code));
 });
 signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 // Callers can attach their own error UI after receiving the child.
 child.completion.catch(()=>{});child.receipt=receipt;
 child.releaseReceipt=()=>{if(child.exitCode===null&&child.signalCode===null)throw Error('Wait for helper cleanup before releasing its receipt');const target=path.resolve(directory);if(path.dirname(target)!==path.resolve(os.tmpdir())||!path.basename(target).startsWith('inferint-interactive-'))throw Error('Invalid helper cleanup path');fs.rmSync(target,{recursive:true,force:true});};
 return child;
}
module.exports={startInteractive};
