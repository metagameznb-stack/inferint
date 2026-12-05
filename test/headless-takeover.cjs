'use strict';
// Second real Electron process. It must obtain the profile lock through the
// production owner channel before the desktop opens the saved conversation.
const {app}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.env.INFERINT_HEADLESS_QA_ROOT;if(!root||!fs.existsSync(path.join(root,'data/lifecycle/headless-owner.json')))throw Error('Requires a running disposable headless smoke');
app.setName(require('../package.json').name);app.getAppPath=()=>path.resolve(__dirname,'..');app.disableHardwareAcceleration();
require('../src/lifecycle/service.cjs').LifecycleService.prototype.startMonitor=function(){};
const fail=e=>{fs.writeFileSync(path.join(root,'takeover-error.txt'),e.stack||String(e));app.exit(1);};process.on('uncaughtException',fail);process.on('unhandledRejection',fail);
require('electron').dialog.showErrorBox=(title,message)=>fail(Error(title+': '+message));
if(process.platform==='linux'){const desktop=require('../src/lifecycle/desktop.cjs'),create=desktop.createLifecycle;desktop.createLifecycle=options=>create({...options,background:true});}
app.on('browser-window-created',(_event,win)=>{win.webContents.on('did-finish-load',()=>{if(!win.webContents.getURL().endsWith('/renderer/index.html'))return;try{
 assert.equal(app.hasSingleInstanceLock(),true);assert.equal(win.isVisible(),false);const profile=path.join(root,'data'),policy=JSON.parse(fs.readFileSync(path.join(profile,'lifecycle/config.json'))),state=JSON.parse(fs.readFileSync(path.join(profile,'state.json')));
 assert.equal(policy.paused,false);assert.equal(policy.desktopHandoff,undefined);assert.ok(state.chats.some(c=>c.messages.some(m=>m.role==='assistant'&&m.content?.includes('HEADLESS_PORTAL_42'))));
 fs.writeFileSync(path.join(root,'desktop-takeover.json'),JSON.stringify({passed:true,separateRealProcess:true,profileLockOwned:true,originalConversationRetained:true,priorStartupGrantResumed:true,visibleWindow:false},null,2));setTimeout(()=>app.quit(),500);
 }catch(e){fail(e);}});});
process.argv.push('--web-ui-test');require('../src/main.cjs');setTimeout(()=>fail(Error('Desktop handoff timed out')),30000).unref();
