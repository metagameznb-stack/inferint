'use strict';
// Run with Electron. Uses isolated fixture data and the real renderer/preload/services.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const appRoot=process.env.INFERINT_BUNDLE_APP_DIR||path.resolve(__dirname,'..');
const core=require(path.join(appRoot,'src/core.cjs'));
const {fileHash}=require(path.join(appRoot,'src/sessions/native-slots.cjs'));
const {TaskService}=require(path.join(appRoot,'src/tasks/service.cjs'));
const crypto=require('node:crypto');
const {SessionService}=require(path.join(appRoot,'src/sessions/service.cjs'));
const {BundleService}=require(path.join(appRoot,'src/sessions/bundle.cjs'));
const root=process.env.INFERINT_BUNDLE_SMOKE_DIR;
if(!root)throw Error('Set INFERINT_BUNDLE_SMOKE_DIR to an isolated test directory');
app.setPath('userData',path.join(root,'electron'));
app.whenReady().then(async()=>{
 const errors=[],store=new core.Store(path.join(root,'data'));
 store.state.connections=[{id:'fixture',base:'http://127.0.0.1:1234',kind:'lmstudio',models:[{id:'fixture-model'}],context:4096}];
 const chat=store.newChat('fixture','fixture-model');chat.title='Portable session review';chat.messages=[{role:'user',content:'Preserve this conversation and its context recipe.',status:'complete'},{role:'assistant',content:'The portable conversation remains available when its native cache cannot be used.',status:'complete'}];
 const service=new SessionService({store,resolve:async()=>({connection:store.state.connections[0],system:'Fixture instructions',tools:[],generation:{},compression:{enabled:false,threshold:.8}})}),bundles=new BundleService(service),file=path.join(root,'ui.inferint-session');
 const useNative=process.env.INFERINT_BUNDLE_SMOKE_NATIVE==='1',forceRebuild=process.env.INFERINT_BUNDLE_SMOKE_REBUILD==='1';let restored=0,savedState=null;
 if(useNative){
   const native=service.native,filename='inferint-session-'+crypto.randomUUID()+'.bin',nativeFile=native.file(filename);
   fs.mkdirSync(path.dirname(nativeFile),{recursive:true});fs.writeFileSync(nativeFile,'UI fixture native state');
   native.describe=async()=>({available:true});
   native.capture=async()=>({status:'saved',filename,fingerprint:'ui-fixture',tokens:12,...await fileHash(nativeFile)});
   native.compatible=async(_chat,state)=>state?.status==='saved'?{status:'compatible',reason:'Compatible fixture state',bytes:state.bytes,tokens:12}:{status:'unavailable',reason:'No native state'};
   native.restore=async()=>{restored++;return {slotId:0,fingerprint:'ui-fixture',tokens:12,base:'http://127.0.0.1:1234',system:'Fixture instructions'};};
   savedState=await service.save({chatId:chat.id,includeCache:true});
 }
 let busyIds=[];const snapshot=()=>({...store.state,runnerControls:[],platform:{os:'Windows',arch:'x64'},logs:[],busyChatIds:busyIds,environment:{connectionState:'connected',approved:{endpoint:{base:'http://127.0.0.1:1234'},runner:{kind:'lmstudio',models:[{id:'fixture-model'}]}}}});
 const codingRoot=path.join(root,'coding-project');fs.mkdirSync(codingRoot,{recursive:true});
 ipcMain.handle('task-discover-project',(_e,p)=>require(path.join(appRoot,'src/execution/project-discovery.cjs')).discoverProject(p.root,{dataRoot:store.root}));ipcMain.handle('task-pick-workspace',()=>codingRoot);ipcMain.handle('task-pick-command',()=>process.execPath);ipcMain.handle('task-configure',(_e,p)=>{require(path.join(appRoot,'src/tasks/workspace.cjs')).validateConfig(p);const task=tasks.record(p.chatId);store.state.taskWorkspaces={...store.state.taskWorkspaces,[task.id]:p};store.save();return {configured:true};});
 const tasks=new TaskService({store});ipcMain.handle('task-create',(_e,p)=>tasks.create(p));ipcMain.handle('task-verify',(_e,p)=>tasks.verify(p));ipcMain.handle('task-complete',(_e,id)=>tasks.complete(id));ipcMain.handle('task-resume',(_e,p)=>tasks.resume(p));
 ipcMain.handle('session-restore',(_e,p)=>service.restore(p));ipcMain.handle('bootstrap',snapshot);ipcMain.handle('session-preview',(_e,p)=>service.preview(p));ipcMain.handle('session-export',(_e,p)=>bundles.export({...p,file}));ipcMain.handle('session-import',(_e,p)=>bundles.import({...p,file}));
 const win=new BrowserWindow({show:false,width:1440,height:940,webPreferences:{backgroundThrottling:false,preload:path.join(appRoot,'src/preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 win.webContents.on('console-message',(_e,_level,message)=>{if(/error|uncaught/i.test(message))errors.push(message);});
 await win.loadFile(path.join(appRoot,'src/renderer/index.html'));
 const js=code=>win.webContents.executeJavaScript(code);
 await js("new Promise(r=>setTimeout(r,200))");
 if(process.env.INFERINT_TASK_UI_SMOKE==='1'){
  await js("document.querySelector('#task-record button').click()");
  await js("(()=>{const inputs=document.querySelectorAll('.session-dialog textarea');['Fix the fixture defect','Preserve user files','Regression test passes','Inspect and verify'].forEach((value,i)=>inputs[i].value=value);document.querySelector('.session-dialog button:last-child').click();})()");
  await js("new Promise(r=>setTimeout(r,200))");
  if(chat.taskRecord?.objective!=='Fix the fixture defect')throw Error('Task form did not persist objective');
  if(await js("!!document.querySelector('.session-dialog')"))throw Error('Create dialog remained: '+await js("document.querySelector('.session-dialog').textContent"));
  if(process.env.INFERINT_CODING_UI_SMOKE==='1'){
   await js("document.querySelector('#task-record details').open=true;[...document.querySelectorAll('#task-record button')].find(b=>b.textContent==='Configure coding workspace').click()");
   await js("[...document.querySelectorAll('.session-dialog button')].find(b=>b.textContent==='Choose project folder').click()");await js("new Promise(r=>setTimeout(r,100))");
   await js(`[...document.querySelectorAll('.session-dialog textarea')][0].value=${JSON.stringify(JSON.stringify([{name:'check',executable:process.execPath,args:['--version'],timeoutMs:5000}]))};document.querySelectorAll('.session-dialog input')[1].value='check'`);
   await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');fs.writeFileSync(path.join(root,'coding-configure.png'),(await win.webContents.capturePage()).toPNG());
   await js("[...document.querySelectorAll('.session-dialog button')].find(b=>b.textContent==='Review and approve').click()");await js("new Promise(r=>setTimeout(r,200))");
   if(!store.state.taskWorkspaces?.[chat.taskRecord.id])throw Error('Workspace form did not persist configuration');
   const enabled=await js("![...document.querySelectorAll('#task-record button')].find(b=>b.textContent==='Run task autonomously').disabled");if(!enabled)throw Error('Configured task run action stayed disabled');
   busyIds=[chat.id];await js("(async()=>{state=await api.call('bootstrap');render();})()");if(!await js("[...document.querySelectorAll('#task-record button')].some(b=>b.textContent==='Stop autonomous run'&&!b.disabled)&&document.getElementById('send').disabled"))throw Error('Running task did not expose Stop and lock the composer');busyIds=[];await js("(async()=>{state=await api.call('bootstrap');render();})()");
  }
  tasks.proposed(chat.id);await js("(async()=>{state=await api.call('bootstrap');render();})()");
  const blocked=await js("[...document.querySelectorAll('#task-record button')].find(b=>b.textContent==='Mark task complete').disabled");if(!blocked)throw Error('Completion enabled without acceptance evidence');
  await js("document.querySelector('#task-record details').open=true;[...document.querySelectorAll('#task-record button')].find(b=>b.textContent==='Record verification').click()");
  await js("document.querySelector('.session-dialog textarea').value='Ran the regression test and observed a pass';document.querySelector('.session-dialog button:last-child').click()");
  await js("new Promise(r=>setTimeout(r,200))");
  if(!chat.taskRecord.criteria.every(c=>c.verified))throw Error('Verification UI failed: '+await js("JSON.stringify({dialogs:[...document.querySelectorAll('.session-dialog')].map(d=>d.textContent),notice:document.getElementById('notice').textContent})"));
  await js("[...document.querySelectorAll('#task-record button')].find(b=>b.textContent==='Mark task complete').click()");
  await js("new Promise(r=>setTimeout(r,200))");
  if(chat.taskRecord.status!=='complete')throw Error('Task completion did not persist');
  await js("document.querySelector('#task-record details').open=true");
  await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
  fs.writeFileSync(path.join(root,'task-record.png'),(await win.webContents.capturePage()).toPNG());
 }
 await js("document.getElementById('export-session').click()");
 await js("new Promise(r=>setTimeout(r,200))");
 if(useNative)await js(`(()=>{const select=document.querySelector('.session-dialog select');select.value=${JSON.stringify(savedState?.id)};select.dispatchEvent(new Event('change'));document.querySelector('.session-dialog input[type=checkbox]').checked=true;})()`);
 const review=await js("({text:document.querySelector('.session-dialog').textContent,disabled:document.querySelector('.session-dialog input[type=checkbox]').disabled})");
 if(!review.text.includes('Export session bundle')||review.disabled===useNative)throw Error('Export review incorrect');
 fs.writeFileSync(path.join(root,'bundle-export.png'),(await win.webContents.capturePage()).toPNG());
 await js("document.querySelector('.session-dialog .primary').click()");
 for(let i=0;i<100;i++){if(await js("!document.querySelector('.session-dialog')"))break;await new Promise(r=>setTimeout(r,50));}
 if(!fs.existsSync(file))throw Error('UI did not export bundle');
 await js("document.getElementById('import-session').click()");
 for(let i=0;i<100;i++){if(store.state.chats.length===2)break;await new Promise(r=>setTimeout(r,50));}
 await js("new Promise(r=>setTimeout(r,200))");
 const loadReview=await js("({text:document.querySelector('.session-dialog').textContent,checked:document.querySelector('.session-dialog input[type=checkbox]').checked,disabled:document.querySelector('.session-dialog input[type=checkbox]').disabled,active:chat().id})");
 if(!loadReview.text.includes('Load session bundle')||!loadReview.text.includes('Saved from')||!loadReview.text.includes('Restoring with')||loadReview.checked!==useNative||restored!==0||loadReview.active!==chat.id)throw Error('Import bypassed unified review: '+JSON.stringify(loadReview));
 fs.writeFileSync(path.join(root,'bundle-load-review.png'),(await win.webContents.capturePage()).toPNG());
 await js("document.querySelector('.session-dialog .session-cancel').click()");
 if(restored!==0||await js('chat().id')!==chat.id)throw Error('Cancel activated imported conversation');
 await js("document.getElementById('import-session').click()");
 for(let i=0;i<100;i++){if(await js("!!document.querySelector('.session-dialog .primary:not(:disabled)')"))break;await new Promise(r=>setTimeout(r,50));}
 if(forceRebuild)await js("document.querySelector('.session-dialog input[type=checkbox]').checked=false");
 await js("document.querySelector('.session-dialog .primary').click()");
 for(let i=0;i<100;i++){if(await js("!document.querySelector('.session-dialog')"))break;await new Promise(r=>setTimeout(r,50));}
 const result=await js("({notice:document.getElementById('notice').textContent,title:chat().title,messages:chat().messages.length,mode:chat().lastSessionRestore.mode,overflow:document.querySelector('.modelbar').scrollWidth>document.querySelector('.modelbar').clientWidth})");
 if(result.messages!==2||!result.title.includes('imported')||result.overflow||errors.length||result.mode!==(useNative&&!forceRebuild?'native':'rebuild')||restored!==(useNative&&!forceRebuild?1:0))throw Error('Import UI failed: '+JSON.stringify({result,errors,restored}));
 fs.writeFileSync(path.join(root,'bundle-import.png'),(await win.webContents.capturePage()).toPNG());
 if(process.env.INFERINT_TASK_UI_SMOKE==='1'){const imported=store.state.chats.find(c=>c.title.includes('imported'));if(imported.taskRecord.status!=='interrupted'||imported.taskRecord.criteria.some(c=>c.verified))throw Error('Imported task retained active or verified authority');}
 fs.writeFileSync(path.join(root,'result.json'),JSON.stringify({passed:true,useNative,forceRebuild,review,loadReview,result,restored,errors},null,2));app.quit();
}).catch(e=>{fs.mkdirSync(root,{recursive:true});fs.writeFileSync(path.join(root,'error.txt'),e.stack);app.exit(1);});
