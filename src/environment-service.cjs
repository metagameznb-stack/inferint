'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');const core=require('./core.cjs');const {PlatformAdapter,evidence,redactArgs}=require('./platform.cjs');
const {runnerDashboard}=require('./runner-dashboard.cjs');
const {BackendInspector,assess}=require('./backend-compatibility.cjs');
const CONTRACT='harbor.environment/1';const PORTS=require('./runner-adapters.cjs').ports();
function sanitize(value,key='',depth=0){if(depth>12)return '[depth limit]';if(/api[_-]?key|password|secret|authorization|access[_-]?token|auth[_-]?token|_token$/i.test(key))return '[REDACTED]';if(Array.isArray(value))return key==='args'||key==='arguments'?redactArgs(value.map(String)):value.slice(0,300).map(x=>sanitize(x,'',depth+1));if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).slice(0,300).map(([k,v])=>[k,sanitize(v,k,depth+1)]));if(typeof value==='string')return value.replace(/Bearer\s+\S+/gi,'Bearer [REDACTED]').replace(/(https?:\/\/)[^/@\s]+:[^/@\s]+@/gi,'$1[REDACTED]@').slice(0,16000);return value;}
function flag(args,names){let found=null;for(let i=0;i<args.length;i++)for(const name of names)if(args[i]===name)found=args[i+1]??null;else if(args[i].startsWith(name+'='))found=args[i].slice(name.length+1);return found;}
function localBase(port){if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Enter a port number from 1 to 65535.');return 'http://127.0.0.1:'+port;}
async function discoveryTargets(store,adapter,port){
 if(port!==undefined)return {bases:[core.normalizeBase(localBase(port))],limited:false};
 const bases=new Set(),add=base=>bases.add(core.normalizeBase(base));
 // Remember custom local endpoints, including stopped managed profiles.
 for(const row of [...store.state.connections,...store.state.profiles])try{const u=new URL(core.normalizeBase(row.base));if(u.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(u.hostname))add(u.origin);}catch{}
 for(const p of PORTS)add(localBase(p));
 let listeners=[];try{listeners=await adapter.listeningEndpoints?.()||[];}catch{}
 for(const entry of listeners)if(['127.0.0.1','::1'].includes(entry.host)&&Number.isInteger(entry.port)&&entry.port>0&&entry.port<65536)add('http://'+(entry.host==='::1'?'[::1]':entry.host)+':'+entry.port);
 return {bases:[...bases].slice(0,128),limited:bases.size>128};
}
function identity(capture){return JSON.stringify({base:capture.endpoint.base,pid:capture.process.pid.value,executable:capture.process.executable.value,models:capture.runner.models.map(x=>x.id),args:capture.process.arguments.value});}
async function configuration(process,kind,files=fs){const args=process.arguments.value||[];const requested=flag(args,['--config']);let declarations=null,reason=null;const model=flag(args,['--model','-m','--native']);if(requested&&path.isAbsolute(requested)){try{const stat=await files.stat(requested);if(!stat.isFile()||stat.size>2*1024**2)throw new Error('Configuration file is not a JSON file under 2 MiB');const raw=JSON.parse((await files.readFile(requested,'utf8')).replace(/^\uFEFF/,''));declarations=sanitize(raw);}catch(e){reason=e.message.slice(0,200);}}else if(requested)reason='Relative configuration path cannot be resolved without a verified process working directory';else reason='No configuration-file argument was observed';const modelValue=model||(require('./runner-adapters.cjs').profile(kind)?.modelFromConfig?.(declarations)||null);return {sourcePath:evidence(requested,'observed process --config argument',reason),declarations:{value:declarations,state:declarations?'read-from-disk':'unavailable',source:requested||null,meaning:'Requested configuration on disk; not proof of active settings',reason},modelPath:evidence(modelValue,model?'observed process model argument':'configuration-file model declaration',modelValue?null:'Model file path is not exposed'),launchFlags:{value:args,state:process.arguments.state,source:'observed process command line',meaning:'No defaults or GPU allocations inferred'}};}
class EnvironmentService{
 constructor({store,adapter=new PlatformAdapter(),inspect=(base,signal)=>core.inspect(base,"",{signal}),onConnection=()=>{},onAudit=(a,d)=>store.audit(a,d),onUpdate=()=>{},files=fs}={}){this.store=store;this.adapter=adapter;this.inspect=inspect;this.onConnection=onConnection;this.audit=onAudit;this.update=onUpdate;this.files=files;this.backendInspector=new BackendInspector({adapter,files});this.pending=new Map();this.busy=false;this.sampling=false;this.dashboard={connectionState:'unapproved',telemetry:null,observation:null,error:null};this.root=path.join(store.root,'environment');if(!store.state.machineId){store.state.machineId=crypto.randomUUID();store.save();}}
 state(){return {contractVersion:CONTRACT,approved:this.store.state.environment?.approved||null,...this.dashboard,backendCompatibility:assess({hardware:(this.dashboard.observation||this.store.state.environment?.approved)?.hardware,runtime:(this.dashboard.observation||this.store.state.environment?.approved)?.backend,stale:this.dashboard.connectionState!=='connected'}),settingsDashboard:runnerDashboard(this.dashboard.observation||this.store.state.environment?.approved,{stale:this.dashboard.connectionState!=='connected'})};}
 remoteObservation(connection){
  const {base,kind,models,version,context}=connection;
  const url=new URL(base);
  if(url.protocol!=='https:'||!models.length)throw Error('Choose an HTTPS server with an available model.');
  const unknown=evidence(null,'Remote server','Local process information does not apply');
  return {contractVersion:CONTRACT,id:crypto.randomUUID(),captured:new Date().toISOString(),
   endpoint:{base,scope:'remote',port:Number(url.port||443)},
   runner:{kind,models:sanitize(models),version:evidence(version??null,'Server API'),context:evidence(context??null,'Server API')},
   process:{pid:unknown,executable:unknown,arguments:unknown},configuration:{modelPath:unknown,sourcePath:unknown,declarations:null},
   verification:{apiReachable:true,modelsListed:true},management:{owned:false,launchPermission:false,reason:'Remote API only'}};
 }
 approveRemote(connection){
  const approved={...this.remoteObservation(connection),approved:true,approvedAt:new Date().toISOString()};
  core.atomic(path.join(this.root,'approved.json'),approved);
  this.store.state.environment={approved};this.store.save();this.pending.clear();
  this.dashboard={...this.dashboard,connectionState:'connected',observation:approved,error:null};
  this.audit('environment.profile.approved',{id:approved.id,base:approved.endpoint.base,managementGranted:false});
  this.update(this.state());
 }
 async capture(base,connection){const port=Number(new URL(base).port||80),process=await this.adapter.processAt(port);const config=await configuration(process,connection.kind,this.files);const backend=await this.backendInspector.capture(connection.kind,process);return {contractVersion:CONTRACT,id:crypto.randomUUID(),captured:new Date().toISOString(),machine:{id:this.store.state.machineId,platform:processPlatform(this.adapter),arch:(await this.adapter.inventory()).arch},endpoint:{base,port,scope:'loopback'},runner:{kind:connection.kind,kindSource:'API response shape; adapter identity is derived',version:evidence(connection.version??connection.status?.engine??connection.props?.build_info??null,'runner API',connection.version||connection.status?.engine||connection.props?.build_info?null:'Runner version not reported'),models:connection.models,context:evidence(connection.context,'runner API',connection.context?null:'Context size not reported')},process,backend,configuration:config,observedRuntime:sanitize({status:connection.status,properties:connection.props,slots:connection.slots,native:connection.native,adapter:connection.adapter}),verification:{apiReachable:true,modelsListed:connection.models.length>0,scope:'Independent read-only HTTP/model-list checks; no inference-quality or weight-file verification'},hardware:await this.adapter.inventory(),management:{owned:false,launchPermission:false,reason:'Read-only discovery and approval do not grant process control'},connection:sanitize(connection)};}
 cancelSetup(){
  this.scan?.abort();
  this.pending.clear();
 }
 async discover({port}={}){
  if(this.busy)throw new Error('Discovery is already running.');this.busy=true;this.pending.clear();
  const scan=this.scan=new AbortController();
  try{
   const {bases,limited}=await discoveryTargets(this.store,this.adapter,port),found=new Array(bases.length);let next=0;
   this.audit('environment.discovery.started',{endpoints:bases,scope:'loopback',readOnly:true});
   // Limit simultaneous API/native probes even on machines with many listeners.
   await Promise.all(Array.from({length:Math.min(8,bases.length)},async()=>{while(!scan.signal.aborted&&next<bases.length){const i=next++,base=bases[i];try{const c=await this.inspect(base,scan.signal);scan.signal.throwIfAborted();if(c.models.length||c.kind!=='openai-compatible')found[i]=await this.capture(base,c);}catch{}}}));
   scan.signal.throwIfAborted();
   const candidates=found.filter(Boolean);for(const c of candidates)this.pending.set(c.id,c);
   this.audit('environment.discovery.completed',{found:candidates.length,limited});
   return {contractVersion:CONTRACT,candidates,limited,checkedEndpoints:bases.length,error:candidates.length?null:'Failed to find model',retryLabel:'Enter OpenAI-compatible model runner port number'};
  }finally{this.busy=false;this.scan=null;}
 }
 async approve(id){const candidate=this.pending.get(id);if(!candidate)throw new Error('Discovery result expired. Discover the environment again.');if(Date.now()-Date.parse(candidate.captured)>300000)throw new Error('Discovery result is older than five minutes; discover again.');const connection=await this.inspect(candidate.endpoint.base);if(!connection.models.length)throw Error('The server is running but no model is listed. Load or select a model, then check again.');const fresh=await this.capture(candidate.endpoint.base,connection);// A rescan or another approval may have replaced the reviewed list during I/O.
  if(this.pending.get(id)!==candidate)throw Error('Discovery result expired. Discover the environment again.');
  if(identity(fresh)!==identity(candidate))throw new Error('The process or model changed during review. Discover again before confirming.');const approved={...fresh,id:candidate.id,approvedAt:new Date().toISOString(),approved:true};delete approved.connection;const file=path.join(this.root,'approved.json');core.atomic(file,approved);this.store.state.environment={approved};this.store.save();this.pending.clear();this.onConnection(connection);this.dashboard={...this.dashboard,connectionState:'connected',observation:fresh,error:null};this.audit('environment.profile.approved',{id:approved.id,base:approved.endpoint.base,runner:approved.runner.kind,metadataAvailable:approved.process.arguments.value!==null,managementGranted:false});await this.sample();this.update(this.state());return this.state();}
 async reconnect(){const approved=this.store.state.environment?.approved;if(!approved)return this.state();try{const connection=await this.inspect(approved.endpoint.base);if(!connection.models.length)throw new Error('API reachable, but no model is loaded');const current=approved.endpoint.scope==='remote'?this.remoteObservation(connection):await this.capture(approved.endpoint.base,connection);const modelChanged=JSON.stringify(current.runner.models.map(m=>m.id))!==JSON.stringify(approved.runner.models.map(m=>m.id));const versionChanged=current.runner.version?.value!=null&&approved.runner.version?.value!=null&&current.runner.version.value!==approved.runner.version.value;const pidChanged=current.process.pid.value!==null&&approved.process.pid.value!==null&&current.process.pid.value!==approved.process.pid.value;const previous=this.dashboard.connectionState;this.onConnection(connection);this.dashboard={...this.dashboard,connectionState:modelChanged||versionChanged?'needs-review':'connected',observation:current,error:modelChanged?'The loaded model changed since approval. Rediscover and confirm the new environment.':versionChanged?'The runner version changed since approval. Rediscover and confirm the new environment.':null};if(previous!==this.dashboard.connectionState||pidChanged)this.audit('environment.reconnected',{base:approved.endpoint.base,modelChanged,versionChanged,pidChanged,managementGranted:false});}catch(e){if(this.dashboard.connectionState!=='offline')this.audit('environment.offline',{base:approved.endpoint.base,error:e.message});this.dashboard.connectionState='offline';this.dashboard.error=e.message;if(this.dashboard.observation)this.dashboard.observation={...this.dashboard.observation,stale:true};}this.update(this.state());return this.state();}
 async sample(){if(this.sampling)return this.state();this.sampling=true;try{const sample=await this.adapter.sample();this.dashboard.telemetry={...sample,stale:false};}catch(e){if(this.dashboard.telemetry)this.dashboard.telemetry={...this.dashboard.telemetry,stale:true,error:e.message};else this.dashboard.telemetry={at:null,stale:true,error:e.message};}finally{this.sampling=false;}require('./observability/journal.cjs').observe(this.store.root,'environment.telemetry',{stale:this.dashboard.telemetry?.stale,metrics:this.dashboard.telemetry},{source:'host-device-probes',context:{snapshotId:this.store.state.environment?.approved?.id || null,engine:this.dashboard.observation?.runner?.kind || null}});this.update(this.state());return this.state();}
}
function processPlatform(adapter){return adapter.platform||'unknown';}
module.exports={CONTRACT,PORTS,EnvironmentService,sanitize,configuration,localBase,identity,discoveryTargets};
