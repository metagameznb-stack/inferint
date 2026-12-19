"use strict";
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net'),{spawn}=require('node:child_process');
const core=require('../src/core.cjs'),{createRuntime}=require('../src/settings-runtime.cjs');
test('native Strata apply changes a private config through a real owned child restart and rolls back failed startup',{skip:!['linux','win32'].includes(process.platform)},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-native-process-')),probe=net.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
 const store=new core.Store(root),config=path.join(root,'runner-configs','fixture.json');fs.mkdirSync(path.dirname(config));fs.writeFileSync(config,JSON.stringify({args:['--native','fixture.model','--max-context','8192','--kv','int8'],parallel:1,custom:'keep'}));
 const p={id:'owned',name:'Native fixture',runnerKind:'strata',command:process.execPath,cwd:process.cwd(),args:[path.join(__dirname,'fixtures/native-settings-runner.cjs'),'--port',String(port),'--config',config],base:'http://127.0.0.1:'+port,readyTimeoutMs:2000},running=new Map(),restarting=new Set();store.state.profiles=[p];
 const start=profile=>{const child=spawn(profile.command,profile.args,{windowsHide:true,stdio:'ignore'});running.set(profile.id,{child,profile});child.once('exit',()=>{if(running.get(profile.id)?.child===child)running.delete(profile.id);});};
 const stop=async id=>{const e=running.get(id);if(!e)return;await new Promise(r=>{e.child.once('exit',r);e.child.kill();});};
 t.after(async()=>{await stop(p.id);fs.rmSync(root,{recursive:true,force:true});});
 start(p);let found;for(let i=0;i<100;i++){try{found=await core.inspect(p.base);break;}catch{await new Promise(r=>setTimeout(r,30));}}assert.ok(found);store.state.connections=[{id:'connection',...found}];store.save();
 let checks=0;const runtime=createRuntime({store,running,controllers:new Map(),restarting,audit:(a,d)=>store.audit(a,d),emit:()=>{},push:()=>{},spawnRunner:start,stopRunner:stop,keyFor:()=>'',addConnection:c=>{Object.assign(store.state.connections[0],c);return c;},assessResources:async()=>{checks++;return {unknowns:[],environmentFingerprint:'fixture-hardware'};}});
 const pid=running.get(p.id).child.pid,review=await runtime.previewNative({base:p.base,model:'fixture-model',native:{startup:{'--max-context':4096,reasoning_budget_tokens:1024}},assertCurrent:async()=>{}});
 const result=await runtime.transactions.apply(review.token);assert.equal(result.ok,true);assert.notEqual(running.get(p.id).child.pid,pid);assert.equal((await core.inspect(p.base)).context,4096);const installed=JSON.parse(fs.readFileSync(config));assert.equal(installed.reasoning_budget_tokens,1024);assert.equal(installed.custom,'keep');assert.equal(checks,2);assert.equal(restarting.size,0);
 const bad=await runtime.previewNative({base:p.base,model:'fixture-model',native:{startup:{'--max-context':99999}},assertCurrent:async()=>{}});await assert.rejects(runtime.transactions.apply(bad.token),/Previous configuration restored and verified/);assert.equal((await core.inspect(p.base)).context,4096);assert.deepEqual(JSON.parse(fs.readFileSync(config)),installed);
 // Check the setting fields: transaction UUIDs, timestamps and process IDs can
 // coincidentally contain the digits 1024 without exposing a private value.
 const committed=store.logs().filter(e=>e.action==='settings.commit-ready');
 assert.equal(committed.length,1);
 const budget=committed[0].detail.verification.settings.find(s=>s.id==='native.startup.reasoning_budget_tokens');
 assert.ok(budget,'Native setting verification is retained');
 assert.equal(budget.requested,'[private native value]');
 assert.equal(budget.observed,null);
});
test('a declared launch adapter restarts an owned generic server using an exact staged argument array',{skip:!['linux','win32'].includes(process.platform)},async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-generic-process-')),probe=net.createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
 const store=new core.Store(root),p={id:'owned-generic',name:'Generic fixture',runnerKind:'mlx-lm',command:process.execPath,cwd:process.cwd(),args:[path.join(__dirname,'fixtures/native-settings-runner.cjs'),'--port',String(port),'--fixture-kind','generic','--custom','before'],base:'http://127.0.0.1:'+port,readyTimeoutMs:2000},running=new Map(),restarting=new Set();store.state.profiles=[p];
 const start=profile=>{const child=spawn(profile.command,profile.args,{windowsHide:true,stdio:'ignore'});running.set(profile.id,{child,profile});child.once('exit',()=>{if(running.get(profile.id)?.child===child)running.delete(profile.id);});},stop=async id=>{const e=running.get(id);if(!e)return;await new Promise(r=>{e.child.once('exit',r);e.child.kill();});};t.after(async()=>{await stop(p.id);fs.rmSync(root,{recursive:true,force:true});});
 start(p);let found;for(let i=0;i<100;i++){try{found=await core.inspect(p.base);break;}catch{await new Promise(r=>setTimeout(r,30));}}assert.equal(found.kind,'openai-compatible');store.state.connections=[{id:'connection',...found}];store.save();
 const runtime=createRuntime({store,running,controllers:new Map(),restarting,audit:(a,d)=>store.audit(a,d),emit:()=>{},push:()=>{},spawnRunner:start,stopRunner:stop,keyFor:()=>'',addConnection:c=>{Object.assign(store.state.connections[0],c);return c;},assessResources:async()=>({unknowns:[],environmentFingerprint:'fixture'})}),beforePid=running.get(p.id).child.pid;
 const copied=await runtime.launchArguments({base:p.base,model:'fixture-model'});assert.deepEqual(copied.native.startup.$argv,p.args);assert.equal(copied.executable,process.execPath);
 const args=[...p.args.slice(0,-1),'after'],review=await runtime.previewNative({base:p.base,model:'fixture-model',native:{startup:{$argv:args}},assertCurrent:async()=>{}});assert.deepEqual(review.launch.arguments,args);assert.equal((await runtime.transactions.apply(review.token)).ok,true);assert.notEqual(running.get(p.id).child.pid,beforePid);assert.equal((await (await fetch(p.base+'/fixture/arguments')).json()).args.at(-1),'after');assert.equal((await core.inspect(p.base)).kind,'openai-compatible');
});
