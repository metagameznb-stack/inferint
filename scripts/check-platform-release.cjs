'use strict';
// Inspect and optionally boot an actual engineering preview outside the source
// checkout. CDP is enabled only on this disposable child, bound to loopback.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execFileSync,spawn}=require('node:child_process'),assert=require('node:assert/strict');
const A=require('../src/native/artifacts.cjs');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function evaluate(url,expression){const socket=new WebSocket(url);await new Promise((resolve,reject)=>{socket.addEventListener('open',resolve,{once:true});socket.addEventListener('error',reject,{once:true});});try{return await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Renderer evaluation timed out')),10000);socket.addEventListener('message',event=>{const data=JSON.parse(event.data);if(data.id===1){clearTimeout(timer);if(data.error||data.result?.exceptionDetails)reject(Error('Renderer evaluation failed'));else resolve(data.result.result.value);}});socket.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression,returnByValue:true}}));});}finally{socket.close();}}
async function check(directory,{smoke=false}={}){
 const app=path.resolve(directory),resources=path.join(app,'resources'),manifest=JSON.parse(fs.readFileSync(path.join(resources,'native-artifacts.json'),'utf8')),selected=A.target();
 const integrity=await A.verify(resources,manifest,selected),release=JSON.parse(fs.readFileSync(path.join(resources,'platform-release.json'),'utf8'));
 for(const file of ['LICENSE.electron.txt','LICENSES.chromium.html'])assert.ok(fs.statSync(path.join(app,file)).size>0);
 const contents=require('@electron/asar').listPackage(path.join(resources,'app.asar'));if(selected.platform==='linux')assert.deepEqual(contents.filter(name=>/\.(exe|dll)$/i.test(name)),[],'Windows native artifacts leaked into Linux');
 const worker=path.join(resources,manifest.files.find(file=>file.role==='command-worker').file),probe=JSON.parse(execFileSync(worker,['probe'],{encoding:'utf8',windowsHide:true}));assert.equal(probe.elevated,false);
 const report={schema:'inferint.package-check/1',target:selected,profile:release.profile,integrity,workerProbe:true,windowsNativeFiles:selected.platform==='linux'?0:undefined,smoke:null};
 if(!smoke)return report;
 if(manifest.schema==='inferint.native-artifacts/3'&&process.env.DISPLAY){
  const {PcAdapter}=require('../src/cowork/pc.cjs');
  const desktop=new PcAdapter({executable:path.join(resources,'app.asar/src/native/InferintDesktop')});
  assert.ok(Array.isArray(await desktop.list()),'Desktop helper did not return a window list');
  report.desktopList=true;
 }
 if(release.profile!=='core-preview')throw Error('This smoke driver is restricted to disposable core previews');
 const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-package-smoke-')),env={...process.env,XDG_DATA_HOME:path.join(fixture,'data'),XDG_CONFIG_HOME:path.join(fixture,'config'),XDG_CACHE_HOME:path.join(fixture,'cache'),XDG_STATE_HOME:path.join(fixture,'state')};for(const key of ['INFERINT_DATA_DIR','HARBOR_DATA_DIR','ELECTRON_RUN_AS_NODE','NODE_OPTIONS'])delete env[key];
 // Windows retains its portable profile layout: override only this disposable run.
 const profile=selected.platform==='linux'?path.join(env.XDG_DATA_HOME,'inferint-core-preview'):path.join(fixture,'profile');if(selected.platform==='win32')env.INFERINT_DATA_DIR=profile;
 const executable=path.join(app,selected.platform==='linux'?'inferint-core-preview':'Inferint Core Preview.exe');let log='',child;
 try{
  child=spawn(executable,['--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','--disable-gpu'],{cwd:fixture,env,detached:selected.platform==='linux',windowsHide:true,stdio:['ignore','pipe','pipe']});child.stdout.on('data',data=>log+=data);child.stderr.on('data',data=>log+=data);let error;child.on('error',value=>error=value);
  let page;for(let attempt=0;attempt<300;attempt++){if(error)throw error;if(child.exitCode!==null)throw Error('Preview exited before rendering: '+log.slice(-2500));const match=log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);if(match){const pages=await fetch('http://127.0.0.1:'+match[1]+'/json/list').then(response=>response.json());page=pages.find(p=>p.type==='page'&&p.url.includes('index.html'));if(page)break;}await delay(200);}
  if(!page)throw Error('Preview did not expose its renderer: '+log.slice(-2500));
  let state;for(let i=0;i<100;i++){state=await evaluate(page.webSocketDebuggerUrl,'({title:document.title,bridge:typeof window.inferint,node:typeof require,composer:!!document.querySelector("#composer")})');if(state.bridge==='object'&&state.composer)break;await delay(200);}
  assert.equal(state.title,'Inferint');assert.equal(state.bridge,'object');assert.equal(state.node,'undefined');assert.equal(state.composer,true);assert.ok(fs.existsSync(path.join(profile,'state.json')),'App did not use its expected writable profile');
  report.smoke={rendered:true,bridge:true,nodeUnavailable:true,writableProfile:true,sandboxBypass:false,environment:process.env.WSL_DISTRO_NAME?'WSLg; native GNOME acceptance still required':'desktop'};
 }finally{
  if(child?.pid){if(selected.platform==='linux'){try{process.kill(-child.pid,'SIGTERM');}catch{}await delay(500);try{process.kill(-child.pid,'SIGKILL');}catch{}}else{try{execFileSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});}catch{}}}
  // Preserve the isolated fixture for diagnosis; it never uses an installed profile.
 }
 return report;
}
if(require.main===module){const i=process.argv.indexOf('--app');if(i<0)throw Error('Specify --app with an extracted preview directory');check(process.argv[i+1],{smoke:process.argv.includes('--smoke')}).then(report=>console.log(JSON.stringify(report,null,2)),error=>{console.error(error);process.exitCode=1;});}
module.exports={check,evaluate};
