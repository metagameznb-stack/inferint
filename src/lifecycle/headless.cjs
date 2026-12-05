'use strict';
// The background process owns the same profile lock and composition root as
// desktop mode. This gate runs before Store/SQLite, models, tools or recovery.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),{execFile}=require('node:child_process');
const {atomic}=require('../core.cjs'),{notificationProfileArg}=require('../tasks/attention.cjs');
function read(file,max=32768){for(let at=path.resolve(file);;at=path.dirname(at)){if(fs.lstatSync(at).isSymbolicLink())throw Error('Background paths cannot traverse links');if(path.dirname(at)===at)break;}const s=fs.lstatSync(file);if(!s.isFile()||s.nlink!==1||s.size>max)throw Error('Background setup needs inspection');return JSON.parse(fs.readFileSync(file,'utf8'));}
const hash=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
function portalGrant(root){const config=read(path.join(root,'remote/portal.json'));require('../remote/portal.cjs').Portal.prototype.validate(config);if(!config.enabled||config.schema!=='inferint.portal/2')throw Error('Configure and enable the full chat portal before background startup');return {config,grant:{id:config.id,hash:hash(config)}};}
function command(exe,args,{timeout=5000,...options}={}){return new Promise((resolve,reject)=>execFile(exe,args,{timeout,maxBuffer:65536,encoding:'utf8',windowsHide:true,...options},(error,stdout)=>error?reject(Error('Credential readiness check did not complete')):resolve(stdout)));}
async function unlocked({execute=command,env=process.env}={}){
 // Secret Service metadata is read without invoking Unlock or prompting for an
 // account password. Unknown, absent, locked and denied all remain waiting.
 const call=['call','--timeout','5','--session','--dest','org.freedesktop.secrets'];
 try{const alias=await execute('/usr/bin/gdbus',[...call,'--object-path','/org/freedesktop/secrets','--method','org.freedesktop.Secret.Service.ReadAlias','default'],{env});
  const object=/^\(objectpath '(\/org\/freedesktop\/secrets\/collection\/[A-Za-z0-9_/]+)',\)\s*$/.exec(alias)?.[1];if(!object)return false;
  return /^\(<false>,\)\s*$/.test(await execute('/usr/bin/gdbus',[...call,'--object-path',object,'--method','org.freedesktop.DBus.Properties.Get','org.freedesktop.Secret.Collection','Locked'],{env}));
 }catch{return false;}
}
async function readiness({root,app,signal,execute=command,platform=process.platform,launch=require('../execution/native-runner.cjs').runNative}){
 if(platform==='linux'&&!await unlocked({execute}))return false;
 try{const args=[...(app.isPackaged?[]:[app.getAppPath()]),'--inferint-secret-readiness-probe',notificationProfileArg(root),...(platform==='linux'?['--ozone-platform=headless','--disable-gpu']:[])];
  const names=new Set(['systemroot','windir','path','pathext','temp','tmp','home','userprofile','appdata','localappdata','lang','lc_all','xdg_runtime_dir','dbus_session_bus_address','xdg_config_home','xdg_data_home','xdg_cache_home','xdg_current_desktop','gnome_keyring_control','ld_library_path']);
  const environment=Object.fromEntries(Object.entries(process.env).filter(([name])=>names.has(name.toLowerCase()))),cwd=path.dirname(app.getPath('exe'));
  const recipe={name:'credential-readiness',executable:app.getPath('exe'),args,timeoutMs:12000};
  const policy=require('../execution/policy.cjs').executionPolicy({root:cwd,commands:[recipe],verifications:[],environmentNames:Object.keys(environment)});
  const report=await launch({recipe,cwd,environment,policy,dataRoot:root,taskId:'credential-readiness',signal,responseLimit:4096});
  // Repeated locked/corrupt-store checks must not accumulate unbounded receipts.
  // Only old regular files in this provider's fixed directory can be removed.
  const directory=path.join(root,'task-processes/credential-readiness');
  if(fs.existsSync(directory)&&!fs.lstatSync(directory).isSymbolicLink()){
   const rows=fs.readdirSync(directory).filter(name=>/^[a-f0-9-]{36}(?:\.native)?\.json$/.test(name)).map(name=>({name,stat:fs.lstatSync(path.join(directory,name))})).filter(row=>row.stat.isFile()&&!row.stat.isSymbolicLink()&&row.stat.nlink===1).sort((a,b)=>b.stat.mtimeMs-a.stat.mtimeMs);
   for(const row of rows.slice(32))fs.unlinkSync(path.join(directory,row.name));
  }
  if(report.status!=='finished'||report.truncated||report.native?.terminationConfirmed!==true)return false;
  const result=JSON.parse(report.stdout.trim());return result.schema==='inferint.secret-readiness/1'&&result.ready===true;
 }catch{return false;}
}
class HeadlessCore {
 constructor({root,app,probe=readiness,now=Date.now,interval=30000}={}){Object.assign(this,{root,app,probe,now,interval});this.directory=path.join(root,'lifecycle');this.file=path.join(this.directory,'headless-status.json');this.phase='waiting_for_unlock';this.closed=false;this.controller=new AbortController();}
 write(phase=this.phase){this.phase=phase;const at=this.now();atomic(this.file,{schema:'inferint.headless-status/1',phase,pid:process.pid,at});atomic(path.join(this.directory,'heartbeat.json'),{pid:process.pid,dataRoot:this.root,at,processStarted:Math.round((Date.now()-process.uptime()*1000)/1000),protectedStorageReady:!['waiting_for_unlock','failed'].includes(phase)});}
 async start(){
  const policy=read(path.join(this.directory,'config.json'),1024**2),{config,grant}=portalGrant(this.root);
  if(policy.schema!=='inferint.lifecycle/1'||policy.dataRoot!==this.root||!policy.enabled||policy.paused||policy.launchMode!=='headless'||hash(policy.portalGrant)!==hash(grant))throw Error('Review and enable background startup for this profile first');
  this.write();
  // A waiting page reveals no profile, models, credentials or conversation. The
  // existing authenticated portal replaces it only after the gate succeeds.
  this.server=http.createServer({maxHeaderSize:8192},(req,res)=>{
   const host=req.headers.host,allowed=['127.0.0.1:'+config.port,'localhost:'+config.port,new URL(config.origin).host];
   res.setHeader('Connection','close');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'");
   if(req.method!=='GET'||!allowed.includes(host)||!['/','/api/headless-ready'].includes(req.url)){res.writeHead(503);return res.end('Background chat is waiting for protected storage.');}
   res.setHeader('Content-Type',req.url==='/'?'text/plain; charset=utf-8':'application/json');res.writeHead(503);
   res.end(req.url==='/'?'Inferint is waiting for this computer’s password store to be unlocked. Refresh after unlocking. No saved task will replay.':JSON.stringify({state:'waiting_for_unlock'}));
  });
  this.server.requestTimeout=5000;this.server.headersTimeout=5000;this.server.keepAliveTimeout=1000;this.server.maxConnections=16;
  await new Promise((resolve,reject)=>{this.server.once('error',reject);this.server.listen(config.port,'127.0.0.1',resolve);});
  this.heartbeat=setInterval(()=>{try{this.write();}catch{this.close();}},5000);this.heartbeat.unref();
  return new Promise(resolve=>{this.finish=resolve;const check=async()=>{
   if(this.closed)return;
   try{
    if(hash(portalGrant(this.root).grant)!==hash(grant))throw Error('Portal settings changed during background startup');
    const current=read(path.join(this.directory,'config.json'),1024**2);
    if(!current.enabled||current.paused||current.revision!==policy.revision)throw Error('Startup permission changed');
    if(await this.probe({root:this.root,app:this.app,signal:this.controller.signal})){
     if(this.closed)return;await this.closeListener();clearInterval(this.heartbeat);this.write('initializing');this.finish=null;return resolve(true);
    }
   }catch{this.write('failed');this.close();return;}
   if(!this.closed)this.timer=setTimeout(check,this.interval);
  };void check();});
 }
 async closeListener(){const server=this.server;this.server=null;if(server)await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});}
 ready(){this.write('ready');}
 failed(){try{this.write('failed');}catch{}}
 close(){if(this.closed)return;this.closed=true;this.controller.abort();clearTimeout(this.timer);clearInterval(this.heartbeat);void this.closeListener();this.finish?.(false);this.finish=null;}
}
function portalBusy(portal,full){return !!portal?.logins||!!full?.resources.size||!!full?.prompts.size||!!full?.files.active||!!full?.files.activeDownloads||!!full?.records.some(row=>row.state==='dispatched');}
module.exports={HeadlessCore,portalGrant,read,unlocked,readiness,portalBusy};
