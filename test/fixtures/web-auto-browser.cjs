'use strict';
const {BrowserWindow,session}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
// Real renderer DOM + watcher; Chrome message transport and protected site are controlled fixtures.
module.exports=async({base,root,pairing,headers,handoff,waiting,requests})=>{
 const endpoint='http://127.0.0.1:'+pairing.port;
 const post=async(route,body)=>{const r=await fetch(endpoint+route,{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});const result=await r.json();assert.equal(r.status,200,JSON.stringify(result));return result;};
 const {watch}=await post('/watch',{handoffId:handoff.id,url:handoff.url}),extensionId='a'.repeat(32),ses=session.fromPartition('web-auto-'+require('node:crypto').randomUUID());
 ses.protocol.handle('https',()=>new Response('<html><head><title>Just a moment...</title></head><body><main>Verify you are human</main></body></html>',{headers:{'Content-Type':'text/html'}}));
 const page=new BrowserWindow({show:false,webPreferences:{session:ses,sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});let accepted,error,candidates=0;
 page.webContents.on('console-message',(...args)=>{const message=args.find(a=>typeof a==='string'&&a.startsWith('WATCH:'))||args[0]?.message;if(!message?.startsWith('WATCH:'))return;const {id,message:input}=JSON.parse(message.slice(6));(async()=>{let result;if(input.type==='watch-candidate'){candidates++;result=await post('/watch/share',{token:input.token,page:input.page});if(result.status==='ok')accepted=result;}else result=await post('/watch/check',{token:input.token});if(!page.isDestroyed())await page.webContents.executeJavaScript('__watchReply('+JSON.stringify(id)+','+JSON.stringify(result)+')');})().catch(e=>{error=e;});});
 try{
  await page.loadURL(handoff.url);
  await page.webContents.executeJavaScript(`globalThis.__watchAnswers={};globalThis.__watchReply=(id,r)=>{__watchAnswers[id]?.(r);delete __watchAnswers[id];};globalThis.chrome={runtime:{id:${JSON.stringify(extensionId)},onMessage:{addListener:fn=>{globalThis.__watchListener=fn;}},sendMessage:message=>new Promise(resolve=>{const id=crypto.randomUUID();__watchAnswers[id]=resolve;console.log('WATCH:'+JSON.stringify({id,message}));})}};true;`);
  for(const name of ['common.js','watch.js'])await page.webContents.executeJavaScript(fs.readFileSync(path.join(base,'src/web/browser-helper',name),'utf8'));
  await page.webContents.executeJavaScript('__watchListener({type:"start-watch",watch:'+JSON.stringify(watch)+'},{id:'+JSON.stringify(extensionId)+'},()=>{});');
  await new Promise(r=>setTimeout(r,1600));assert.equal(candidates,0);assert.equal(requests(),1,'Challenge caused another model call');
  const text='AUTHORIZED_SHARED_EVIDENCE: the user completed the page in their normal browser. '.repeat(30);
  await page.webContents.executeJavaScript('document.title="Shared article";document.body.innerHTML='+JSON.stringify('<main><h1>Shared article</h1><p>'+text+'</p></main>')+';');
  const until=Date.now()+15000;while(!accepted&&!error&&Date.now()<until)await new Promise(r=>setTimeout(r,40));if(error)throw error;assert.ok(accepted,'DOM completion was not detected');assert.equal(candidates,1);
  fs.writeFileSync(path.join(root,'web-auto-dom.json'),JSON.stringify({passed:true,actualDOMMutationAndStableReadiness:true,blockedPageNotCaptured:true,oneCandidate:true,chromeTransportSimulated:true,protectedSiteSimulated:true},null,2));return accepted;
 }finally{page.destroy();await ses.clearStorageData();await ses.clearCache();}
};
