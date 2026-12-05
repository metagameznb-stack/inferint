'use strict';
// Only this profile's regular, owned unit may be written or removed. Commands
// are argv arrays; paths never become shell fragments or systemd specifiers.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFile}=require('node:child_process');
function quote(value){if(typeof value!=='string'||/[\0\r\n]/.test(value))throw Error('Invalid startup path');return '"'+value.replace(/\\/g,'\\\\').replace(/"/g,'\\"').replace(/%/g,'%%').replace(/\$/g,()=> '$$')+'"';}
function run(exe,args){return new Promise((resolve,reject)=>execFile(exe,args,{timeout:15000,maxBuffer:1024*1024,encoding:'utf8'},(error,stdout)=>error?reject(Error('Startup command failed: '+path.basename(exe)+' '+args[0]+' (inspect user service permissions)')):resolve(stdout)));}
class LinuxStartup {
 constructor({name,config,supervisor,home=os.homedir(),env=process.env,uid=os.userInfo().uid,execute=run}={}){
  Object.assign(this,{name,config,supervisor,uid,execute});
  const base=env.XDG_CONFIG_HOME&&path.isAbsolute(env.XDG_CONFIG_HOME)?env.XDG_CONFIG_HOME:path.join(home,'.config');
  this.directory=path.join(base,'systemd/user');this.unit=name.toLowerCase()+'.service';this.file=path.join(this.directory,this.unit);
  this.marker='# inferint-owned-profile: '+config;
 }
 text(plan){return [this.marker,'[Unit]','Description=Inferint profile watchdog','StartLimitIntervalSec=600','StartLimitBurst=3','[Service]','Type=exec','ExecStart='+quote(this.supervisor)+' --config '+quote(this.config),
  // Preserve the desktop's Chromium sandbox choices. Inheriting
  // NoNewPrivileges would break its setuid sandbox on hosts without userns.
  'UMask=0077',
  // Deliberate: stopping a monitor does not terminate the user's open app.
  // Tool/media children use separate control groups through the native worker.
  'KillMode=process','TimeoutStopSec=5','Restart=on-failure','RestartSec=10',
  '[Install]','WantedBy='+(plan.startAtBoot?'default.target':'graphical-session.target'),''].join('\n');}
 check(){
  for(let at=this.directory;;at=path.dirname(at)){if(fs.existsSync(at)){const s=fs.lstatSync(at);if(s.isSymbolicLink()||!s.isDirectory()||(s.uid!==this.uid&&s.uid!==0)||((s.mode&0o022)&&!(s.uid===0&&(s.mode&0o1000))))throw Error('Startup directory must be owned and not writable by others');}if(path.dirname(at)===at)break;}
  try{const s=fs.lstatSync(this.file);if(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.uid!==this.uid||s.size>65536||(s.mode&0o022)||!fs.readFileSync(this.file,'utf8').startsWith(this.marker+'\n'))throw Error('Existing startup unit is not owned by this profile');}catch(e){if(e.code!=='ENOENT')throw e;}
 }
 async inspect(){
  const output=await this.execute('/usr/bin/systemctl',['--user','show',this.unit,'--property=FragmentPath','--property=DropInPaths','--property=LoadState']);
  const fields=Object.fromEntries(output.trim().split('\n').map(line=>{const at=line.indexOf('=');return [line.slice(0,at),line.slice(at+1)];}));
  if(!['loaded','not-found'].includes(fields.LoadState)||fields.DropInPaths||fields.FragmentPath&&fields.FragmentPath!==this.file)throw Error('Startup unit has a foreign definition or additional overrides; inspect it before changing startup');
 }
 async apply(plan){
  this.check();
  await this.inspect();
  // Linger is an account-wide setting. Require it to be enabled separately;
  // never change or disable another application's account-wide boot policy.
  if(plan.startAtBoot){const value=await this.execute('/usr/bin/loginctl',['show-user',String(this.uid),'--property=Linger','--value']);if(value.trim()!=='yes')throw Error('Enable user lingering in your system settings before choosing boot monitoring; no account setting was changed');}
  if(fs.existsSync(this.file))await this.execute('/usr/bin/systemctl',['--user','disable',this.unit]);
  if(!plan.enabled||(!plan.startAtLogin&&!plan.startAtBoot)){
   if(fs.existsSync(this.file)){fs.unlinkSync(this.file);await this.execute('/usr/bin/systemctl',['--user','daemon-reload']);}
   return;
  }
  fs.mkdirSync(this.directory,{recursive:true,mode:0o700});this.check();
  const temp=this.file+'.'+require('node:crypto').randomUUID()+'.tmp';
  try{fs.writeFileSync(temp,this.text(plan),{flag:'wx',mode:0o600});this.check();fs.renameSync(temp,this.file);}finally{try{fs.unlinkSync(temp);}catch(e){if(e.code!=='ENOENT')throw e;}}
  await this.execute('/usr/bin/systemctl',['--user','daemon-reload']);
  await this.execute('/usr/bin/systemctl',['--user','enable',this.unit]);
 }
 // The reviewed policy must already be enabled before a service can observe it.
 async start(plan){this.check();if(!plan||fs.readFileSync(this.file,'utf8')!==this.text(plan))throw Error('Startup unit changed; review setup again');await this.inspect();await this.execute('/usr/bin/systemctl',['--user','reset-failed',this.unit]);await this.execute('/usr/bin/systemctl',['--user','start',this.unit]);}
}
module.exports={LinuxStartup,quote,run};
