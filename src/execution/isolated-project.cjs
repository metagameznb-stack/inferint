'use strict';
const {projectOperation}=require('./native-files.cjs');
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {runNative}=require('./native-runner.cjs');
const {atomic}=require('../core.cjs');
const {environmentFor}=require('./policy.cjs');
const sha=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
async function copyTree(source,target,{maxBytes=512*1024**2,maxFiles=50000,secure=null}={}){
 if(secure&&process.platform==='win32'){const reader={...secure,root:source,config:{verificationPins:{files:[]}}},listing=await projectOperation(reader,'files',{includeInternalFiles:true,strictLinks:true});if(listing.files.length>maxFiles)throw Error('Dependency snapshot exceeds file limit');for(const relative of listing.directories||[])await fsp.mkdir(path.join(target,relative),{recursive:true});let bytes=0;for(const relative of listing.files){const destination=path.join(target,relative);await fsp.mkdir(path.dirname(destination),{recursive:true});bytes+=(await projectOperation(reader,'copy',{relative,target:destination,includeInternalFiles:true})).bytes;if(bytes>maxBytes)throw Error('Dependency snapshot exceeds byte limit');}return {bytes,files:listing.files.length};}let bytes=0,files=0;async function copy(from,to){const stat=await fsp.lstat(from);if(stat.isSymbolicLink())throw Error('Dependency snapshots cannot traverse links');if(stat.isDirectory()){await fsp.mkdir(to,{recursive:true});for(const name of await fsp.readdir(from))await copy(path.join(from,name),path.join(to,name));}else if(stat.isFile()){bytes+=stat.size;files++;if(bytes>maxBytes||files>maxFiles)throw Error('Dependency snapshot exceeds its declared limits');await fsp.copyFile(from,to);}}await copy(source,target);return {bytes,files};
}
class IsolatedProject {
 constructor(workspace){this.host=workspace;this.stage=null;this.base=new Map();this.preserve=false;}
 async prepare(recipe){
  if(path.basename(recipe.executable).toLowerCase()!=='node.exe')throw Error('This experimental AppContainer provider supports staged Node executables only; select another provider or recipe');
  if(!this.stage){const root=path.join(this.host.dataRoot,'worker-staging');await fsp.mkdir(root,{recursive:true});const directory=await fsp.mkdtemp(path.join(root,'run-'));const project=path.join(directory,'project'),runtime=path.join(directory,'runtime');await fsp.mkdir(project);await fsp.mkdir(runtime);this.stage={directory,project,runtime};atomic(path.join(directory,'manifest.json'),{schema:'harbor.staging/1',taskId:this.host.taskId,policyRevision:this.host.policy.revision,started:new Date().toISOString(),status:'running'});
   if(this.host.nativeFiles){const reader={...this.host,root:path.dirname(recipe.executable),config:{verificationPins:{files:[]}}};await projectOperation(reader,'copy',{relative:path.basename(recipe.executable),target:path.join(runtime,'node.exe'),includeInternalFiles:true});}else await fsp.copyFile(recipe.executable,path.join(runtime,'node.exe'));this.exeSource=recipe.executable;
   if(this.host.policy.runtime.includeDependencies&&fs.existsSync(path.join(this.host.root,'node_modules'))){await copyTree(path.join(this.host.root,'node_modules'),path.join(runtime,'node_modules'),{secure:this.host});await fsp.symlink(path.join(runtime,'node_modules'),path.join(project,'node_modules'),'junction');}
  }
  if(recipe.executable!==this.exeSource)throw Error('Switching runtime executables inside an isolated run requires a new reviewed run');
  const current=new Map();let bytes=0;
  for(const relative of await this.host.files()){
   const source=this.host.file(relative),stat=await fsp.stat(source);bytes+=stat.size;if(bytes>128*1024**2||stat.size>32*1024**2)throw Error('Isolated source snapshot exceeds supported limits');const snapshot=this.host.nativeFiles?await projectOperation(this.host,'snapshot',{relative}):null,data=snapshot?Buffer.from(snapshot.data,'base64'):await fsp.readFile(source),digest=snapshot?.sha256||sha(data);current.set(relative,digest);
   if(this.base.get(relative)!==digest){const target=path.join(this.stage.project,relative);await fsp.mkdir(path.dirname(target),{recursive:true});await fsp.writeFile(target,data);}
  }
  for(const relative of this.base.keys())if(!current.has(relative))await fsp.rm(path.join(this.stage.project,relative),{force:true});this.base=current;
  const args=[];for(const arg of recipe.args){if(path.isAbsolute(arg)){
    const relative=path.relative(this.host.root,arg);if(relative!==''&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative)){this.host.file(relative);args.push(path.join(this.stage.project,relative));continue;}
    const npmRoot=path.join(path.dirname(recipe.executable),'node_modules','npm'),npmRelative=path.relative(npmRoot,arg);
    if(npmRelative!==''&&!npmRelative.startsWith('..'+path.sep)&&npmRelative!=='..'&&!path.isAbsolute(npmRelative)){
     if(!fs.existsSync(path.join(this.stage.runtime,'npm')))await copyTree(npmRoot,path.join(this.stage.runtime,'npm'),{secure:this.host});args.push(path.join(this.stage.runtime,'npm',npmRelative));continue;
    }
    throw Error('An approved argument references a host path outside the staged project/tool runtime');
   }args.push(arg);}
  // Node's default realpath walk queries ancestors outside the granted project.
  // Preserve staged paths so module loading stays inside the namespace we granted.
  return {...recipe,executable:path.join(this.stage.runtime,'node.exe'),args:['--preserve-symlinks','--preserve-symlinks-main',...args]};
 }
 async command(recipe,{signal,callId}){
  this.preserve=true;const stagedRecipe=await this.prepare(recipe),before=await this.host.fingerprint(),environment=environmentFor(this.host.policy);environment.TEMP=this.stage.project;environment.TMP=this.stage.project;
  const result=await runNative({recipe:stagedRecipe,cwd:this.stage.project,runtimeRoot:this.stage.runtime,environment,policy:this.host.policy,dataRoot:this.host.dataRoot,taskId:this.host.taskId,callId,signal});
  this.preserve=true;
  if(signal?.aborted||!['finished','timeout'].includes(result.status)||result.status==='timeout'){this.preserve=true;return {...result,staging:this.stage.directory};}
  try{
  if(result.native?.terminationConfirmed!==true)throw Error('Worker termination was not confirmed; no patch was applied');
  if(await this.host.fingerprint()!==before)throw Error('Host source changed while the isolated command ran; staged changes were not applied');
  const Reader=this.host.constructor,reader=new Reader({config:{...this.host.config,root:this.stage.project,execution:{identity:'current-user',isolation:'none',network:'inherit-user'}},taskId:this.host.taskId,dataRoot:path.join(this.stage.directory,'metadata')});const final=new Map(),secured=reader.nativeFiles?new Map((await projectOperation(reader,'fingerprint')).entries):null;
  for(const relative of await reader.files()){const file=reader.file(relative),stat=await fsp.stat(file);if(stat.size>128*1024**2)throw Error('Worker output exceeds patch scan limits');let data,digest;if(secured){digest=secured.get(relative);if(this.base.get(relative)===digest){final.set(relative,{data:null,sha256:digest});continue;}if(stat.size>2*1024**2)throw Error('Oversized worker output requires manual review');const value=await reader.read(relative);data=Buffer.from(value.content,'utf8');if(value.sha256!==digest)throw Error('Worker output changed during ingestion');}else{data=await fsp.readFile(file);digest=sha(data);}if(this.base.get(relative)!==digest&&(data.length>2*1024**2||data.includes(0)||!Buffer.from(data.toString('utf8')).equals(data)))throw Error('Binary or oversized worker patches require manual review');final.set(relative,{data,sha256:digest});}
  for(const relative of this.base.keys())if(!final.has(relative)){this.preserve=true;throw Error('Worker proposed source deletion; review the staged workspace before applying changes');}
  const changes=[];for(const [relative,entry]of final)if(this.base.get(relative)!==entry.sha256){this.host.file(relative);changes.push({path:relative,beforeSha256:this.base.get(relative)||null,afterSha256:entry.sha256,data:entry.data});}
  // Validate every proposed change before touching the host. Per-file hash checks are repeated by write().
  for(const change of changes){let current=null;try{current=sha(await fsp.readFile(this.host.file(change.path)));}catch(e){if(e.code!=='ENOENT')throw e;}if(current!==change.beforeSha256)throw Error('Source conflict prevents applying the worker patch');}
  for(const change of changes){await this.host.write({path:change.path,content:change.data.toString('utf8'),expectedSha256:change.beforeSha256});this.base.set(change.path,change.afterSha256);}
  this.preserve=result.native?.profileRemoved!==true||result.native?.grantsRemoved!==true;return {...result,appliedChanges:changes.map(({data,...change})=>change),staging:this.stage.directory};
  }catch(error){this.preserve=true;error.code='UNRESOLVED_TOOL';error.message+='; staged output preserved at '+this.stage.directory;throw error;}
 }
 async close({preserve=false}={}){if(this.stage&&(preserve||this.preserve)){atomic(path.join(this.stage.directory,'manifest.json'),{schema:'harbor.staging/1',taskId:this.host.taskId,policyRevision:this.host.policy.revision,status:'preserved',reason:'Review required before cleanup'});}if(this.stage&&!preserve&&!this.preserve){const target=path.resolve(this.stage.directory),root=path.resolve(this.host.dataRoot,'worker-staging');if(!target.startsWith(root+path.sep))throw Error('Invalid staging cleanup target');await fsp.rm(target,{recursive:true,force:true});}}
}
module.exports={IsolatedProject,copyTree};
