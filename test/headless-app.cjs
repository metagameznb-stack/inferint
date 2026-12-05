'use strict';
// Opt-in real Electron/portal smoke with a synthetic model and tunnel readback.
// Uses actual OS-protected storage; never modifies Tailscale or startup tasks.
const {app}=require('electron'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const root=process.env.INFERINT_HEADLESS_QA_ROOT,repo=path.resolve(__dirname,'..');
if(!root||!path.isAbsolute(root)||fs.existsSync(root))throw Error('Choose a fresh absolute INFERINT_HEADLESS_QA_ROOT');
fs.mkdirSync(root,{recursive:true});process.env.INFERINT_DATA_DIR=path.join(root,'data');app.setName(require('../package.json').name);app.getAppPath=()=>repo;
require('../src/native/protocols.cjs').registerAppSchemes(require('electron').protocol);require('../src/native/protocols.cjs').registerAppSchemes=()=>{};app.disableHardwareAcceleration();
let calls=0,visible=false,closing=false,portalConfig;
const managed=process.env.INFERINT_HEADLESS_SERVER_FAULTS==='1';
const fail=error=>{fs.writeFileSync(path.join(root,'error.txt'),error.stack||String(error));app.exit(1);};process.on('uncaughtException',fail);process.on('unhandledRejection',fail);
const server=http.createServer((req,res)=>{let raw='';req.on('data',d=>raw+=d);req.on('end',()=>{res.setHeader('Content-Type','application/json');if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'headless-fixture'}]}));if(req.url==='/props')return res.end(JSON.stringify({build_info:'b11960-fixture',default_generation_settings:{n_ctx:32768},total_slots:1}));if(req.url==='/slots')return res.end('[]');if(req.url==='/v1/chat/completions'){calls++;JSON.parse(raw);res.setHeader('Content-Type','text/event-stream');return res.end('data: '+JSON.stringify({choices:[{delta:{content:'HEADLESS_PORTAL_42'}}]})+'\n\ndata: [DONE]\n\n');}res.statusCode=404;res.end('{}');});});
const wait=async fn=>{for(let i=0;i<700;i++){const value=await fn();if(value)return value;await new Promise(r=>setTimeout(r,100));}throw Error('Headless app smoke timed out');};
app.on('browser-window-created',(_event,win)=>{win.on('show',()=>visible=true);});
server.listen(0,'127.0.0.1',async()=>{try{
 const {Store,atomic}=require('../src/core.cjs'),store=new Store(process.env.INFERINT_DATA_DIR),base='http://127.0.0.1:'+server.address().port,id=crypto.randomUUID();
 store.state.advancedMode=true;store.state.connections=[{id,base,kind:'llama.cpp',version:'b11960-fixture',context:32768,models:[{id:'headless-fixture'}]}];store.state.primarySelection={connectionId:id,model:'headless-fixture'};store.save();
 const environment=new(require('../src/environment-service.cjs').EnvironmentService)({store});const discovery=await environment.discover({port:server.address().port});await environment.approve(discovery.candidates[0].id);
 let runnerId;
 if(managed){
  const node=process.env.INFERINT_QA_NODE;if(!node||!path.isAbsolute(node)||!fs.existsSync(node))throw Error('Choose an absolute INFERINT_QA_NODE for the model-free server fixture');
  const script=path.join(root,'fixture-model.cjs'),port=server.address().port;
  fs.writeFileSync(script,`const fs=require('fs'),http=require('http');const root=${JSON.stringify(root)};fs.appendFileSync(root+'/model-starts',process.pid+'\\n');http.createServer((req,res)=>{req.resume();req.on('end',()=>{res.setHeader('Content-Type','application/json');if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'headless-fixture'}]}));if(req.url==='/props')return res.end(JSON.stringify({build_info:'b11960-fixture',default_generation_settings:{n_ctx:32768},total_slots:1}));if(req.url==='/slots')return res.end('[]');if(req.url==='/v1/chat/completions'){fs.appendFileSync(root+'/model-calls','call\\n');res.setHeader('Content-Type','text/event-stream');return res.end('data: '+JSON.stringify({choices:[{delta:{content:'HEADLESS_PORTAL_42'}}]})+'\\n\\ndata: [DONE]\\n\\n');}res.statusCode=404;res.end('{}');});}).listen(${port},'127.0.0.1');`);
  runnerId=crypto.randomUUID();store.state.profiles=[{id:runnerId,name:'Disposable model-free server',command:node,args:[script],base,recover:true}];store.save();
  // This fixture exercises ownership/retry wiring, not model resource fit.
  require('../src/optimization/service.cjs').ResourceService.prototype.evaluateProfile=async()=>({feasibility:'feasible'});
  await new Promise(r=>server.close(r));
 }
 const listener=http.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 const salt=crypto.randomBytes(16).toString('hex'),password='HEADLESS_SYNTHETIC_PASSWORD';portalConfig={schema:'inferint.portal/2',access:'full-chat',enabled:true,id:crypto.randomUUID(),port,origin:'https://headless-fixture.ts.net:8443',salt,passwordHash:crypto.scryptSync(password,salt,32).toString('hex'),targets:[{connectionId:id,model:'headless-fixture'}]};atomic(path.join(store.root,'remote/portal.json'),portalConfig);
 const {LifecycleService}=require('../src/lifecycle/service.cjs');LifecycleService.prototype.startMonitor=function(){};
 const lifecycle=new LifecycleService({store,app,linuxStartup:{apply:async()=>{},start:async()=>{}},runTask:async()=>{},launch(){}});await lifecycle.apply(lifecycle.prepare({enabled:true,startAtLogin:false,launchMode:'headless',runnerProfileId:runnerId||null}).token);
 const Tailscale=require('../src/remote/tailscale.cjs').Tailscale;Tailscale.prototype.inspect=async()=>({origin:portalConfig.origin,config:{AllowFunnel:{[new URL(portalConfig.origin).host]:true}}});Tailscale.prototype.owned=()=>true;
 const lockTest=process.env.INFERINT_HEADLESS_LOCK_TEST==='1';
 if(lockTest)require('node:child_process').execFileSync('/usr/bin/gdbus',['call','--session','--dest','org.freedesktop.secrets','--object-path','/org/freedesktop/secrets','--method','org.freedesktop.Secret.Service.Lock',"['/org/freedesktop/secrets/collection/login']"],{stdio:'ignore',timeout:5000});
 const before=fs.readFileSync(path.join(store.root,'state.json'));
 process.argv.push('--inferint-headless-core');require('../src/main.cjs');
 if(lockTest){
  await wait(()=>{try{return JSON.parse(fs.readFileSync(path.join(store.root,'lifecycle/headless-status.json'))).phase==='waiting_for_unlock';}catch{return false;}});
  await new Promise(r=>setTimeout(r,300));assert.deepEqual(fs.readFileSync(path.join(store.root,'state.json')),before);assert.equal(fs.existsSync(path.join(store.root,'runtime')),false);assert.equal(calls,0);
  fs.writeFileSync(path.join(root,'waiting.json'),JSON.stringify({lockedStoreWaitedWithoutStateChanges:true}));
  await wait(()=>fs.existsSync(path.join(root,'unlocked.marker')));
 }

 await wait(()=>{try{return JSON.parse(fs.readFileSync(path.join(store.root,'lifecycle/headless-status.json'))).phase==='ready';}catch{return false;}});
 let cookie='',csrf='';const request=(route,body)=>new Promise((resolve,reject)=>{const data=body?Buffer.from(JSON.stringify(body)):null,req=http.request({hostname:'127.0.0.1',port,path:route,method:body?'POST':'GET',headers:{Host:new URL(portalConfig.origin).host,Origin:portalConfig.origin,'Content-Type':'application/json',...(data?{'Content-Length':data.length}:{}),...(cookie?{Cookie:cookie,'X-Inferint-CSRF':csrf}:{})}},res=>{let text='';res.on('data',d=>text+=d);res.on('end',()=>{try{const json=JSON.parse(text);assert.equal(res.statusCode,200,JSON.stringify(json));if(res.headers['set-cookie'])cookie=res.headers['set-cookie'][0].split(';')[0];resolve(json);}catch(e){reject(e);}});});req.on('error',reject);req.end(data);});
 const login=await request('/api/login',{password});csrf=login.csrf;const rpc=(name,payload)=>request('/api/rpc',{id:crypto.randomUUID(),at:Date.now(),name,payload});const bootstrap=await rpc('bootstrap');assert.equal(bootstrap.remoteClient?.fullChat,true);
 const chat=await rpc('new-chat',{});await rpc('send',{id:chat,text:'Give the fixture answer',mode:'chat'});
 await wait(()=>{const state=JSON.parse(fs.readFileSync(path.join(store.root,'state.json')));return state.chats.some(c=>c.id===chat&&c.messages.some(m=>m.role==='assistant'&&m.content?.includes('HEADLESS_PORTAL_42')&&m.status!=='writing'));});
 if(managed){
  const starts=()=>fs.readFileSync(path.join(root,'model-starts'),'utf8').trim().split('\n').map(Number);
  calls=fs.readFileSync(path.join(root,'model-calls'),'utf8').trim().split('\n').length;assert.equal(calls,1);
  for(let n=1;n<=2;n++){process.kill(starts().at(-1));await wait(()=>starts().length===n+1);await wait(async()=>{try{return (await fetch(base+'/v1/models')).ok;}catch{return false;}});}
  await rpc('send',{id:chat,text:'Reply again after the server recovery',mode:'chat'});
  await wait(()=>fs.readFileSync(path.join(root,'model-calls'),'utf8').trim().split('\n').length===2);
  await wait(()=>{const state=JSON.parse(fs.readFileSync(path.join(store.root,'state.json')));return state.chats.find(c=>c.id===chat).messages.filter(m=>m.role==='assistant'&&m.content?.includes('HEADLESS_PORTAL_42')&&m.status!=='writing').length===2;});
  process.kill(starts().at(-1));await new Promise(r=>setTimeout(r,5500));assert.equal(starts().length,3,'Server retries must stop after two restarts');
  fs.writeFileSync(path.join(root,'server-faults.json'),JSON.stringify({passed:true,realSharedMain:true,actualManagedChild:true,serverRestarts:2,retryExhaustionHeld:true,conversationContinuedAfterServerRestart:true,resourceAssessment:'synthetic fixture; no model-fit or OOM claim',permanentStartupChanged:false},null,2));
 }
 assert.equal(visible,false);if(!managed)assert.equal(calls,1);if(process.platform==='linux')assert.equal(!!process.env.DISPLAY||!!process.env.WAYLAND_DISPLAY,false);
 const takeover=process.env.INFERINT_HEADLESS_TAKEOVER==='1';
 if(takeover){fs.writeFileSync(path.join(root,'ready-for-takeover.json'),JSON.stringify({ready:true}));closing=true;return;}
 const handoff=await require('../src/lifecycle/owner-channel.cjs').request(store.root);assert.equal(handoff.accepted,true,JSON.stringify(handoff));assert.equal(JSON.parse(fs.readFileSync(path.join(store.root,'lifecycle/config.json'))).paused,true);
 fs.writeFileSync(path.join(root,'result.json'),JSON.stringify({passed:true,displayAbsent:process.platform==='linux',visibleWindow:false,actualSharedMain:true,idleOwnerHandoffAccepted:true,actualOSProtectedStorage:true,lockedStoreWaitedWithoutStateChanges:lockTest,authenticatedPortal:true,syntheticModelReplySaved:true,modelCalls:calls,tunnelReadback:'synthetic; no tunnel changed',bootOrLoginQualified:false},null,2));
 closing=true;app.quit();if(server.listening)server.close();
 }catch(error){fail(error);}});
setTimeout(()=>{if(!closing)fail(Error('Headless app smoke deadline'));},120000).unref();
