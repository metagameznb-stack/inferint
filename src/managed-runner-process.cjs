"use strict";
// Endpoint ownership is an OS fact, independent of the inference-server family.
// A tracked child must still be alive; a listener must belong to that child tree.
const fs=require('node:fs/promises'),{execFile}=require('node:child_process');
const run=(command,args)=>new Promise((resolve,reject)=>execFile(command,args,{windowsHide:true,encoding:'utf8',timeout:10000,maxBuffer:4*1024**2},(e,out)=>e?reject(e):resolve(out)));
async function endpointOwned(entry,base,{platform=process.platform,exec=run,files=fs,processAt}={}){
 const child=entry?.child;if(!child?.pid||child.exitCode!==null||child.signalCode!==null)return false;
 const u=new URL(base),port=Number(u.port||(u.protocol==='https:'?443:80));let listeners=[],parent;
 if(platform==='win32'){
  const raw=await exec('netstat.exe',['-ano','-p','tcp']);listeners=[...new Set(raw.split(/\r?\n/).map(l=>l.trim().split(/\s+/)).filter(a=>a[0]==='TCP'&&a[3]==='LISTENING'&&Number(a[1].split(':').at(-1))===port).map(a=>Number(a[4])))];
  if(listeners.length===1&&listeners[0]===child.pid)return true;
  if(!listeners.length)return false;
  const rows=JSON.parse(await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command','Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId | ConvertTo-Json -Compress'])),parents=new Map((Array.isArray(rows)?rows:[rows]).map(p=>[Number(p.ProcessId),Number(p.ParentProcessId)]));parent=async pid=>parents.get(pid);
 }else if(platform==='linux'){
  const provider=new (require('./platform.cjs').PlatformAdapter)({platform,files,exec}),observed=await (processAt||provider.processAt.bind(provider))(port);
  if(!observed?.pid?.value)return false;listeners=[observed.pid.value];parent=async pid=>{const stat=await files.readFile('/proc/'+pid+'/stat','utf8');return Number(stat.slice(stat.lastIndexOf(')')+2).split(' ')[1]);};
 }else if(platform==='darwin'){
  try{listeners=[...new Set((await exec('/usr/sbin/lsof',['-nP','-iTCP:'+port,'-sTCP:LISTEN','-t'])).trim().split(/\s+/).filter(v=>/^\d+$/.test(v)).map(Number))];}catch{return false;}
  parent=async pid=>Number((await exec('/bin/ps',['-p',String(pid),'-o','ppid='])).trim());
 }else throw Error('No owned-process endpoint provider for '+platform);
 if(!listeners.length)return false;
 for(let pid of listeners){const seen=new Set();let owned=false;for(let depth=0;depth<128&&Number.isSafeInteger(pid)&&pid>0&&!seen.has(pid);depth++){if(pid===child.pid){owned=true;break;}seen.add(pid);try{pid=await parent(pid);}catch{break;}}if(!owned)return false;}
 return true;
}
function terminate(entry,{platform=process.platform,kill=process.kill.bind(process),exec=run}={}){
 if(!entry?.child?.pid||entry.child.exitCode!==null||entry.child.signalCode!==null)return Promise.resolve();
 if(platform==='win32')return exec('taskkill.exe',['/PID',String(entry.child.pid),'/T','/F']);
 if(entry.ownedProcessGroup===true){kill(-entry.child.pid,'SIGTERM');return Promise.resolve();}
 entry.child.kill('SIGTERM');return Promise.resolve();
}
module.exports={endpointOwned,terminate};
