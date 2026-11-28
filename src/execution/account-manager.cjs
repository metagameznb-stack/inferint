'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const execute=promisify(execFile),{atomic}=require('../core.cjs'),{helperPath}=require('./native-runner.cjs');
const quote=value=>"'"+value.replace(/'/g,"''")+"'";
class AccountManager {
 constructor({store,busy=()=>false,invoke=execute,protectedPaths=[]}){Object.assign(this,{store,busy,invoke});this.active=false;this.protectedPaths=[store.root,helperPath(),process.execPath,...protectedPaths].map(p=>path.resolve(p));this.requests=new Map();this.root=path.join(store.root,'account-requests');fs.mkdirSync(this.root,{recursive:true});}
 async status(){
  if(process.platform!=='win32'||!fs.existsSync(helperPath()))return {supported:false,defaultIdentity:'current-user',profiles:[],reason:'Scoped Windows account management requires the native Windows helper. Current-user execution remains available.'};
  const [probe,accounts]=await Promise.all([this.invoke(helperPath(),['probe'],{windowsHide:true,timeout:5000}),this.invoke(helperPath(),['accounts'],{windowsHide:true,timeout:5000})]);return {supported:true,defaultIdentity:'current-user',probe:JSON.parse(probe.stdout),profiles:JSON.parse(accounts.stdout),selected:this.store.state.workerIdentity?.selected||null,note:'Account separation is optional. Public files and inherited permissions may remain accessible; this alone is not network isolation.'};
 }
 async prepare({operation,accountId=null,scopes=[]}){
  if(this.active||this.busy())throw Error('Stop or reconcile active runs before managing worker identities');
  if(!['create','scopes','disable','remove','rotate'].includes(operation))throw Error('Unsupported identity operation');
  const state=await this.status();if(!state.supported)throw Error(state.reason);
  if(operation==='create'||operation==='scopes'){
   if(!Array.isArray(scopes)||!scopes.length||scopes.length>20)throw Error('Select 1-20 project folders');for(const root of scopes){if(typeof root!=='string'||!path.isAbsolute(root)||path.resolve(root)===path.parse(root).root||!fs.statSync(root).isDirectory())throw Error('Choose existing project folders, not drive roots');for(let at=path.resolve(root);;at=path.dirname(at)){if(fs.lstatSync(at).isSymbolicLink())throw Error('Account grants cannot traverse links');if(path.dirname(at)===at)break;}}
  }else if(!state.profiles.some(p=>p.id===accountId&&p.status!=='deleted'))throw Error('The selected identity is not a Inferint-owned local account');
  if(operation==='scopes'&&!state.profiles.some(p=>p.id===accountId&&['active','disabled','needs_review'].includes(p.status)))throw Error('Scope changes require a Inferint-owned identity');
  const id=crypto.randomUUID(),proposedId=operation==='create'?crypto.randomUUID().replaceAll('-',''):accountId,file=path.join(this.root,id+'.json'),request={schema:'harbor.identity-request/1',operation,id:proposedId,accountName:operation==='create'?'InferintW_'+proposedId.slice(0,10):state.profiles.find(p=>p.id===accountId)?.name,scopes,protectedPaths:this.protectedPaths,ownerSid:state.probe.sid,ownerPid:process.pid,created:new Date().toISOString()};if(Buffer.byteLength(JSON.stringify(request))>65536)throw Error('Setup request exceeds 64 KiB');atomic(file,request);if(operation==='create'||operation==='scopes')await this.invoke(helperPath(),['scope-check',file],{windowsHide:true,timeout:60000,maxBuffer:65536});const sha256=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');this.requests.set(id,{file,sha256,expires:Date.now()+300000});return {requestId:id,preview:request,requiresOSApproval:true};
 }
 async apply({requestId}){
  if(this.active||this.busy())throw Error('Active runs must stop before identity changes');const item=this.requests.get(requestId);if(!item||Date.now()>item.expires)throw Error('Account setup review expired; review again');this.requests.delete(requestId);
  if(crypto.createHash('sha256').update(fs.readFileSync(item.file)).digest('hex')!==item.sha256)throw Error('The reviewed account request changed');
  this.active=true;try{
  // RunAs is invoked only by this explicit user action. No model tool exposes this method.
  const args=['provision',item.file,item.sha256].map(a=>'"'+a.replace(/"/g,'\\"')+'"').join(' ');
  const script='$p=Start-Process -FilePath '+quote(helperPath())+' -ArgumentList '+quote(args)+' -Verb RunAs -WindowStyle Hidden -Wait -PassThru;exit $p.ExitCode';
  const encoded=Buffer.from(script,'utf16le').toString('base64');
  try{await this.invoke(path.join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe'),['-NoProfile','-NonInteractive','-EncodedCommand',encoded],{windowsHide:true,timeout:300000});}catch(e){if(!fs.existsSync(item.file+'.result.json'))throw Error('OS authorization was cancelled or account setup failed. No successful setup receipt was returned.');}
  const result=JSON.parse(fs.readFileSync(item.file+'.result.json','utf8'));if(result.error)throw Error(result.error);return result;
  }finally{this.active=false;}
 }
 async select({accountId=null}){
  if(this.active||this.busy())throw Error('Stop active runs before changing the worker identity');const state=accountId?await this.status():null;if(accountId&&!state.profiles.some(p=>p.id===accountId&&p.status==='active'))throw Error('Scoped identity is not active on this host');const previous=this.store.state.workerIdentity;this.store.state.workerIdentity={selected:accountId};try{this.store.save();}catch(e){this.store.state.workerIdentity=previous;throw e;}return {selected:accountId};
 }
}
module.exports={AccountManager};
