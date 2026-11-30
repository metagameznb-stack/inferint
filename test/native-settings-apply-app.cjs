"use strict";
// Actual desktop IPC and native-settings UI; HTTP model/server responses simulated.
const {app,dialog}=require('electron'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const root=process.env.INFERINT_NATIVE_APPLY_APP_DIR,base=path.resolve(__dirname,'..');
if(!root||!path.isAbsolute(root)||fs.existsSync(root))throw Error('Use a fresh absolute native apply test directory');
fs.mkdirSync(root,{recursive:true});process.env.INFERINT_DATA_DIR=path.join(root,'data');app.getAppPath=()=>base;app.disableHardwareAcceleration();
require('../src/native/protocols.cjs').registerAppSchemes(require('electron').protocol);
require('../src/native/protocols.cjs').registerAppSchemes=()=>{};
let started=false,answer=1,dialogs=0,loaded='native-fixture';const models=['native-fixture'],calls=[];
dialog.showMessageBox=async()=>{dialogs++;return {response:answer};};
const server=http.createServer((req,res)=>{let raw='';req.on('data',b=>raw+=b);req.on('end',()=>{const body=raw?JSON.parse(raw):undefined;calls.push({route:req.url,method:req.method,body});res.setHeader('Content-Type','application/json');
 if(req.url==='/v1/models')return res.end(JSON.stringify({data:models.map(id=>({id}))}));
 if(req.url==='/api/version')return res.end('{"version":"native-fixture-1"}');
 if(req.url==='/api/tags')return res.end(JSON.stringify({models:models.map(name=>({name,digest:name==='native-fixture'?'source-digest':'derived-digest'}))}));
 if(req.url==='/api/ps')return res.end(JSON.stringify({models:loaded?[{name:loaded,context_length:8192}]:[]}));
 if(req.url==='/api/show')return res.end(JSON.stringify({model_info:{'general.architecture':'fixture'},capabilities:['completion'],parameters:'temperature 0.8'}));
 if(req.url==='/api/create'){models.push(body.model);return res.end('{"status":"success"}');}
 if(req.url==='/api/generate'){loaded=body.keep_alive===0?null:body.model;return res.end('{"done":true}');}
 if(req.url==='/api/chat'){res.setHeader('Content-Type','application/x-ndjson');return res.end(JSON.stringify({message:{content:'Native fixture answer.'},done:true,prompt_eval_count:16,eval_count:4})+'\n');}
 res.statusCode=404;res.end('{}');});});
const fail=e=>{fs.writeFileSync(path.join(root,'error.txt'),e.stack||String(e));app.exit(1);};process.on('uncaughtException',fail);process.on('unhandledRejection',fail);
const wait=async(fn,label)=>{for(let i=0;i<300;i++){if(await fn())return;await new Promise(r=>setTimeout(r,50));}throw Error('Timed out: '+label);};
app.whenReady().then(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const endpoint='http://127.0.0.1:'+server.address().port,{Store}=require('../src/core.cjs'),store=new Store(process.env.INFERINT_DATA_DIR);store.state.advancedMode=true;store.state.connections=[{id:'fixture',base:endpoint,kind:'ollama',models:[{id:'native-fixture'}],context:8192}];const chat=store.newChat('fixture','native-fixture');store.state.contextPolicies={[chat.id]:{enabled:false,threshold:0.75}};store.save();
 app.on('browser-window-created',(_event,win)=>{if(started)return;started=true;win.webContents.setBackgroundThrottling(false);win.webContents.once('did-finish-load',async()=>{try{
  const js=s=>win.webContents.executeJavaScript(s),call=(name,p)=>js('window.inferint.call('+JSON.stringify(name)+','+JSON.stringify(p)+')');
  await wait(()=>js('typeof state!=="undefined"&&!!window.InferintResources'),'renderer');const adapters=await js('state.runnerAdapterChoices');for(const id of ['tabbyapi','koboldcpp','tgi','mlx-lm','lmdeploy','openai-compatible'])assert.ok(adapters.includes(id));const found=await call('discover',{port:server.address().port});assert.equal(found.candidates.length,1);await call('approve-environment',found.candidates[0].id);await call('control-enable',{base:endpoint,model:'native-fixture'});
  await js("(()=>{const root=document.createElement('section');root.id='native-apply-qualification';root.style='position:fixed;inset:10px;z-index:99999;overflow:auto;background:#15191f;padding:20px';document.body.append(root);window.nativeQualification=InferintResources.mountNative(root,{call:window.inferint.call,base:"+JSON.stringify(endpoint)+",model:'native-fixture',catalog:{scopes:['request','startup','environment','model']}});})()");
  const click=text=>js("[...document.querySelectorAll('#native-apply-qualification button')].find(b=>b.textContent==="+JSON.stringify(text)+").click()"),status=()=>js("document.querySelector('#native-apply-qualification').textContent");
  await click('Use current launch arguments');await wait(async()=>(await status()).includes('Inferint-owned profile'),'owned launch copy gate');
  await js("(()=>{const e=document.querySelector('#native-apply-qualification textarea');e.value=JSON.stringify({request:{temperature:0.25,stop:['END']}});e.dispatchEvent(new Event('input'));})()");
  await click('Review native settings');await wait(()=>js("![...document.querySelectorAll('#native-apply-qualification button')].find(b=>b.textContent==='Stage native settings').disabled"),'review');await click('Stage native settings');await wait(()=>js("![...document.querySelectorAll('#native-apply-qualification button')].find(b=>b.textContent==='Review saved draft for apply').disabled"),'stage');
  await click('Review saved draft for apply');await wait(()=>js("![...document.querySelectorAll('#native-apply-qualification button')].find(b=>b.textContent==='Apply reviewed settings').disabled"),'apply review');answer=0;await click('Apply reviewed settings');await wait(async()=>(await status()).includes('Apply cancelled.'),'cancel');assert.equal((await call('config-status',{base:endpoint,model:'native-fixture'})).nativeRequest,null);
  answer=1;await click('Review saved draft for apply');await wait(()=>js("![...document.querySelectorAll('#native-apply-qualification button')].find(b=>b.textContent==='Apply reviewed settings').disabled"),'new review');await click('Apply reviewed settings');await wait(async()=>(await call('config-status',{base:endpoint,model:'native-fixture'})).nativeDraft?.phase==='applied','request apply');
  await call('send',{id:chat.id,text:'Hello native fixture'});await wait(()=>calls.some(c=>c.route==='/api/chat'),'native chat request');const sent=calls.find(c=>c.route==='/api/chat');assert.equal(sent.body.options.temperature,0.25);assert.deepEqual(sent.body.options.stop,['END']);assert.equal(sent.body.model,'native-fixture');
  await wait(()=>js('!state.chats.find(c=>c.id==='+JSON.stringify(chat.id)+').messages.some(m=>m.status==="writing")'),'answer');
  const native={model:{temperature:0.3,seed:42}},target={base:endpoint,model:'native-fixture'},e=await call('config-evaluate',{...target,patch:{native}}),draft=await call('config-stage',{...target,config:{native},expectedSnapshotId:e.snapshotId}),p=await call('config-native-preview',{...target,draftId:draft.id}),result=await call('config-native-apply',p.token);assert.equal(result.ok,true);assert.match(result.targetModel,/^inferint-settings-/);assert.equal((await call('environment-status')).connectionState,'connected');
  await call('send',{id:chat.id,text:'Use the new model profile'});await wait(()=>calls.filter(c=>c.route==='/api/chat').length===2,'derived chat');assert.equal(calls.filter(c=>c.route==='/api/chat')[1].body.model,result.targetModel);
  await new Promise(r=>setTimeout(r,150));await win.webContents.capturePage().then(image=>fs.writeFileSync(path.join(root,'native-apply.png'),image.toPNG()));
  const saved=new Store(process.env.INFERINT_DATA_DIR);assert.equal(saved.state.runnerControls[Object.keys(saved.state.runnerControls)[0]].nativeRequest.values.temperature,0.25);
  fs.writeFileSync(path.join(root,'result.json'),JSON.stringify({passed:true,actualMainPreloadRenderer:true,uiReviewStageApply:true,cancellationPreservedSettings:true,nativeRequestOptionsObserved:true,derivedModelSelected:true,environmentStayedApproved:true,persisted:true,dialogs,modelRequests:calls.filter(c=>c.route==='/api/chat').length,actualModelsLoaded:0},null,2));win.destroy();server.closeAllConnections();server.close();app.quit();
 }catch(e){fail(e);}});});process.argv.push('--web-ui-test');require('../src/main.cjs');
}).catch(fail);setTimeout(()=>fail(Error('Native apply app exceeded time budget')),120000).unref();
