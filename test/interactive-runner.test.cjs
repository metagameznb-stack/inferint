'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {startInteractive}=require('../src/execution/interactive-runner.cjs');
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-stream-test-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return root;}
function config(root,script){return {executable:process.execPath,args:['-e',script],cwd:root,environment:{PATH:process.env.PATH},timeoutMs:6000,memoryMiB:256};}
test('interactive helper transport preserves binary stdin/stdout and separate stderr with a confirmed receipt',async t=>{
 const root=fixture(t);if(process.platform!=='linux'){assert.throws(()=>startInteractive(config(root,'')),/unavailable/);return;}
 const child=startInteractive(config(root,"const chunks=[];process.stdin.on('data',d=>chunks.push(d));process.stdin.on('end',()=>{process.stdout.write(Buffer.concat(chunks));process.stderr.write(Buffer.from([255,0,10]));});"));
 const out=[],err=[];child.stdout.on('data',d=>out.push(d));child.stderr.on('data',d=>err.push(d));
 const payload=Buffer.from([0,255,195,169,10,13,0]);child.stdin.end(payload);const result=await child.completion;
 assert.equal(result.code,0,Buffer.concat(err).toString());assert.deepEqual(Buffer.concat(out),payload);assert.deepEqual(Buffer.concat(err),Buffer.from([255,0,10]));assert.equal(result.receipt.terminationConfirmed,true);child.releaseReceipt();
});
test('interactive helper cancellation kills detached descendants and closes inherited streams within the deadline',async t=>{
 const root=fixture(t);if(process.platform!=='linux')return;
 const controller=new AbortController(),child=startInteractive({...config(root,"const fs=require('fs'),{spawn}=require('child_process');const p=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{detached:true,stdio:'inherit'});fs.writeFileSync('pid',String(p.pid));setInterval(()=>{},1000);"),signal:controller.signal});
 child.stdout.resume();child.stderr.resume();
 for(let n=0;!fs.existsSync(path.join(root,'pid'));n++){if(n>200)throw Error('Helper did not start');await new Promise(r=>setTimeout(r,25));}
 controller.abort();const result=await child.completion;assert.equal(result.receipt.terminationConfirmed,true);assert.equal(result.receipt.status,'controller_lost');
 const pid=Number(fs.readFileSync(path.join(root,'pid'),'utf8'));let state;try{state=fs.readFileSync('/proc/'+pid+'/stat','utf8').split(') ').at(-1)[0];}catch{}assert.ok(!state||state==='Z'||state==='X');child.releaseReceipt();
});
test('interactive helper lifetime is finite while stdin is still open',async t=>{
 const root=fixture(t);if(process.platform!=='linux')return;
 const child=startInteractive({...config(root,'setInterval(()=>{},1000)'),timeoutMs:400});child.stdout.resume();child.stderr.resume();
 const result=await child.completion;assert.equal(result.receipt.status,'timeout');assert.equal(result.receipt.terminationConfirmed,true);child.releaseReceipt();
});
