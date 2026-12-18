'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),net=require('node:net');
const {spawn}=require('node:child_process'),{artifact,unchanged,request}=require('./embedding-provider.cjs');
const {PlatformAdapter}=require('../platform.cjs'),DEFAULT=require('./qwen-model.json');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
class QwenServer {
 constructor({root,bundleRoot,devSettings=null,encrypt,decrypt,authorize,isBusy=()=>false,pauseBackground=async()=>{},onChange=()=>{},manifest=DEFAULT,platform=process.platform,launch=(exe,args,options)=>spawn(exe,args,options),processAt=port=>new PlatformAdapter().processAt(port),send=request}){
  Object.assign(this,{root,bundleRoot,devSettings,encrypt,decrypt,authorize,isBusy,pauseBackground,onChange,manifest,platform,launch,processAt,send});this.child=null;this.starting=null;this.epoch=0;this.busy=false;this.profileId=null;this.mode=null;this.reason=null;this.config=null;this.pins=[];
 }
 async configuration(){
  if(this.loadingConfig)return this.loadingConfig;if(this.config)return this.config;
  this.loadingConfig=this.loadConfiguration().finally(()=>{this.loadingConfig=null;});return this.loadingConfig;
 }
 async loadConfiguration(){
  let config;try{config=JSON.parse(await fs.readFile(path.join(this.root,'qwen-runtime.json'),'utf8'));}catch(error){if(error.code!=='ENOENT')throw Error('Qwen runtime settings are unreadable');config={profiles:{}};}
  if(this.devSettings&&!config.gpuExecutable)try{config.gpuExecutable=JSON.parse(await fs.readFile(this.devSettings,'utf8')).gpuExecutable;}catch{}
  if(config.port!==undefined&&(!Number.isInteger(config.port)||config.port<1024||config.port>65535))throw Error('Qwen runtime port settings are invalid');config.profiles??={};this.config=config;return config;
 }
 async save(){await fs.mkdir(this.root,{recursive:true});const target=path.join(this.root,'qwen-runtime.json'),temp=target+'.tmp';await fs.writeFile(temp,JSON.stringify(this.config),{mode:0o600});await fs.rename(temp,target);}
 async status(){const config=await this.configuration();let available=false;try{available=(await fs.stat(path.join(this.bundleRoot,this.manifest.modelFile))).size===this.manifest.modelBytes;}catch{}return {name:this.manifest.name,available,running:!!this.child,starting:!!this.starting,compute:this.mode,profileId:this.profileId,gpuConfigured:!!config.gpuExecutable,chatBusy:this.isBusy(),reason:this.reason,dimension:this.manifest.dimension,maxTokens:this.manifest.maxTokens,recipe:{alias:this.manifest.alias,pooling:this.manifest.pooling,queryPrefix:this.manifest.queryPrefix,documentPrefix:''}};}
 async verifyRuntime(executable,mode){if(!['win32','linux'].includes(this.platform))throw Error('Qwen embeddings runtime is not qualified on this platform');const win=this.platform==='win32',exe=win?'llama-server.exe':'llama-server';if(typeof executable!=='string'||!path.isAbsolute(executable)||path.basename(executable).toLowerCase()!==exe||(process.platform==='win32'&&!/^[a-z]:[\\/]/i.test(executable)))throw Error('Select the local '+exe+' from the verified runtime');const entries=mode==='gpu'?this.manifest.gpuFiles:(win?this.manifest.cpuFiles:this.manifest.linuxCpuFiles);if(!Array.isArray(entries)||!entries.length)throw Error('No verified '+mode.toUpperCase()+' runtime manifest for this platform');const pins=[];for(const name of await fs.readdir(path.dirname(executable)))if((win?/\.dll$/i:/\.so(\.\d+)*$/i).test(name)&&!entries.some(e=>e.name.toLowerCase()===name.toLowerCase()))throw Error('Runtime contains an unverified library: '+name);for(const entry of entries){const pin=await artifact(path.join(path.dirname(executable),entry.name));if(pin.sha256!==entry.sha256||pin.bytes!==entry.bytes)throw Error('Selected '+mode.toUpperCase()+' runtime differs from the verified build: '+entry.name);pins.push(pin);}return pins;}
 async setGpu(executable){if(this.child||this.starting)throw Error('Stop Qwen before changing its GPU runtime');await this.authorize();await this.verifyRuntime(executable,'gpu');const config=await this.configuration();config.gpuExecutable=executable;await this.save();return this.status();}
 async start(mode){
  const requestEpoch=this.epoch;await this.authorize();if(requestEpoch!==this.epoch)throw Error('Qwen start cancelled');
  if(!['cpu','gpu'].includes(mode))throw Error('Choose GPU or CPU explicitly');
  if(this.starting){if(this.pendingMode!==mode)throw Error('Qwen is starting in another compute mode; wait or stop it first');return this.starting;}
  if(this.child){if(this.mode!==mode)throw Error('Stop Qwen before changing compute mode');return this.result();}
  this.pendingMode=mode;this.starting=this.launchOwned(mode).finally(()=>{this.starting=null;this.pendingMode=null;this.onChange();});this.onChange();return this.starting;
 }
 async launchOwned(mode){
  const epoch=this.epoch;this.reason=null;await this.authorize();if(mode==='gpu'&&this.isBusy())throw Error('Wait for the active reply to finish before starting GPU embeddings');
  if(mode==='gpu'&&this.platform!=='win32')throw Error('GPU embeddings runtime is Windows-qualified only; select CPU on this platform');
  const config=await this.configuration(),executable=mode==='gpu'?config.gpuExecutable:path.join(this.bundleRoot,'cpu',this.platform==='win32'?'llama-server.exe':'llama-server');if(!executable)throw Error('Choose the installed verified GPU runtime first, or explicitly select CPU');
  const modelPath=path.join(this.bundleRoot,this.manifest.modelFile),model=await artifact(modelPath);if(model.sha256!==this.manifest.modelSha256||model.bytes!==this.manifest.modelBytes)throw Error('Qwen model differs from the selected pinned Q8 model');
  this.pins=await this.verifyRuntime(executable,mode);this.pins.push(model);await this.authorize();if(epoch!==this.epoch)throw Error('Qwen start cancelled');
  if(!config.port){const listener=net.createServer();await new Promise((resolve,reject)=>{listener.once('error',reject);listener.listen(0,'127.0.0.1',resolve);});config.port=listener.address().port;await new Promise(resolve=>listener.close(resolve));}
  if(!config.secret)config.secret=this.encrypt(crypto.randomBytes(32).toString('hex'));const key=this.decrypt(config.secret);await this.save();await this.authorize();if(epoch!==this.epoch)throw Error('Qwen start cancelled');
  const args=['-m',modelPath,'--host','127.0.0.1','--port',String(config.port),'--alias',this.manifest.alias,'--embedding','--pooling',this.manifest.pooling,'--parallel','1','--ctx-size',String(this.manifest.maxTokens),'--batch-size',String(this.manifest.maxTokens),'--ubatch-size',String(this.manifest.maxTokens),'--threads','4','--threads-batch','4','--n-gpu-layers',mode==='gpu'?'99':'0','--device',mode==='gpu'?'CUDA0':'none','--no-warmup'];
  const child=this.launch(executable,args,{cwd:path.dirname(executable),windowsHide:true,shell:false,stdio:'ignore',env:{...process.env,LLAMA_API_KEY:key}});this.child=child;this.mode=mode;let launchError;child.once('error',error=>{launchError=error;});child.once('exit',()=>{if(this.child===child){this.child=null;this.profileId=null;this.reason='Qwen stopped. Start it explicitly to use this profile again.';this.onChange();}});
  try{
   const endpoint='http://127.0.0.1:'+config.port;let ready=false;
   for(let i=0;i<240;i++){
    if(epoch!==this.epoch)throw Error('Qwen start cancelled');if(launchError||child.exitCode!==null)throw Error('The selected '+mode.toUpperCase()+' Qwen runtime could not start; no alternate mode was selected');
    const owner=await this.processAt(config.port);if(owner.pid?.value){if(owner.pid.value!==child.pid)throw Error('Qwen port is occupied by another process');try{await this.send(endpoint,'/health',null,key,AbortSignal.timeout(1500));ready=true;break;}catch{}}
    await delay(125);
   }
   if(!ready)throw Error('Qwen startup timed out');await this.authorize();if(epoch!==this.epoch)throw Error('Qwen start cancelled');
   this.input={endpoint,model:this.manifest.alias,modelPath,runtimePath:executable,pooling:this.manifest.pooling,queryPrefix:this.manifest.queryPrefix,documentPrefix:'',maxTokens:this.manifest.maxTokens,key};this.artifacts={model,runtime:this.pins.find(pin=>path.basename(pin.path).toLowerCase()===(this.platform==='win32'?'llama-server.exe':'llama-server'))};return this.result();
  }catch(error){this.reason=error.message;await this.stop(false);throw error;}
 }
 result(){return {input:this.input,artifacts:this.artifacts,compute:this.mode};}
 async registerProfile(profiles,probe){if(this.registering)return this.registering;this.registering=this.registerPinnedProfile(profiles,probe).finally(()=>{this.registering=null;});return this.registering;}
 async registerPinnedProfile(profiles,probe){
  const config=await this.configuration(),slot=config.profiles[this.mode],current=this.artifacts;let profile=slot&&profiles.find(p=>p.id===slot.id&&p.profileHash===slot.profileHash);
  if(!profile||slot.modelStamp!==current.model.stamp||slot.runtimeStamp!==current.runtime.stamp||slot.runtimePath!==current.runtime.path||slot.modelPath!==current.model.path){profile=await probe(this.input);if(profile.dimension!==this.manifest.dimension||profile.modelSha256!==this.manifest.modelSha256)throw Error('Qwen profile output differs from the selected model');config.profiles[this.mode]={id:profile.id,profileHash:profile.profileHash,modelStamp:current.model.stamp,runtimeStamp:current.runtime.stamp,runtimePath:current.runtime.path,modelPath:current.model.path};await this.save();}
  this.profileId=profile.id;return profile;
 }
 async assertBuildAllowed(profileId){if(this.child&&profileId===this.profileId){if(this.mode==='gpu'&&this.isBusy())throw Error('GPU indexing is paused while chat is active; resume after the reply');for(const pin of this.pins)await unchanged(pin);}}
 chatActivity(busy){const becameBusy=busy&&!this.busy;this.busy=busy;if(becameBusy&&this.child&&this.mode==='gpu'&&this.profileId)return this.pauseBackground(this.profileId);return Promise.resolve();}
 async stop(invalidate=true){if(invalidate)this.epoch++;const child=this.child;this.child=null;this.profileId=null;this.input=null;if(child&&child.exitCode===null){const exited=new Promise(resolve=>child.once('exit',resolve));let timer;child.kill();await Promise.race([exited,new Promise(resolve=>{timer=setTimeout(resolve,4000);})]);clearTimeout(timer);if(child.exitCode===null){child.kill('SIGKILL');await Promise.race([exited,new Promise(resolve=>{timer=setTimeout(resolve,1000);})]);clearTimeout(timer);}}this.onChange();return {stopped:true};}
 async close(){await this.stop();await this.starting?.catch(()=>{});}
}
module.exports={QwenServer};
