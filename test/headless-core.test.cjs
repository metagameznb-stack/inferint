'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),http=require('node:http');
const {HeadlessCore,portalGrant,unlocked,readiness}=require('../src/lifecycle/headless.cjs'),{atomic}=require('../src/core.cjs'),{LifecycleService}=require('../src/lifecycle/service.cjs');
async function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-headless-test-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const server=http.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));
 const config={schema:'inferint.portal/2',access:'full-chat',enabled:true,id:crypto.randomUUID(),port,origin:'https://fixture.ts.net:8443',salt:'a'.repeat(32),passwordHash:'b'.repeat(64),targets:[{connectionId:crypto.randomUUID(),model:'private model'}]};atomic(path.join(root,'remote/portal.json'),config);
 const policy={schema:'inferint.lifecycle/1',dataRoot:root,enabled:true,paused:false,revision:1,launchMode:'headless',portalGrant:portalGrant(root).grant};atomic(path.join(root,'lifecycle/config.json'),policy);fs.writeFileSync(path.join(root,'state.json'),'Never open this while credentials are locked');
 return {root,port,config,policy};}
async function wait(fn){for(let i=0;i<200;i++){if(fn())return;await new Promise(r=>setTimeout(r,10));}throw Error('Headless fixture did not settle');}
test('background gate serves only generic waiting state, then starts once after credential readiness',async t=>{
 const f=await fixture(t);let ready=false,checks=0;const gate=new HeadlessCore({root:f.root,probe:async()=>{checks++;return ready;},interval:30});t.after(()=>gate.close());const pending=gate.start();await wait(()=>checks>0);
 const res=await fetch('http://127.0.0.1:'+f.port+'/api/headless-ready');assert.equal(res.status,503);assert.deepEqual(await res.json(),{state:'waiting_for_unlock'});
 const post=await fetch('http://127.0.0.1:'+f.port+'/api/rpc',{method:'POST',body:JSON.stringify({name:'send'})});assert.equal(post.status,503);assert.doesNotMatch(await post.text(),/private model|passwordHash/);
 assert.equal(fs.readFileSync(path.join(f.root,'state.json'),'utf8'),'Never open this while credentials are locked');assert.equal(fs.existsSync(path.join(f.root,'runtime')),false);
 ready=true;assert.equal(await pending,true);assert.equal(gate.phase,'initializing');gate.ready();assert.equal(JSON.parse(fs.readFileSync(gate.file)).phase,'ready');assert.equal(gate.server,null);
});
test('portal or startup-permission changes during unlock waiting do not open the profile',async t=>{
 const f=await fixture(t);let checks=0;const gate=new HeadlessCore({root:f.root,probe:async()=>{checks++;return false;},interval:20});t.after(()=>gate.close());const pending=gate.start();await wait(()=>checks>0);
 atomic(path.join(f.root,'remote/portal.json'),{...f.config,passwordHash:'c'.repeat(64)});assert.equal(await pending,false);assert.equal(gate.phase,'failed');assert.equal(fs.readFileSync(path.join(f.root,'state.json'),'utf8'),'Never open this while credentials are locked');
});
test('Secret Service readiness reads metadata only and refuses locked, absent or unknown collections',async()=>{
 const calls=[],execute=async(exe,args)=>{calls.push(args);return args.includes('org.freedesktop.Secret.Service.ReadAlias')?"(objectpath '/org/freedesktop/secrets/collection/login',)\n":'(<false>,)\n';};
 assert.equal(await unlocked({execute}),true);assert.ok(calls.every(args=>!args.includes('org.freedesktop.Secret.Service.Unlock')));
 for(const value of ['(<true>,)','unknown',"(objectpath '/',)"])assert.equal(await unlocked({execute:async()=>value}),false);
 assert.equal(await readiness({root:os.tmpdir(),app:{isPackaged:true,getPath:()=>process.execPath},platform:'win32',launch:async()=>({status:'finished',native:{terminationConfirmed:true},stdout:'{"schema":"inferint.secret-readiness/1","ready":true}'})}),true);
 assert.equal(await readiness({root:os.tmpdir(),app:{isPackaged:true,getPath:()=>process.execPath},platform:'win32',launch:async()=>({status:'finished',native:{terminationConfirmed:true},stdout:'{"ready":true}'})}),false);
});
test('background startup needs reviewed full portal settings and invalidates changed grants before apply',async t=>{
 const f=await fixture(t);fs.mkdirSync(path.join(f.root,'src'));for(const name of ['app','supervisor','src/main.cjs'])fs.writeFileSync(path.join(f.root,name),'fixture');fs.unlinkSync(path.join(f.root,'lifecycle/config.json'));
 const service=new LifecycleService({store:{root:f.root,state:{profiles:[]},audit(){}},platform:'win32',app:{getPath:()=>path.join(f.root,'app'),getAppPath:()=>f.root},supervisor:path.join(f.root,'supervisor'),runTask:async()=>{},launch(){}});
 const preview=service.prepare({enabled:true,startAtLogin:false,launchMode:'headless'});assert.ok(service.previews.get(preview.token).plan.args.includes('--inferint-headless-core'));
 atomic(path.join(f.root,'remote/portal.json'),{...f.config,passwordHash:'d'.repeat(64)});await assert.rejects(service.apply(preview.token),/Portal settings changed/);assert.equal(fs.existsSync(service.file),false);
 atomic(path.join(f.root,'remote/portal.json'),{...f.config,enabled:false});assert.throws(()=>service.prepare({enabled:true,startAtLogin:true,launchMode:'headless'}),/enable the full chat portal/);
});
test('owner handoff is local, token authenticated and refuses busy work without changing startup grants',async t=>{
 const f=await fixture(t),channel=require('../src/lifecycle/owner-channel.cjs');let busy=true,calls=0;const close=await channel.serve(f.root,async()=>{calls++;if(busy)throw Error('busy');return {accepted:true};});t.after(close);
 const file=path.join(f.root,'lifecycle/headless-owner.json'),row=JSON.parse(fs.readFileSync(file));assert.match(row.token,/^[a-f0-9]{64}$/);
 const net=require('node:net');await new Promise(resolve=>{const socket=net.connect(channel.address(f.root));socket.on('connect',()=>socket.end(JSON.stringify({action:'yield-to-desktop',token:'0'.repeat(64)})+'\n'));socket.on('close',resolve);});assert.equal(calls,0);
 assert.equal((await channel.request(f.root)).accepted,false);busy=false;assert.equal((await channel.request(f.root)).accepted,true);assert.equal(calls,2);
 assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.root,'lifecycle/config.json'))),f.policy);
});
test('desktop resumes existing grants only for a current one-use handoff ticket after profile ownership',async t=>{
 const f=await fixture(t),channel=require('../src/lifecycle/owner-channel.cjs'),ticket=crypto.randomUUID(),target=path.join(f.root,'lifecycle/config.json');
 atomic(target,{...f.policy,paused:true,desktopHandoff:{token:ticket,at:1000}});
 assert.throws(()=>channel.completeHandoff(f.root,'wrong',1100),/expired/);assert.throws(()=>channel.completeHandoff(f.root,ticket,32000),/expired/);assert.equal(JSON.parse(fs.readFileSync(target)).paused,true);
 channel.completeHandoff(f.root,ticket,1100);const policy=JSON.parse(fs.readFileSync(target));assert.equal(policy.paused,false);assert.equal(policy.desktopHandoff,undefined);assert.deepEqual(policy.portalGrant,f.policy.portalGrant);assert.throws(()=>channel.completeHandoff(f.root,ticket,1200),/expired/);
});
test('background jobs cannot open native UI or imply consent; portal-owned prompts still use the remote adapter',async()=>{
 let owner=null,calls=0;const notices=[],dialog={},shell={};for(const name of ['showMessageBox','showOpenDialog','showSaveDialog','showErrorBox','showMessageBoxSync'])dialog[name]=()=>{calls++;return {remote:true};};for(const name of ['openExternal','openPath','showItemInFolder'])shell[name]=()=>{calls++;return {remote:true};};
 require('../src/lifecycle/headless-ui.cjs').install({dialog,shell,current:()=>owner,onAttention:method=>notices.push(method)});
 await assert.rejects(dialog.showMessageBox({}),/needs your attention/);assert.throws(()=>dialog.showMessageBoxSync({}),/needs your attention/);assert.throws(()=>shell.openExternal('https://example.test'),/needs your attention/);dialog.showErrorBox('Secret title','Must not reach native UI');assert.equal(calls,0);assert.equal(notices.length,4);
 owner={};assert.deepEqual(dialog.showMessageBox({}),{remote:true});assert.deepEqual(shell.openExternal('https://example.test'),{remote:true});assert.equal(calls,2);
});
test('background ownership waits for file streams, pending confirmations and dispatched portal actions',()=>{
 const {portalBusy}=require('../src/lifecycle/headless.cjs'),portal={logins:0},full={resources:new Map(),prompts:new Map(),files:{active:0,activeDownloads:0,uploads:new Map([['completed',{}]])},records:[{state:'completed'}]};
 assert.equal(portalBusy(portal,full),false);for(const name of ['active','activeDownloads']){full.files[name]=1;assert.equal(portalBusy(portal,full),true);full.files[name]=0;}full.prompts.set('owner',{});assert.equal(portalBusy(portal,full),true);full.prompts.clear();full.records.push({state:'dispatched'});assert.equal(portalBusy(portal,full),true);
});
test('a backpressured download keeps background ownership busy until the actual stream settles',async t=>{
 const f=await fixture(t),{Files}=require('../src/remote/files.cjs'),files=new Files(f.root),source=path.join(f.root,'download.bin');fs.writeFileSync(source,Buffer.alloc(128*1024,42));const ticket=files.grant(source,'owner');
 const response=new(require('node:stream').PassThrough)({highWaterMark:1});response.writeHead=()=>{};
 const full={resources:new Map(),prompts:new Map(),files,records:[]},busy=require('../src/lifecycle/headless.cjs').portalBusy;
 const download=files.download(ticket.id,'owner',response,()=>{});assert.equal(busy(null,full),true);response.resume();await download;assert.equal(busy(null,full),false);assert.equal(fs.statSync(source).size,128*1024);
});
test('settings changed during a successful credential probe cannot authorize startup',async t=>{
 const f=await fixture(t);let complete;const gate=new HeadlessCore({root:f.root,probe:()=>new Promise(resolve=>{complete=resolve;})});t.after(()=>gate.close());const pending=gate.start();await wait(()=>complete);
 atomic(path.join(f.root,'lifecycle/config.json'),{...f.policy,args:['changed during probe']});complete(true);assert.equal(await pending,false);assert.equal(gate.phase,'failed');assert.equal(fs.existsSync(path.join(f.root,'runtime')),false);
});
test('background capability does not imply a Windows boot provider or physical qualification',async t=>{
 const f=await fixture(t);for(const platform of ['win32','linux']){
  const service=new LifecycleService({platform,store:{root:f.root,state:{profiles:[]}},app:{},linuxStartup:{}});atomic(service.file,{...f.policy,taskName:service.taskName});
  const status=service.status();assert.equal(status.backgroundModeSupported,true);assert.equal(status.preLoginChatSupported,platform==='linux');assert.equal(status.preLoginChatQualified,false);
 }
});
