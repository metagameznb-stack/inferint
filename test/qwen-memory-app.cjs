'use strict';
const {app}=require('electron'),fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const root=process.env.INFERINT_QWEN_APP_DIR;if(!root||fs.existsSync(root))throw Error('Choose a fresh Qwen app test directory');fs.mkdirSync(root,{recursive:true});process.env.INFERINT_DATA_DIR=path.join(root,'data');
const {QwenServer}=require('../src/memory/qwen-server.cjs'),original=QwenServer.prototype.launchOwned,pids=[];
QwenServer.prototype.launchOwned=async function(...args){const result=await original.apply(this,args);pids.push(this.child.pid);return result;};
const alive=pid=>{try{process.kill(pid,0);return true;}catch{return false;}};
const fail=error=>{fs.writeFileSync(path.join(root,'error.txt'),error.stack||String(error));app.quit();process.exitCode=1;};process.on('uncaughtException',fail);process.on('unhandledRejection',fail);
const wait=async check=>{for(let i=0;i<1200;i++){const value=await check();if(value)return value;await new Promise(r=>setTimeout(r,50));}throw Error('Qwen UI condition timed out');};
const {Store}=require('../src/core.cjs'),store=new Store(process.env.INFERINT_DATA_DIR);store.state.advancedMode=true;store.newChat('qualification','local-test');
const environment=http.createServer((req,res)=>{if(req.url==='/v1/models'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:[{id:'local-test'}]}));}else{res.writeHead(404);res.end('{}');}});
const renderErrors=[],screenshots={};
async function capture(win,name){
 // Wayland may defer a compositor readback. Keep the lifecycle assertions
 // independent from screenshot availability and record missing evidence.
 let timer;
 try{
  const image=await Promise.race([win.webContents.capturePage(),new Promise((_,reject)=>{
   timer=setTimeout(()=>reject(Error('Capture timed out')),5000);
  })]);
  assert(!image.isEmpty());
  fs.writeFileSync(path.join(root,name+'.png'),image.toPNG());
  screenshots[name]='captured';
 }catch(error){
  if(!/Capture timed out|UnknownVizError/.test(error.message))throw error;
  screenshots[name]=error.message;
 }finally{clearTimeout(timer);}
}
app.on('browser-window-created',(_event,win)=>{
 win.webContents.setBackgroundThrottling(false);win.webContents.on('console-message',(_e,_level,message)=>{if(/uncaught/i.test(message))renderErrors.push(message);});
 win.webContents.once('did-finish-load',async()=>{try{
  const js=code=>win.webContents.executeJavaScript(code),call=(name,payload)=>js('window.inferint.call('+JSON.stringify(name)+','+JSON.stringify(payload)+')');
  const click=(root,label)=>js('[...document.querySelectorAll('+JSON.stringify(root+' button')+')].find(b=>b.textContent==='+JSON.stringify(label)+').click()');
  let state=await wait(()=>call('bootstrap')),feature=state.capabilityRuntime.features.find(f=>f.id==='memory');
  await wait(()=>js('typeof discoveryBusy!=="undefined"&&!discoveryBusy&&!!state'));
  const discovery=await call('discover',{port:environment.address().port});
  const candidate=discovery.candidates.find(c=>c.endpoint.base==='http://127.0.0.1:'+environment.address().port);
  assert.ok(candidate,'Find the owned Qwen test endpoint');
  await call('approve-environment',candidate.id);await call('advanced-mode',false);
  await call('capability-controls-configure',{feature:'memory',provider:'memory.local',enabled:true,expectedRevision:feature.revision});
  const space=await call('memory-create',{name:'Qwen public test notes',description:'Synthetic notes for real local model qualification'});
  const saved=await call('memory-note',{spaceId:space.id,title:'Pet care',text:'The dog rests in the blue kennel.',expectedRevision:1});
  let details=await call('memory-details',{spaceId:space.id});await call('memory-note',{spaceId:space.id,title:'Garden',text:'Tulips grow near the south fence in spring.',expectedRevision:details.revision});
  const chat=state.chats[0];assert.ok(chat);await call('memory-select',{chatId:chat.id,spaceIds:[space.id]});
  await js('chatId='+JSON.stringify(chat.id)+';connectionId="qualification";render();setView("memory")');assert.equal(await js('document.querySelector("#memory-panel").checkVisibility()'),true);await click('#memory-panel','Semantic retrieval');
  await wait(()=>js('[...document.querySelectorAll("dialog.memory-dialog[open] button")].some(b=>b.textContent==="Start Qwen and probe")'));
  await click('dialog.memory-dialog[open]','Start Qwen and probe');
  await wait(async()=>{const error=await js('document.querySelector("dialog.memory-dialog[open] [role=alert]")?.textContent');if(error)throw Error(error);return js('document.querySelector("dialog.memory-dialog[open]").textContent.includes("Qwen ready on GPU")');});
  let status=await call('memory-embedding-status',{spaceId:space.id});assert.equal(status.profiles.length,1);assert.equal(status.profiles[0].dimension,1024);assert.equal(status.profiles[0].pooling,'last');assert.equal(status.generations.length,0);assert.equal(status.retrieval.mode,'lexical');
  await wait(()=>js('[...document.querySelectorAll("dialog.memory-dialog[open] select")].some(s=>s.value==='+JSON.stringify(status.profiles[0].id)+')'));
  await click('dialog.memory-dialog[open]','Build new generation');await wait(async()=>{status=await call('memory-embedding-status',{spaceId:space.id});const error=await js('document.querySelector("dialog.memory-dialog[open] [role=alert]")?.textContent');if(error)throw Error(error);return status.generations[0]?.state==='ready';});
  await wait(()=>js('[...document.querySelectorAll("dialog.memory-dialog[open] button")].some(b=>b.textContent==="Use this generation")'));await click('dialog.memory-dialog[open]','Use this generation');
  await wait(async()=>{status=await call('memory-embedding-status',{spaceId:space.id});return status.retrieval.mode==='hybrid';});
  await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await capture(win,'qwen-setup');
  console.log('Checking hybrid search and citation');
  const result=await call('memory-search',{chatId:chat.id,query:'What shelter does the canine sleep in?'});assert.equal(result.method,'hybrid');assert.equal(result.evidence[0].sourceId,saved.sourceId);assert.match(result.evidence[0].citationUrl,/inferint-memory:/);
  console.log('Checking visible search results');
  await click('dialog.memory-dialog[open]','Close');await js('document.querySelector("#memory-panel .card:last-child input").value="What shelter does the canine sleep in?"');await click('#memory-panel','Search memory');await wait(()=>js('document.querySelector(".memory-results").textContent.includes("blue kennel")'));
  console.log('Checking the first visible citation');
  await js('setView("memory");document.querySelector("#memory-panel .memory-results article").scrollIntoView({block:"center",behavior:"instant"})');

  await wait(()=>js('(()=>{const r=document.querySelector("#memory-panel .memory-results article").getBoundingClientRect();return r.height>0&&r.bottom>0&&r.top<innerHeight;})()'));
  console.log('Capturing memory results');
  await capture(win,'memory-overview');
  console.log('Checking stop and restart');
  await click('#memory-panel','Semantic retrieval');await click('dialog.memory-dialog[open]','Stop Qwen');await wait(async()=>!(await call('memory-qwen-status')).running);assert.equal(alive(pids.at(-1)),false);
  await assert.rejects(call('memory-search',{chatId:chat.id,query:'canine'}));assert.equal((await call('memory-search',{chatId:chat.id,query:'dog',mode:'lexical'})).method,'lexical');
  await click('dialog.memory-dialog[open]','Start Qwen and probe');await wait(async()=>!!(await call('memory-qwen-status')).profileId);assert.equal((await call('memory-embedding-status',{spaceId:space.id})).profiles.length,1);assert.equal((await call('memory-search',{chatId:chat.id,query:'canine shelter'})).method,'hybrid');
  state=await call('bootstrap');feature=state.capabilityRuntime.features.find(f=>f.id==='memory');await call('capability-controls-configure',{feature:'memory',provider:'memory.local',enabled:false,expectedRevision:feature.revision});await wait(()=>!alive(pids.at(-1)));
  state=await call('bootstrap');feature=state.capabilityRuntime.features.find(f=>f.id==='memory');await call('capability-controls-configure',{feature:'memory',provider:'memory.local',enabled:true,expectedRevision:feature.revision});
  await call('memory-qwen-start',{spaceId:space.id,compute:'gpu'});assert.deepEqual(renderErrors,[]);
  fs.writeFileSync(path.join(root,'result.json'),JSON.stringify({passed:true,actualMainPreloadRenderer:true,actualRuntimeUtilityProcess:true,realPinnedQwenGpu:true,embeddingResponsesSimulated:false,environmentDiscoverySimulated:true,chatModelUsed:false,visibleMemoryPanel:true,setupBuildActivationViaUI:true,noGenerationBeforeExplicitBuild:true,paraphraseSearchAndCitation:true,explicitStopKillsOwnedProcess:true,restartReusesProfile:true,revocationKillsOwnedProcess:true,quitProcessIds:pids,quitShutdownCheckedExternally:false,screenshots,renderErrors},null,2));app.quit();
 }catch(error){fail(error);}});
});
environment.listen(0,'127.0.0.1',()=>{store.state.connections=[{id:'qualification',base:'http://127.0.0.1:'+environment.address().port,kind:'generic',models:[{id:'local-test'}]}];store.save();app.on('will-quit',()=>environment.close());process.argv.push('--web-ui-test');require('../src/main.cjs');});
setTimeout(()=>fail(Error('Qwen app qualification timed out')),180000).unref();
