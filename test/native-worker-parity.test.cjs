'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process');
const {helperPath,nativePlatform}=require('../src/execution/native-runner.cjs'),helper=helperPath();
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-worker-parity-')),project=path.join(root,'project');fs.mkdirSync(project);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return {root,project};}
function request(f,script){return {controllerPid:process.pid,executable:process.execPath,args:['-e',script],cwd:f.project,reportPath:path.join(f.root,'receipt.json'),environment:{...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{}),PATH:process.env.PATH,TEMP:f.project,TMP:f.project,LANG:'C.UTF-8',FIXTURE_VALUE:'漢字 😀'},isolation:'none',timeoutMs:5000,memoryMiB:256,cpuPercent:80,maxProcesses:64};}
function run(input,args=['run'],onStart=()=>{}){return new Promise((resolve,reject)=>{const child=spawn(helper,args,{windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,INFERINT_FAKE_SECRET:'must-not-reach-child'}}),out=[],err=[];child.stdout.on('data',d=>out.push(d));child.stderr.on('data',d=>err.push(d));child.once('error',reject);child.once('close',code=>resolve({code,stdout:Buffer.concat(out),stderr:Buffer.concat(err),receipt:fs.existsSync(input.reportPath)?JSON.parse(fs.readFileSync(input.reportPath,'utf8')):null}));child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(input));onStart(child);});}
async function wait(fn){for(let i=0;i<250;i++){if(fn())return;await new Promise(r=>setTimeout(r,20));}throw Error('Worker fixture did not settle');}
function running(pid){if(process.platform==='linux'){try{const s=fs.readFileSync('/proc/'+pid+'/stat','utf8').split(') ').at(-1)[0];if(s==='Z'||s==='X')return false;}catch{return false;}}try{process.kill(pid,0);return true;}catch{return false;}}
const native={skip:!nativePlatform()};
test('native worker starts real commands with only supplied environment on both OS',native,async t=>{
 const f=fixture(t),r=await run(request(f,"process.stdout.write(JSON.stringify({value:process.env.FIXTURE_VALUE,secret:process.env.INFERINT_FAKE_SECRET||null}));"));
 assert.equal(r.code,0,r.stderr.toString());assert.deepEqual(JSON.parse(r.stdout),{value:'漢字 😀',secret:null});assert.equal(r.receipt.schema,'harbor.native-worker/1');assert.equal(r.receipt.status,'finished');assert.equal(r.receipt.terminationConfirmed,true);
 assert.deepEqual(Object.keys(r.receipt),['schema','ownerSid','isolation','profile','status','pid','terminationConfirmed','exitCode']);
});
test('native transport preserves raw child stdout and stderr bytes',native,async t=>{
 const f=fixture(t),r=await run(request(f,"process.stdout.write(Buffer.from([0,255,195,169,13,10]));process.stderr.write(Buffer.from([226,130,172,10]));"));
 assert.equal(r.code,0);assert.deepEqual(r.stdout,Buffer.from([0,255,195,169,13,10]));assert.deepEqual(r.stderr,Buffer.from([226,130,172,10]));assert.equal(r.receipt.terminationConfirmed,true);
});
test('native supervision terminates detached descendants after the parent exits',native,async t=>{
 const f=fixture(t),pidFile=path.join(f.project,'descendant.pid'),script="const fs=require('fs'),{spawn}=require('child_process');const c=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{detached:true,stdio:'ignore'});fs.writeFileSync('descendant.pid',String(c.pid));c.unref();";
 const r=await run(request(f,script));assert.equal(r.code,0,r.stderr.toString());const pid=Number(fs.readFileSync(pidFile,'utf8'));await wait(()=>!running(pid));assert.equal(r.receipt.terminationConfirmed,true);
});
test('native timeout returns the unchanged status and confirmed group termination',native,async t=>{
 const f=fixture(t),input=request(f,"setInterval(()=>{},1000)");input.timeoutMs=300;const r=await run(input);
 assert.equal(r.code,124,r.stderr.toString());assert.equal(r.receipt.status,'timeout');assert.equal(r.receipt.terminationConfirmed,true);
});
test('controller loss stops native work and retains its receipt',native,async t=>{
 const f=fixture(t),controller=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{windowsHide:true,stdio:'ignore'});t.after(()=>controller.kill());
 const input=request(f,"require('fs').writeFileSync('child.pid',String(process.pid));setInterval(()=>{},1000)");input.controllerPid=controller.pid;
 const pending=run(input);await wait(()=>fs.existsSync(path.join(f.project,'child.pid')));controller.kill();const r=await pending;
 assert.equal(r.receipt.status,'controller_lost');assert.equal(r.receipt.terminationConfirmed,true);await wait(()=>!running(Number(fs.readFileSync(path.join(f.project,'child.pid'),'utf8'))));
});
test('a child-triggered controller exit cannot become a finished native receipt',native,async t=>{
 const f=fixture(t),controller=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{windowsHide:true,stdio:'ignore'});t.after(()=>controller.kill());
 const input=request(f,"process.kill(Number(process.env.FIXTURE_CONTROLLER_PID));setInterval(()=>{},1000)");input.controllerPid=controller.pid;input.environment.FIXTURE_CONTROLLER_PID=String(controller.pid);
 const r=await run(input);assert.equal(r.receipt?.status,'controller_lost',r.stderr.toString());assert.equal(r.receipt.terminationConfirmed,true);if(r.receipt.pid)await wait(()=>!running(r.receipt.pid));
});
test('malformed worker limits and controller IDs cannot launch a command',native,async t=>{
 const f=fixture(t);for(const change of [{memoryMiB:1},{maxProcesses:0},{controllerPid:0}]){const input={...request(f,"require('fs').writeFileSync('should-not-run','bad')"),...change},r=await run(input);assert.equal(r.code,125);assert.equal(fs.existsSync(path.join(f.project,'should-not-run')),false);}
});
test('the existing workspace command path receives native receipts on both OS',native,async t=>{
 const f=fixture(t),{CodingWorkspace}=require('../src/tasks/workspace.cjs'),config={chatId:'fixture',root:f.project,maxMinutes:1,commands:[{name:'check',executable:process.execPath,args:['-e','console.log(42)'],timeoutMs:5000}],verifications:[]};
 const workspace=new CodingWorkspace({config,taskId:'fixture',dataRoot:path.join(f.root,'data')});const r=await workspace.command('check',{});
 assert.equal(r.status,'finished',r.stderr);assert.equal(r.native.schema,'harbor.native-worker/1');assert.equal(r.native.terminationConfirmed,true);assert.equal(r.stdout.trim(),'42');
});
test('Linux refuses Windows-only worker operations and isolation instead of falling back',{skip:process.platform!=='linux'||!nativePlatform()},async t=>{
 const f=fixture(t);for(const args of [['accounts'],['run-account'],['project-files']]){const r=await run(request(f,''),args);assert.equal(r.code,125);assert.match(r.stderr.toString(),/Windows-only|unsupported/);}
 for(const isolation of ['appcontainer','linux-worker']){const r=await run({...request(f,"require('fs').writeFileSync('bad','bad')"),isolation});assert.equal(r.code,125);assert.match(r.stderr.toString(),/fallback forbidden/);assert.equal(fs.existsSync(path.join(f.project,'bad')),false);}
});
test('Linux cgroup limits are applied and memory exhaustion terminates the group',{skip:process.platform!=='linux'||!nativePlatform()},async t=>{
 const f=fixture(t),r=await run(request(f,"const fs=require('fs'),g='/sys/fs/cgroup'+fs.readFileSync('/proc/self/cgroup','utf8').trim().slice(3);console.log(JSON.stringify({memory:fs.readFileSync(g+'/memory.max','utf8').trim(),swap:fs.readFileSync(g+'/memory.swap.max','utf8').trim(),tasks:fs.readFileSync(g+'/pids.max','utf8').trim(),cpu:fs.readFileSync(g+'/cpu.max','utf8').trim()}));"));
 assert.equal(r.code,0,r.stderr.toString());const limits=JSON.parse(r.stdout);assert.equal(limits.memory,String(256*1024**2));assert.equal(limits.swap,'0');assert.equal(limits.tasks,'64');assert.notEqual(limits.cpu.split(' ')[0],'max');
 const input=request(f,"const a=[];for(;;)a.push(Buffer.alloc(16*1024*1024,1))");input.memoryMiB=128;const exhausted=await run(input);assert.notEqual(exhausted.code,0);assert.equal(exhausted.receipt.terminationConfirmed,true);
 const limited=await run({...request(f,"require('fs').writeFileSync('not-started','bad')"),maxProcesses:1});assert.notEqual(limited.code,0);assert.equal(fs.existsSync(path.join(f.project,'not-started')),false);assert.equal(limited.receipt.terminationConfirmed,true);
});
test('Linux service stops descendants even when the outside native supervisor is killed',{skip:process.platform!=='linux'||!nativePlatform()},async t=>{
 const f=fixture(t),input=request(f,"require('fs').writeFileSync('worker.pid',String(process.pid));setInterval(()=>{},1000)");let supervisor;
 const pending=run(input,['run'],c=>supervisor=c);await wait(()=>fs.existsSync(path.join(f.project,'worker.pid')));const pid=Number(fs.readFileSync(path.join(f.project,'worker.pid'),'utf8'));supervisor.kill('SIGKILL');await wait(()=>!running(pid));await pending;
 // A killed supervisor cannot truthfully publish a final termination receipt.
 const receipt=JSON.parse(fs.readFileSync(input.reportPath,'utf8'));assert.notEqual(receipt.terminationConfirmed,true);
});
