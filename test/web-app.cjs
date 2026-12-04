'use strict';
const electron=require('electron'),{app,BrowserWindow,utilityProcess}=electron,fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const base=process.env.INFERINT_WEB_APP_SOURCE||path.resolve(__dirname,'..'),root=process.env.INFERINT_WEB_APP_DIR;
if(!root||fs.existsSync(root))throw Error('Choose a fresh INFERINT_WEB_APP_DIR');fs.mkdirSync(root,{recursive:true});process.env.INFERINT_DATA_DIR=path.join(root,'data');process.env.INFERINT_WEB_APP_SOURCE=base;
const portalMode=process.env.INFERINT_WEB_PORTAL==='1',connectionId=require('node:crypto').randomUUID();let availability,portalReceipt;const availabilityModule=require(path.join(base,'src/availability/desktop.cjs')),register=availabilityModule.registerAvailability;availabilityModule.registerAvailability=options=>(availability=register(options));
let requests=0,jobId,sourceId,errors=[],mainWindow=false;const fail=error=>{fs.writeFileSync(path.join(root,'error.txt'),error.stack||String(error));app.exit(1);};process.on('uncaughtException',fail);process.on('unhandledRejection',fail);
const clientModule=require(path.join(base,'src/runtime/client.cjs')),Original=clientModule.CapabilityRuntime;
clientModule.CapabilityRuntime=class extends Original{constructor(options){super({...options,launch:()=>utilityProcess.fork(path.join(__dirname,'fixtures/web-worker.cjs'),[],{stdio:'ignore',serviceName:'Inferint web fixture'})});}};
const server=http.createServer((req,res)=>{let body='';req.on('data',chunk=>body+=chunk);req.on('end',async()=>{try{
  if(req.url!=='/v1/chat/completions'){res.writeHead(404);return res.end('{}');}const value=JSON.parse(body);requests++;assert.ok(value.tools.some(t=>t.function.name==='cap_web_open'));assert.equal(value.tools.some(t=>t.function.name==='run_command'),false);
  let delta;if(requests===1)delta={tool_calls:[{index:0,id:'open-protected',type:'function',function:{name:'cap_web_open',arguments:JSON.stringify({url:'https://fixture.example.org/protected'})}}]};
  else if(requests===2){if(portalMode){const details=await availability.full.invoke('web-details',{jobId});sourceId=details.sources[0].id;}delta={tool_calls:[{index:0,id:'read-shared',type:'function',function:{name:'cap_web_read',arguments:JSON.stringify({jobId,sourceId})}}]};}
  else {const evidence=value.messages.find(m=>m.role==='tool'&&m.content.includes('AUTHORIZED_SHARED_EVIDENCE'));assert.ok(evidence);assert.equal(JSON.parse(evidence.content).sourceType,portalMode?'user_provided':'user_shared');delta={content:'Confirmed evidence from [Shared article](https://fixture.example.org/protected).'};}
  res.writeHead(200,{'Content-Type':'text/event-stream'});res.end('data: '+JSON.stringify({choices:[{delta}]})+'\n\ndata: [DONE]\n\n');
}catch(error){res.destroy();fail(error);}});});
const wait=async check=>{for(let i=0;i<400;i++){try{const value=await check();if(value)return value;}catch{}await new Promise(resolve=>setTimeout(resolve,40));}throw Error('Web app condition timed out');};
server.listen(0,'127.0.0.1',()=>{try{
  const {Store}=require(path.join(base,'src/core.cjs')),store=new Store(process.env.INFERINT_DATA_DIR);store.state.advancedMode=true;store.state.connections=[{id:connectionId,base:'http://127.0.0.1:'+server.address().port,kind:'generic',models:[{id:'fixture-model'}],context:100000}];const chat=store.newChat(connectionId,'fixture-model');store.save();
  app.on('browser-window-created',(_event,win)=>{if(mainWindow)return;mainWindow=true;win.webContents.setBackgroundThrottling(false);win.webContents.on('console-message',(_e,_level,message)=>{if(/uncaught/i.test(message))errors.push(message);});win.webContents.once('did-finish-load',async()=>{try{
    const js=code=>win.webContents.executeJavaScript(code),call=(name,payload)=>js('window.inferint.call('+JSON.stringify(name)+','+JSON.stringify(payload)+')');
    await wait(()=>call('bootstrap'));let state=await call('bootstrap'),row=state.capabilityRuntime.features.find(f=>f.id==='web');
    await call('capability-controls-configure',{feature:'web',provider:'web.public',enabled:true,expectedRevision:row.revision});
    await js(`chatId=${JSON.stringify(chat.id)};connectionId=${JSON.stringify(connectionId)};setView('chat');`);
    await call('send',{id:chat.id,text:'Read the requested protected page and explain its evidence',mode:'chat'});
    await wait(async()=>{state=await call('bootstrap');return state.capabilityRuntime.web.jobs.some(j=>j.chatId===chat.id&&j.pending.length)&&!state.busyChatIds.includes(chat.id);});
    assert.equal(requests,1);const waiting=state.capabilityRuntime.web.jobs.find(j=>j.chatId===chat.id);jobId=waiting.id;
    let resumeSequence=waiting.sequence;
    if(portalMode){portalReceipt=await require('./fixtures/web-portal-browser.cjs')({availability,chat,root,wait});}else{
    await js("setView('web')");await wait(()=>js("!![...document.querySelectorAll('#web-research-panel button')].find(b=>b.textContent==='Create browser pairing')"));
    await js("document.querySelector('.web-helper').open=true;[...document.querySelectorAll('#web-research-panel button')].find(b=>b.textContent==='Create browser pairing').click()");await wait(()=>js("!!document.querySelector('.web-pair code')"));
    const pairing=await js("({code:document.querySelector('.web-pair code').textContent,port:Number(document.querySelectorAll('.web-pair p')[1].textContent.replace('Port: ',''))})"),headers={Origin:'chrome-extension://'+'a'.repeat(32),Authorization:'Bearer '+pairing.code};
    const denied=await fetch('http://127.0.0.1:'+pairing.port+'/pending');assert.equal(denied.status,403);
    if(process.env.INFERINT_WEB_AUTOMATIC==='1'){
      const shared=await require('./fixtures/web-auto-browser.cjs')({base,root,pairing,headers,handoff:waiting.pending[0],waiting,requests:()=>requests});sourceId=shared.sourceId;resumeSequence=waiting.sequence;
    }else{
    const sharedResponse=await fetch('http://127.0.0.1:'+pairing.port+'/share',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({handoffId:waiting.pending[0].id,page:{url:'https://fixture.example.org/protected',title:'Shared article',text:'AUTHORIZED_SHARED_EVIDENCE: the user completed the page in their normal browser. '.repeat(30),links:[{href:'https://fixture.example.org/reference',text:'Reference'}],comments:[],retain:true}})});
    const shared=await sharedResponse.json();assert.equal(sharedResponse.status,200);assert.equal(shared.status,'ok');sourceId=shared.sourceId;
    await wait(()=>js("!![...document.querySelectorAll('#web-research-panel button')].find(b=>b.textContent==='Resume research in original conversation')"));
    const ready=(await call('bootstrap')).capabilityRuntime.web.jobs.find(j=>j.id===jobId);resumeSequence=ready.sequence;
    await js("setView('web');document.querySelector('.web-jobs').scrollIntoView({block:'start'});new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))");assert.equal(await js("document.getElementById('view-web').hidden"),false);
    fs.writeFileSync(path.join(root,'web-ready.png'),(await win.webContents.capturePage()).toPNG());
    await js("[...document.querySelectorAll('#web-research-panel button')].find(b=>b.textContent==='Resume research in original conversation').click()");
    }
    }
    await wait(async()=>{state=await call('bootstrap');const reply=state.chats.find(c=>c.id===chat.id).messages.at(-1);return !state.busyChatIds.includes(chat.id)&&reply?.role==='assistant'&&reply.status==='complete'&&reply.content.includes('Confirmed evidence from [Shared article](https://fixture.example.org/protected).');});
    await assert.rejects(call('web-resume',{jobId,expectedSequence:resumeSequence}));assert.equal(requests,4);assert.deepEqual(errors,[]);
    const saved=state.chats.find(c=>c.id===chat.id);assert.equal(saved.messages.filter(m=>m.role==='user'&&m.hostContinuation).length,1);const webCalls=new Set(saved.messages.flatMap(m=>m.tool_calls||[]).filter(t=>t.function.name.startsWith('cap_web_')).map(t=>t.id)),webReplies=saved.messages.filter(m=>m.role==='tool'&&webCalls.has(m.tool_call_id));assert.equal(webReplies.length,2);assert.ok(webReplies.every(m=>m.runtimeDelivery));assert.equal(state.capabilityRuntime.web.jobs.find(j=>j.id===jobId).sourceCount,1);
    fs.writeFileSync(path.join(root,'result.json'),JSON.stringify({passed:true,...portalReceipt,automatic:process.env.INFERINT_WEB_AUTOMATIC==='1',actualMainPreloadRenderer:true,actualUtilityProcess:true,actualEncryptedUploadAndQueue:true,modelAndPageNetworkSimulated:true,challengePausedAfterOneModelRequest:true,...(!portalMode?{helperRejectedUnpairedRequest:true}:{}),normalBrowserContentShared:true,originalJobAndConversationResumed:true,duplicateResumeRejected:true,totalModelRequests:requests,renderErrors:errors},null,2));app.quit();server.close();
  }catch(error){fail(error);}});});
  process.argv.push('--web-ui-test','--inferint-alpha');require(path.join(base,'src/main.cjs'));
}catch(error){fail(error);}});
setTimeout(()=>fail(Error('Web full-app check timed out')),60000).unref();
