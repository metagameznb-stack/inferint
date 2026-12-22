'use strict';
// Observation only. Never use a snapshot as permission to restart a process.
const fs=require('node:fs/promises');
const path=require('node:path');

async function identity(pid,files,uid){
 if(!Number.isSafeInteger(pid)||pid<1)throw Error('Invalid process ID');
 const root='/proc/'+pid;
 const [stat,status,executable,bootId]=await Promise.all([
  files.readFile(root+'/stat','utf8'),files.readFile(root+'/status','utf8'),
  files.readlink(root+'/exe'),files.readFile('/proc/sys/kernel/random/boot_id','utf8')
 ]);
 const fields=stat.slice(stat.lastIndexOf(')')+2).trim().split(/\s+/);
 const ids=/^Uid:\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)$/m.exec(status);
 if(!ids||ids.slice(1).some(id=>Number(id)!==uid))throw Error('Runner UID mismatch');
 if(!stat.startsWith(pid+' (')||!stat.includes(') ')||['Z','X'].includes(fields[0])||
    !/^\d+$/.test(fields[19])||!/^\d+$/.test(fields[1])||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(bootId.trim())||
    !path.posix.isAbsolute(executable)||executable.endsWith(' (deleted)'))throw Error('Invalid runner process evidence');
 return {pid,uid,parentPid:Number(fields[1]),startTicks:fields[19],bootId:bootId.trim(),executable};
}

async function inspectListener(platform,port,{files=fs,uid=process.getuid?.()}={}){
 if(platform.platform!=='linux'||!Number.isInteger(port)||port<1||port>65535)throw Error('Expected a Linux listener port');
 const first=await platform.processAt(port);
 const before=await identity(first.pid.value,files,uid);
 const second=await platform.processAt(port);
 const after=await identity(second.pid.value,files,uid);
 if(JSON.stringify(before)!==JSON.stringify(after)||first.executable.value!==before.executable||
    second.executable.value!==after.executable||!first.startedAt?.value||
    first.startedAt.value!==second.startedAt?.value)throw Error('Runner identity changed during discovery');
 return before;
}

async function inspectBackend(platform,port,kind,{files=fs,uid=process.getuid?.()}={}){
 const options={files,uid};
 const owner=await inspectListener(platform,port,options);
 async function snapshot(){
  const rows=await platform.backendProcesses(owner.pid,{includeOllama:kind==='ollama'});
  if(rows.length!==1)throw Error('optimization_single_backend_required');
  const child=await identity(rows[0].pid,files,uid);
  if(child.executable!==rows[0].executable)throw Error('Backend executable changed');
  const chain=[child];
  while(chain.at(-1).parentPid!==owner.pid){
   if(chain.length>=8)throw Error('Backend ancestry unverified');
   chain.push(await identity(chain.at(-1).parentPid,files,uid));
  }
  return chain;
 }
 const chain=await snapshot(),child=chain[0];
 const raw=await files.readFile('/proc/'+child.pid+'/cmdline','utf8');
 if(!raw.endsWith('\0')||raw.length>1024*1024)throw Error('Invalid backend argument vector');
 const args=require('../platform.cjs').redactArgs(raw.slice(0,-1).split('\0').slice(1));
 if(args.some(a=>a.includes('[REDACTED]')))throw Error('Backend credentials require an explicit binding');
 const date=new Date((await platform.exec('ps',['-o','lstart=','-p',String(child.pid)])).trim());
 if(!Number.isFinite(date.getTime())||JSON.stringify(chain)!==JSON.stringify(await snapshot())||
    JSON.stringify(owner)!==JSON.stringify(await inspectListener(platform,port,options)))throw Error('Backend identity changed during discovery');
 return {owner,child,args,startedAt:date.toISOString()};
}
module.exports={inspectListener,inspectBackend};
