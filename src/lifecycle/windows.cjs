'use strict';

// Boot enrollment is a separate native operation. Windows collects the account
// password on its secure desktop; no credential crosses this Node boundary.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFile}=require('node:child_process');
const {atomic}=require('../core.cjs');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function execute(exe,args){
 // CLR startup hooks/profilers must not be inherited by the enrollment helper.
 const env=Object.fromEntries(Object.entries(process.env).filter(([name])=>!/^(?:DOTNET_|COMPLUS_|CORECLR_|COR_)/i.test(name)));
 return new Promise((resolve,reject)=>execFile(exe,args,{env,windowsHide:true,timeout:330000,maxBuffer:8192},error=>error?reject(Error(error.code===1223?'Windows startup setup was cancelled; the new policy remains disabled.':'Windows startup setup did not complete. Check account password, batch-logon permission and Task Scheduler; the new policy remains disabled.')):resolve()));
}
class WindowsStartup {
 constructor({config,supervisor,execute:run=execute,now=Date.now}={}){Object.assign(this,{config,supervisor,execute:run,now});}
 async apply(plan){
  const directory=path.dirname(this.config),id=crypto.randomUUID(),file=path.join(directory,'windows-startup-'+id+'.json');
  for(let at=directory;;at=path.dirname(at)){if(fs.lstatSync(at).isSymbolicLink())throw Error('Startup paths cannot traverse links');if(path.dirname(at)===at)break;}
  const before=fs.readFileSync(this.config),disabled={...plan,enabled:false};
  if(JSON.stringify(JSON.parse(before))!==JSON.stringify(disabled))throw Error('Startup policy changed before Windows setup');
  const request={schema:'inferint.windows-startup/1',id,expiresAt:this.now()+300000,config:this.config,configHash:digest(before),plan};
  atomic(file,request);
  try{
   await this.execute(this.supervisor,['--windows-startup',file,digest(fs.readFileSync(file))]);
   if(this.now()>request.expiresAt||digest(fs.readFileSync(this.config))!==request.configHash)throw Error('Startup settings changed or setup expired; review again');
  }finally{
   // A timed-out UAC/credential dialog may still hold its read lock. The
   // expired request cannot authorize a later registration; retain it for
   // inspection rather than replacing the actual setup error with EPERM.
   try{fs.unlinkSync(file);}catch(error){if(!['ENOENT','EPERM','EBUSY'].includes(error.code))throw error;}
  }
 }
}
module.exports={WindowsStartup};
