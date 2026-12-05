'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
const {LifecycleService}=require('../src/lifecycle/service.cjs'),{WindowsStartup}=require('../src/lifecycle/windows.cjs'),{portalGrant}=require('../src/lifecycle/headless.cjs'),{atomic}=require('../src/core.cjs');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-boot-review-'));fs.mkdirSync(path.join(root,'src'));fs.writeFileSync(path.join(root,'src/main.cjs'),'// model-free fixture');
 const supervisor=path.resolve('src/native/InferintSupervisor'+(process.platform==='win32'?'.exe':'')),calls=[];
 const service=new LifecycleService({platform:'win32',store:{root,state:{profiles:[]},audit(){}},app:{getPath:()=>process.execPath,getAppPath:()=>root},supervisor,runTask:async script=>calls.push(script),windowsStartup:{async apply(plan){calls.push(plan);}},launch(){}});
 atomic(path.join(root,'remote/portal.json'),{schema:'inferint.portal/2',access:'full-chat',enabled:true,id:crypto.randomUUID(),port:65530,origin:'https://fixture.ts.net:8443',salt:'a'.repeat(32),passwordHash:'b'.repeat(64),targets:[{connectionId:crypto.randomUUID(),model:'fixture'}]});
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return {root,service,calls,supervisor};
}
test('Windows boot requires background portal review and uses a separate native enrollment provider',async t=>{
 const f=fixture(t),s=f.service;
 assert.throws(()=>s.prepare({enabled:true,startAtLogin:false,startAtBoot:true}),/requires background/);
 const p=s.prepare({enabled:true,startAtLogin:true,startAtBoot:true,launchMode:'headless'});
 assert.equal(fs.existsSync(s.file),false);assert.match(p.effects.join(' '),/Windows stores/);assert.match(p.limits.join(' '),/not a PIN|Hello-only/);
 await s.apply(p.token);assert.equal(f.calls.length,1);assert.equal(typeof f.calls[0],'object');assert.deepEqual(s.policy().portalGrant,portalGrant(f.root).grant);
 assert.equal(s.status().bootMonitoringSupported,true);assert.equal(s.status().preLoginChatSupported,true);assert.equal(s.status().preLoginChatQualified,false);
 await s.apply(s.prepare({enabled:false,startAtLogin:false}).token);assert.equal(f.calls.length,2);assert.equal(f.calls[1].enabled,false);assert.equal(s.status().enabled,false);
});
test('Windows cancellation, expiry and changes during enrollment leave the new policy disabled',async t=>{
 const f=fixture(t),s=f.service;let change='cancel';
 s.windowsStartup.apply=async()=>{if(change==='cancel')throw Error('Windows setup cancelled');if(change==='portal')atomic(path.join(f.root,'remote/portal.json'),{...JSON.parse(fs.readFileSync(path.join(f.root,'remote/portal.json'))),passwordHash:'c'.repeat(64)});if(change==='app')fs.appendFileSync(path.join(f.root,'src/main.cjs'),'changed');};
 const prepare=()=>s.prepare({enabled:true,startAtLogin:false,startAtBoot:true,launchMode:'headless'});
 await assert.rejects(s.apply(prepare().token),/cancelled/);assert.equal(s.status().enabled,false);
 change='portal';await assert.rejects(s.apply(prepare().token),/Portal settings changed during/);assert.equal(s.status().enabled,false);
 change='app';await assert.rejects(s.apply(prepare().token),/Application changed during/);assert.equal(s.status().enabled,false);
});
test('native enrollment boundary contains only a pinned expiring request and removes it after success or failure',async t=>{
 const f=fixture(t),s=f.service,p=s.prepare({enabled:true,startAtLogin:false,startAtBoot:true,launchMode:'headless'});let fail=false;
 const native=new WindowsStartup({config:s.file,supervisor:f.supervisor,execute:async(exe,args)=>{
  assert.equal(exe,f.supervisor);assert.equal(args[0],'--windows-startup');assert.equal(args.length,3);
  const bytes=fs.readFileSync(args[1]),request=JSON.parse(bytes);assert.equal(digest(bytes),args[2]);assert.equal(request.configHash,digest(fs.readFileSync(s.file)));assert.equal(request.plan.startAtBoot,!fail);assert.ok(request.expiresAt>Date.now());assert.equal(request.schema,'inferint.windows-startup/1');assert.equal('password' in request,false);if(fail)throw Error('cancelled');
 }});
 s.windowsStartup=native;await s.apply(p.token);assert.equal(fs.readdirSync(s.root).some(n=>n.startsWith('windows-startup-')),false);
 fail=true;await assert.rejects(s.apply(s.prepare({enabled:false,startAtLogin:false}).token),/cancelled/);assert.equal(s.status().enabled,false);assert.equal(fs.readdirSync(s.root).some(n=>n.startsWith('windows-startup-')),false);
});
test('compiled Windows task schema validates without task registration or credentials; Linux rejects the Windows entry',async t=>{
 const f=fixture(t),s=f.service,review=s.prepare({enabled:true,startAtLogin:true,startAtBoot:true,launchMode:'headless'}),plan=s.previews.get(review.token).plan;
 atomic(s.file,{...plan,enabled:false});const file=path.join(s.root,'windows-startup-'+crypto.randomUUID()+'.json'),id=path.basename(file).slice(16,-5);
 atomic(file,{schema:'inferint.windows-startup/1',id,expiresAt:Date.now()+300000,config:s.file,configHash:digest(fs.readFileSync(s.file)),plan});
 const run=hash=>cp.spawnSync(f.supervisor,['--windows-task-validate',file,hash],{encoding:'utf8',windowsHide:true,timeout:20000});
 const result=run(digest(fs.readFileSync(file)));
 if(process.platform==='win32'){
  assert.equal(result.status,0,result.stderr+' '+result.stdout);const data=JSON.parse(result.stdout);assert.equal(data.valid,true);assert.equal(data.logonType,1);assert.equal(data.runLevel,0);assert.equal(data.triggers,2);assert.match(data.action,/^--config /);
  const absent=cp.spawnSync('schtasks.exe',['/Query','/TN',s.taskName],{windowsHide:true,encoding:'utf8'});assert.notEqual(absent.status,0,'Validation must not register a task');
  assert.notEqual(run('0'.repeat(64)).status,0);
  const expired=JSON.parse(fs.readFileSync(file));expired.expiresAt=Date.now()-1;atomic(file,expired);assert.notEqual(run(digest(fs.readFileSync(file))).status,0);
 }else assert.equal(result.status,2);
 assert.equal(s.status().enabled,false);assert.equal(fs.existsSync(path.join(s.root,'status.json')),false);
});
