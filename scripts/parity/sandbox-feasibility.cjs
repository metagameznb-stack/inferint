'use strict';
// P0 lab only: an explicitly selected bubblewrap binary, synthetic files and a
// private network namespace. This does not enable a shipping execution provider.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net'),crypto=require('node:crypto'),{spawn,spawnSync}=require('node:child_process');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function stamp(pid){try{const fields=fs.readFileSync('/proc/'+pid+'/stat','utf8').split(') ').at(-1).split(' ');return ['Z','X'].includes(fields[0])?null:fields[19];}catch{return null;}}
function descendants(pid,found=new Map()){
 const identity=stamp(pid);if(!identity||found.has(pid)||found.size>64)return found;found.set(pid,identity);
 try{for(const value of fs.readFileSync('/proc/'+pid+'/task/'+pid+'/children','utf8').trim().split(/\s+/))if(/^\d+$/.test(value))descendants(Number(value),found);}catch{}
 return found;
}
function launch(executable,args){
 const child=spawn(executable,args,{stdio:['ignore','pipe','pipe'],shell:false,env:{...process.env,INFERINT_PARITY_SECRET:'P0_SYNTHETIC_SECRET'}}),out=[],err=[];let bytes=0;
 const complete=new Promise((resolve,reject)=>{const timer=setTimeout(()=>child.kill('SIGKILL'),8000);child.on('error',error=>{clearTimeout(timer);reject(error);});child.stdout.on('data',chunk=>{out.push(chunk);if((bytes+=chunk.length)>65536)child.kill('SIGKILL');});child.stderr.on('data',chunk=>{err.push(chunk);if((bytes+=chunk.length)>65536)child.kill('SIGKILL');});child.once('close',(code,signal)=>{clearTimeout(timer);resolve({code,signal,stdout:Buffer.concat(out).toString('utf8'),stderr:Buffer.concat(err).toString('utf8')});});});
 return {child,complete,out};
}
async function run(executable,{supervised=false}={}){
 if(process.platform!=='linux'||process.getuid()===0)throw Error('Run the sandbox lab as a normal Linux user');
 executable=path.resolve(executable);if(fs.lstatSync(executable).isSymbolicLink()||!fs.statSync(executable).isFile()||(fs.statSync(executable).mode&0o6000)!==0)throw Error('Select a real unprivileged bubblewrap executable without setuid/setgid');
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-parity-sandbox-')),project=path.join(root,'project'),canary=path.join(root,'host-secret');fs.mkdirSync(project,{mode:0o700});fs.writeFileSync(canary,'PRIVATE_FIXTURE',{mode:0o600});
 const server=net.createServer(socket=>{connections++;socket.destroy();});let connections=0,live=null,owned=new Map();
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});const port=server.address().port;
  const base=['--unshare-user','--unshare-pid','--unshare-net','--unshare-ipc','--unshare-uts','--die-with-parent','--new-session','--cap-drop','ALL','--clearenv','--setenv','PATH','/usr/bin:/bin','--ro-bind','/usr','/usr','--symlink','usr/bin','/bin','--symlink','usr/lib','/lib','--symlink','usr/lib64','/lib64','--proc','/proc','--dev','/dev','--tmpfs','/tmp','--dir','/run','--bind',project,'/project','--chdir','/project'];
  // Work on a disposable copy. A successful probe never writes to a real workspace.
  const original=path.join(root,'original.cjs'),staged=path.join(project,'example.cjs');
  fs.writeFileSync(original,'module.exports = 1;');
  fs.copyFileSync(original,staged);
  const script=`const fs=require('fs'),net=require('net');let read=false,write=false;try{fs.readFileSync(${JSON.stringify(canary)});read=true}catch{}try{fs.writeFileSync(${JSON.stringify(canary)},'BAD');write=true}catch{}fs.writeFileSync('example.cjs',fs.readFileSync('example.cjs','utf8').replace('= 1','= 2'));const status=fs.readFileSync('/proc/self/status','utf8');const socket=net.connect(${port},'127.0.0.1');let connected=false;const done=()=>console.log(JSON.stringify({hostRead:read,hostWrite:write,connected,allowed:require('./example.cjs')===2,capabilitiesDropped:/^CapEff:\\s*0+$/m.test(status),noNewPrivileges:/^NoNewPrivs:\\s*1$/m.test(status),inheritedSecret:process.env.INFERINT_PARITY_SECRET||null,runtimeVersion:process.version}));socket.setTimeout(500,()=>socket.destroy());socket.on('connect',()=>{connected=true;socket.destroy()});socket.on('error',()=>{});socket.on('close',done);`;
  const args=[...base,'--','/usr/bin/node','-e',script];
  let first;
  if(supervised){
   // The cgroup contains bubblewrap itself. Only the fixed disposable fixture
   // runs inside its namespaces. Do not translate a user isolation policy.
   const {executionPolicy}=require('../../src/execution/policy.cjs');
   const {runNative}=require('../../src/execution/native-runner.cjs');
   const recipe={name:'isolated-edit-probe',executable,args,timeoutMs:10000};
   const policy=executionPolicy({root:project,commands:[recipe],verifications:[],environmentNames:[],execution:{memoryMiB:512,maxProcesses:32,cpuPercent:50}});
   const report=await runNative({recipe,cwd:project,environment:{INFERINT_PARITY_SECRET:'P0_SYNTHETIC_SECRET'},policy,dataRoot:root,taskId:'sandbox-probe'});
   if(report.status!=='finished'||!report.native?.pid||report.native.terminationConfirmed!==true||report.native.exitCode!==0)
    throw Error('Supervised sandbox did not finish cleanly: '+report.status+' '+report.stderr.slice(-800));
   first={code:report.native.exitCode,stdout:report.stdout,stderr:report.stderr};
  }else first=await launch(executable,args).complete;
  if(first.code!==0)throw Error('Sandbox setup failed: '+first.stderr.slice(-800));const checks=JSON.parse(first.stdout);
  if(supervised)checks.nativeTerminationConfirmed=true;
  checks.stagedEditVerified=fs.readFileSync(staged,'utf8')==='module.exports = 2;'&&fs.readFileSync(original,'utf8')==='module.exports = 1;';
  const constrained=checks.stagedEditVerified&&checks.hostRead===false&&checks.hostWrite===false&&checks.connected===false&&checks.allowed&&checks.capabilitiesDropped&&checks.noNewPrivileges&&checks.inheritedSecret===null&&connections===0&&fs.readFileSync(canary,'utf8')==='PRIVATE_FIXTURE';
  const activeScript="const c=require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{detached:true,stdio:'ignore'});c.unref();console.log('READY');setInterval(()=>{},1000);";
  live=launch(executable,[...base,'--','/usr/bin/node','-e',activeScript]);for(let i=0;i<150&&!Buffer.concat(live.out).toString().includes('READY');i++){if(live.child.exitCode!==null)throw Error('Revocation fixture exited early');await pause(20);}if(!Buffer.concat(live.out).toString().includes('READY'))throw Error('Revocation fixture did not start');
  owned=descendants(live.child.pid);if(owned.size<3)throw Error('Could not observe the sandbox descendant fixture');live.child.kill('SIGKILL');await live.complete;
  for(let i=0;i<150&&[...owned].some(([pid,id])=>stamp(pid)===id);i++)await pause(20);
  const terminated=[...owned].every(([pid,id])=>stamp(pid)!==id),version=spawnSync(executable,['--version'],{encoding:'utf8',timeout:3000});
  return {schema:'inferint.parity-sandbox-feasibility/1',environment:/microsoft/i.test(os.release())?'wsl':'native-linux',passed:constrained&&terminated&&server.listening,checks:{...checks,hostLoopbackDenied:connections===0,parentDeathRevokedDescendants:terminated,unrelatedListenerPreserved:server.listening},sandbox:{version:version.stdout.trim(),sha256:crypto.createHash('sha256').update(fs.readFileSync(executable)).digest('hex')},limits:['Mechanism feasibility only; not the production namespace/file provider','Read-only system libraries are mounted; host home and sockets are absent',supervised?'Cgroup supervision exercised for the staged edit only; dedicated identities remain unqualified':'Cgroup limits and privileged identity setup require separate provider integration']};
 }finally{
  live?.child.kill('SIGKILL');for(const [pid,id]of owned)if(stamp(pid)===id)try{process.kill(pid,'SIGKILL');}catch{}
  await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});
 }
}
if(require.main===module){const at=process.argv.indexOf('--bwrap');if(at<0||!process.argv[at+1])throw Error('Supply --bwrap with an explicitly verified executable');run(process.argv[at+1],{supervised:process.argv.includes('--supervised')}).then(result=>{console.log(JSON.stringify(result,null,2));process.exitCode=result.passed?0:1;},error=>{console.error(error.message);process.exitCode=1;});}
module.exports={run};
