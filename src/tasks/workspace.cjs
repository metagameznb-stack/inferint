'use strict';
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {spawn,execFile}=require('node:child_process');
const core=require('../core.cjs');
const {hash}=require('./service.cjs');
const {executionPolicy,environmentFor}=require('../execution/policy.cjs');
const {runNative,helperPath}=require('../execution/native-runner.cjs');
const {projectOperation}=require('../execution/native-files.cjs');
const {assertVerification}=require('../execution/verification-integrity.cjs');
const {IsolatedProject}=require('../execution/isolated-project.cjs');
const ignored=new Set(['.git','.codex','.agents','.aws','node_modules','.venv','dist','build','coverage','.cache']);
const sha=data=>crypto.createHash('sha256').update(data).digest('hex');
function noLinks(file){for(let at=path.resolve(file);;at=path.dirname(at)){try{if(fs.lstatSync(at).isSymbolicLink())throw Error('Workspace paths cannot traverse links');}catch(error){if(!['ENOENT','ENOTDIR'].includes(error.code))throw error;}if(at===path.dirname(at))break;}}
function validateConfig(config,{dataRoot=null}={}){
 if(!config||typeof config.root!=='string'||!path.isAbsolute(config.root))throw Error('Select an absolute workspace folder');
 if(dataRoot){const relative=path.relative(path.resolve(dataRoot),path.resolve(config.root));if(relative===''||(!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep)))throw Error('Choose a project outside Inferint application data');}
 noLinks(config.root);if(!fs.statSync(config.root).isDirectory()||path.parse(config.root).root===path.resolve(config.root))throw Error('Choose a project folder, not a drive root');
 if(!Array.isArray(config.commands)||config.commands.length>20)throw Error('Invalid command recipes');
 const names=new Set();for(const c of config.commands){
  if(!/^[a-zA-Z0-9_-]{1,64}$/.test(c.name)||names.has(c.name)||typeof c.executable!=='string'||!path.isAbsolute(c.executable)||!fs.statSync(c.executable).isFile())throw Error('Commands need unique names and existing absolute executable paths');
  if(process.platform==='win32'&&path.extname(c.executable).toLowerCase()!=='.exe')throw Error('Use an executable directly, for example node.exe with the npm CLI script in its argument array');
  if(!Array.isArray(c.args)||c.args.length>100||c.args.some(a=>typeof a!=='string'||a.length>10000))throw Error('Command arguments must be a bounded JSON string array');
  if(!Number.isSafeInteger(c.timeoutMs)||c.timeoutMs<100||c.timeoutMs>1800000)throw Error('Command timeout must be 100-1800000 milliseconds (up to 30 minutes)');names.add(c.name);
 }
 if(!Array.isArray(config.verifications)||config.verifications.length>50||config.verifications.some(v=>typeof v.criterionId!=='string'||!names.has(v.command)))throw Error('Verification bindings must name an approved command and acceptance criterion');
 return config;
}

class CodingWorkspace {
 constructor({config,taskId,dataRoot,onProcess=()=>{},signal=null}){validateConfig(config);this.config=JSON.parse(JSON.stringify(config));this.root=path.resolve(config.root);this.readVersions=new Map();this.taskId=taskId;this.dataRoot=dataRoot;const relative=path.relative(path.resolve(dataRoot),this.root);if(relative===''||(!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep)))throw Error('Choose a project outside Inferint application data');this.onProcess=onProcess;this.signal=signal;this.nativeFiles=process.platform==='win32';this.policy=executionPolicy(this.config);if(!['none','appcontainer'].includes(this.policy.runtime.isolation)||(this.policy.runtime.identity==='scoped-account'&&(this.policy.runtime.isolation!=='none'||process.platform!=='win32'||!fs.existsSync(helperPath()))))throw Error('Selected worker provider is not available; host fallback is forbidden');if(this.policy.runtime.isolation==='appcontainer'){if(process.platform!=='win32'||!fs.existsSync(helperPath()))throw Error('AppContainer launcher is unavailable; host fallback is forbidden');this.isolated=new IsolatedProject(this);}}
 file(relative){const target=core.outputPath(this.root,relative);if(this.dataRoot&&(target===path.resolve(this.dataRoot)||target.startsWith(path.resolve(this.dataRoot)+path.sep)))throw Error('Inferint application data is excluded from coding file tools');const parts=relative.split(/[\\/]/);if(parts.some(p=>ignored.has(p.toLowerCase())||/^\.env(?:\.|$)/i.test(p)))throw Error('Path is excluded from coding tools');noLinks(target);try{const stat=fs.statSync(target);if(stat.isFile()&&stat.nlink>1)throw Error('Workspace files cannot use shared hard links');}catch(error){if(!['ENOENT','ENOTDIR'].includes(error.code))throw error;}return target;}
 async files(){
  if(this.nativeFiles)return (await projectOperation(this,'files')).files;
  const out=[];let visited=0;const walk=async(dir,prefix='',depth=0)=>{
   if(depth>20)throw Error('Workspace scan exceeds depth limit');
   noLinks(dir);for(const entry of await fsp.readdir(dir,{withFileTypes:true})){
    if(++visited>10000)throw Error('Workspace scan exceeds 10000 entries; choose a smaller project');
    if(ignored.has(entry.name.toLowerCase())||/^\.env(?:\.|$)/i.test(entry.name)||entry.isSymbolicLink())continue;
    const absolute=path.join(dir,entry.name);if(this.dataRoot&&path.resolve(absolute)===path.resolve(this.dataRoot))continue;
    const relative=prefix+entry.name;
    if(entry.isDirectory())await walk(path.join(dir,entry.name),relative+'/',depth+1);else if(entry.isFile())out.push(relative);
   }
  };await walk(this.root);return out.sort();
 }
 async list(){const files=await this.files();return {files:files.slice(0,1000),truncated:files.length>1000};}
 async read(relative){if(this.nativeFiles){this.file(relative);const result=await projectOperation(this,'read',{relative});this.readVersions.set(relative,result.sha256);return {path:relative,sha256:result.sha256,content:result.content};}const file=this.file(relative),stat=await fsp.stat(file);if(!stat.isFile()||stat.size>2*1024**2)throw Error('Read accepts regular files up to 2 MiB');const data=await fsp.readFile(file);if(data.includes(0))throw Error('Binary file is not supported');const digest=sha(data);this.readVersions.set(relative,digest);return {path:relative,sha256:digest,content:data.toString('utf8')};}
 async edit({path:relative,oldText,newText}){
  if(typeof oldText!=='string'||!oldText||typeof newText!=='string'||Buffer.byteLength(oldText)+Buffer.byteLength(newText)>2*1024**2)throw Error('Provide bounded literal oldText and newText');
  const expected=this.readVersions.get(relative);if(!expected)throw Error('Read this file in this run before editing');const file=this.file(relative),bytes=this.nativeFiles?Buffer.from((await projectOperation(this,'read',{relative})).content,'utf8'):await fsp.readFile(file);if(sha(bytes)!==expected)throw Error('File changed since the read; reread before editing');const content=bytes.toString('utf8'),at=content.indexOf(oldText);if(at<0||content.indexOf(oldText,at+1)!==-1)throw Error('oldText must match exactly once');return this.write({path:relative,content:content.slice(0,at)+newText+content.slice(at+oldText.length),expectedSha256:expected});
 }
 async search(query){if(typeof query!=='string'||!query||query.length>500)throw Error('Search requires literal text up to 500 characters');if(this.nativeFiles)return projectOperation(this,'search',{query});const matches=[];let scanned=0;for(const file of await this.files()){
   const size=(await fsp.stat(this.file(file))).size;if(size>2*1024**2)continue;scanned+=size;if(scanned>32*1024**2)throw Error('Search exceeds 32 MiB; choose a smaller project');
   const data=await fsp.readFile(this.file(file));if(data.includes(0))continue;
   const lines=data.toString('utf8').split('\n');for(let i=0;i<lines.length;i++)if(lines[i].includes(query)){matches.push({path:file,line:i+1,text:lines[i].slice(0,1000)});if(matches.length>=100)return {matches,truncated:true};}
  }return {matches,truncated:false};
 }
 async write({path:relative,content,expectedSha256=null}){
  if(typeof content!=='string'||Buffer.byteLength(content)>2*1024**2||!(expectedSha256===null||/^[a-f0-9]{64}$/.test(expectedSha256)))throw Error('Invalid write payload');
  if(this.config.verificationPins?.files.some(p=>path.resolve(this.root,p.relative)===path.resolve(this.root,relative)))throw Error('Approved verifier is protected; ask the user to reapprove changed checks');
  let file=this.file(relative),before=null;
  if(this.nativeFiles){const current=await projectOperation(this,'read',{relative,missingOk:true});before=current.exists?Buffer.from(current.content,'utf8'):null;}else try{const st=await fsp.stat(file);if(!st.isFile()||st.size>2*1024**2)throw Error('Existing file cannot be edited by this tool');before=await fsp.readFile(file);}catch(e){if(e.code!=='ENOENT')throw e;}
  if(before===null?expectedSha256!==null:sha(before)!==expectedSha256)throw Error('File changed or was not read first; reread it before writing');
  require('../execution/checkpoint-service.cjs').assertQuota(this.dataRoot,(before?.length||0)+4096);
  const snapshot=path.join(this.dataRoot,'task-checkpoints',this.taskId,crypto.randomUUID());await fsp.mkdir(snapshot,{recursive:true});
  core.atomic(path.join(snapshot,'checkpoint.json'),{schema:'harbor.checkpoint/1',root:this.root,taskId:this.taskId,policyRevision:this.policy.revision,relative,beforeSha256:before===null?null:sha(before),afterSha256:sha(Buffer.from(content)),created:new Date().toISOString()});
  if(before!==null){const backup=await fsp.open(path.join(snapshot,'before.bin'),'wx',0o600);try{await backup.writeFile(before);await backup.sync();}finally{await backup.close();}}
  if(this.nativeFiles){const result=await projectOperation(this,'write',{relative,content,expectedSha256});return {...result,beforeSha256:before===null?null:sha(before),checkpoint:snapshot};}
  await fsp.mkdir(path.dirname(file),{recursive:true});file=this.file(relative);
  const current=fs.existsSync(file)?await fsp.readFile(file):null;
  if(current===null?before!==null:before===null||sha(current)!==sha(before))throw Error('File changed during checkpointing; reread before writing');
  // Existing files are edited through a verified open descriptor. New files are exclusive.
  const fd=await fsp.open(file,before===null?'wx':'r+');
  try{if((await fd.stat()).nlink>1)throw Error('Workspace files cannot use shared hard links');if(before!==null){const latest=await fd.readFile();if(sha(latest)!==sha(before))throw Error('File changed before write');}const data=Buffer.from(content);let written=0;while(written<data.length){const result=await fd.write(data,written,data.length-written,written);if(!result.bytesWritten)throw Error('File write made no progress');written+=result.bytesWritten;}await fd.truncate(Buffer.byteLength(content));await fd.sync();}finally{await fd.close();}
  return {path:relative,beforeSha256:before===null?null:sha(before),sha256:sha(Buffer.from(content)),checkpoint:snapshot,bytes:Buffer.byteLength(content)};
 }
 async fingerprint(){if(this.nativeFiles)return hash((await projectOperation(this,'fingerprint')).entries);const entries=[];let total=0;for(const name of await this.files()){
   const file=this.file(name),st=await fsp.stat(file);total+=st.size;if(total>128*1024**2)throw Error('Verification scan exceeds 128 MiB; choose a smaller project');
   const digest=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))digest.update(chunk);entries.push([name,digest.digest('hex')]);
  }return hash(entries);
 }
 async command(name,{signal,callId=null}={}){
  const recipe=this.config.commands.find(c=>c.name===name);if(!recipe)throw Error('Command recipe was not approved');signal?.throwIfAborted();noLinks(this.root);
  if(this.isolated)return this.isolated.command(recipe,{signal,callId});
  if(process.platform==='win32'&&fs.existsSync(helperPath())){const report=await runNative({recipe,cwd:this.root,environment:environmentFor(this.policy),policy:this.policy,dataRoot:this.dataRoot,taskId:this.taskId,callId,signal,onStart:this.onProcess});this.onProcess(report);return report;}
  const id=crypto.randomUUID(),log=path.join(this.dataRoot,'task-processes',this.taskId,id+'.json');
  const child=spawn(recipe.executable,recipe.args,{cwd:this.root,env:environmentFor(this.policy),windowsHide:true,shell:false,detached:process.platform!=='win32',stdio:['ignore','pipe','pipe']});
  const completion=new Promise(resolve=>{child.once('error',error=>resolve({exitCode:null,error:error.message}));child.once('close',(exitCode,exitSignal)=>resolve({exitCode,exitSignal}));});
  const started={id,name,callId,policyRevision:this.policy.revision,pid:child.pid??null,status:'running',started:new Date().toISOString(),executable:recipe.executable,args:recipe.args};
  let stdout='',stderr='',truncated=false,killed=null,killWatch=null,resolveKillWatch;const uncertain=new Promise(resolve=>{resolveKillWatch=resolve;});
  const append=(target,data)=>{const value=target+data.toString('utf8');if(value.length>1024**2)truncated=true;return value.slice(-(1024**2));};
  child.stdout.on('data',d=>{stdout=append(stdout,d);});child.stderr.on('data',d=>{stderr=append(stderr,d);});
  const stop=reason=>{if(killed)return;killed=reason;killWatch=setTimeout(()=>{killed='termination_unconfirmed';child.unref();child.stdout.destroy();child.stderr.destroy();resolveKillWatch({exitCode:null,error:'Process termination could not be confirmed; inspect PID '+child.pid});},5000);if(!child.pid)return;
   if(process.platform==='win32')execFile(path.join(process.env.SystemRoot||'C:\\Windows','System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{windowsHide:true},()=>{});
   else try{process.kill(-child.pid,'SIGKILL');}catch{child.kill('SIGKILL');}
  };
  const abort=()=>stop('cancelled');signal?.addEventListener('abort',abort,{once:true});
  const timer=setTimeout(()=>stop('timeout'),recipe.timeoutMs);
  try{
   core.atomic(log,started);this.onProcess(started);
   const result=await Promise.race([completion,uncertain]);
   const report={...started,...result,status:killed||'finished',stdout,stderr,truncated,ended:new Date().toISOString()};core.atomic(log,report);this.onProcess(report);return {...report,log,stdout:stdout.slice(-32768),stderr:stderr.slice(-32768),truncated:truncated||stdout.length>32768||stderr.length>32768};
  }catch(e){stop('checkpoint_failed');throw e;}finally{clearTimeout(timer);clearTimeout(killWatch);signal?.removeEventListener('abort',abort);}
 }
 async close(options){if(this.isolated)await this.isolated.close(options);}
}
module.exports={CodingWorkspace,validateConfig};
