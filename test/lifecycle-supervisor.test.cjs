'use strict';
// Disposable model-free app. No startup registration, logoff, or reboot occurs.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process');
const {LifecycleService}=require('../src/lifecycle/service.cjs'),{atomic}=require('../src/core.cjs');
async function wait(fn,diagnostic=()=>'',seconds=16){for(let i=0;i<seconds*10;i++){const value=fn();if(value)return value;await new Promise(r=>setTimeout(r,100));}throw Error('Disposable watchdog did not settle: '+diagnostic());}
const exited=child=>child.exitCode!==null||child.signalCode!==null;
test('native watchdog holds locked storage without relaunch, excludes duplicate monitors and survives a monitor restart',{timeout:60000},async t=>{
 if(!['win32','linux'].includes(process.platform))return;
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-monitor-')),children=[];fs.mkdirSync(path.join(root,'src'));
 fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({main:'src/main.cjs'}));
 fs.writeFileSync(path.join(root,'src/main.cjs'),`const fs=require('fs'),path=require('path'),root=process.env.INFERINT_DATA_DIR;function beat(){const file=path.join(root,'lifecycle/heartbeat.json'),temp=file+'.'+process.pid+'.tmp';try{fs.writeFileSync(temp,JSON.stringify({pid:process.pid,dataRoot:root,at:Date.now(),processStarted:Math.round((Date.now()-process.uptime()*1000)/1000),protectedStorageReady:false}));fs.renameSync(temp,file);}catch(e){process.stderr.write(e.stack+'\\n');}}beat();setInterval(beat,300);`);
 const service=new LifecycleService({store:{root,state:{profiles:[]},audit(){}},app:{getPath:()=>process.execPath,getAppPath:()=>root},runTask:async()=>{},launch(){}});
 await service.apply(service.prepare({enabled:true,startAtLogin:false}).token);
 const launch=(exe,args,env=process.env)=>{const child=spawn(exe,args,{windowsHide:true,env,stdio:['ignore','ignore','pipe']});child.diagnostic='';child.stderr.on('data',d=>child.diagnostic+=d);children.push(child);return child;};
 const diagnostic=()=>JSON.stringify({status:service.status().monitor,children:children.map(c=>({pid:c.pid,exit:c.exitCode,signal:c.signalCode,stderr:c.diagnostic}))});
 t.after(async()=>{atomic(service.file,{...service.policy(),enabled:false});for(const child of children)if(!exited(child))child.kill();await wait(()=>children.every(exited),diagnostic,5);fs.rmSync(root,{recursive:true,force:true});});
 const app=launch(process.execPath,[root],{...process.env,INFERINT_DATA_DIR:root});await wait(()=>{try{return JSON.parse(fs.readFileSync(path.join(service.root,'heartbeat.json'))).pid===app.pid;}catch{return false;}},diagnostic);
 const monitor=launch(service.supervisor,['--config',service.file]);await wait(()=>service.status().monitor?.state==='waiting_for_unlock',diagnostic);assert.equal(service.status().monitor.supervisorPid,monitor.pid);
 const second=launch(service.supervisor,['--config',service.file]);await wait(()=>exited(second),diagnostic);assert.equal(second.exitCode,0);assert.equal(service.status().monitor.supervisorPid,monitor.pid);
 const initial=service.status().monitor.launches;await new Promise(r=>setTimeout(r,2200));assert.equal(service.status().monitor.launches,initial,diagnostic());assert.equal(app.exitCode,null,diagnostic());
 monitor.kill();await wait(()=>exited(monitor),diagnostic);assert.equal(app.exitCode,null,diagnostic());
 const replacement=launch(service.supervisor,['--config',service.file]);await wait(()=>service.status().monitor?.supervisorPid===replacement.pid&&service.status().monitor.state==='waiting_for_unlock',diagnostic);assert.equal(app.exitCode,null,diagnostic());
});
test('native supervisor launches the approved background process without a graphical session',{timeout:30000},async t=>{
 if(!['win32','linux'].includes(process.platform))return;
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-background-launch-'));fs.mkdirSync(path.join(root,'src'));fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({main:'src/main.cjs'}));
 fs.writeFileSync(path.join(root,'src/main.cjs'),`const fs=require('fs'),path=require('path'),root=process.env.INFERINT_DATA_DIR;fs.writeFileSync(path.join(root,'started.json'),JSON.stringify({pid:process.pid,headless:process.argv.includes('--inferint-headless-core'),display:!!process.env.DISPLAY||!!process.env.WAYLAND_DISPLAY}));setInterval(()=>{},1000);`);
 atomic(path.join(root,'remote/portal.json'),{schema:'inferint.portal/2',access:'full-chat',enabled:true,id:require('crypto').randomUUID(),port:65530,origin:'https://fixture.ts.net:8443',salt:'a'.repeat(32),passwordHash:'b'.repeat(64),targets:[{connectionId:require('crypto').randomUUID(),model:'fixture'}]});
 let monitor,pid;const service=new LifecycleService({store:{root,state:{profiles:[]},audit(){}},app:{getPath:()=>process.execPath,getAppPath:()=>root},runTask:async()=>{},launch(){}});
 t.after(async()=>{atomic(service.file,{...service.policy(),enabled:false});if(pid)try{process.kill(pid);}catch{}if(monitor&&!exited(monitor))monitor.kill();if(monitor)await wait(()=>exited(monitor));fs.rmSync(root,{recursive:true,force:true});});
 await service.apply(service.prepare({enabled:true,startAtLogin:false,launchMode:'headless'}).token);fs.unlinkSync(path.join(service.root,'heartbeat.json'));
 monitor=spawn(service.supervisor,['--config',service.file],{stdio:'ignore',windowsHide:true});await wait(()=>fs.existsSync(path.join(root,'started.json')));
 const started=JSON.parse(fs.readFileSync(path.join(root,'started.json')));pid=started.pid;assert.equal(started.headless,true);if(process.platform==='linux')assert.equal(started.display,false);assert.notEqual(pid,process.pid);
});
test('native core crash retries persist across monitor loss, exhaust and require explicit resume',{timeout:60000},async t=>{
 if(!['win32','linux'].includes(process.platform))return;
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-core-faults-')),children=[];fs.mkdirSync(path.join(root,'src'));fs.writeFileSync(path.join(root,'package.json'),JSON.stringify({main:'src/main.cjs'}));
 fs.writeFileSync(path.join(root,'src/main.cjs'),`const fs=require('fs'),path=require('path'),root=process.env.INFERINT_DATA_DIR;function beat(){const target=path.join(root,'lifecycle/heartbeat.json'),temp=target+'.'+process.pid+'.tmp';try{fs.writeFileSync(temp,JSON.stringify({pid:process.pid,dataRoot:root,at:Date.now(),processStarted:Math.round((Date.now()-process.uptime()*1000)/1000),protectedStorageReady:true}));fs.renameSync(temp,target);}catch{}}beat();fs.appendFileSync(path.join(root,'starts'),process.pid+'\\n');setInterval(beat,300);`);
 atomic(path.join(root,'remote/portal.json'),{schema:'inferint.portal/2',access:'full-chat',enabled:true,id:require('crypto').randomUUID(),port:65530,origin:'https://fixture.ts.net:8443',salt:'a'.repeat(32),passwordHash:'b'.repeat(64),targets:[{connectionId:require('crypto').randomUUID(),model:'fixture'}]});
 const service=new LifecycleService({store:{root,state:{profiles:[]},audit(){}},app:{getPath:()=>process.execPath,getAppPath:()=>root},runTask:async()=>{},launch(){}});
 const starts=()=>{try{return fs.readFileSync(path.join(root,'starts'),'utf8').trim().split('\n').map(Number);}catch{return [];}};
 const kill=pid=>{try{process.kill(pid);}catch{}};
 const launch=()=>{const c=spawn(service.supervisor,['--config',service.file],{stdio:'ignore',windowsHide:true});children.push(c);return c;};
 t.after(async()=>{atomic(service.file,{...service.policy(),enabled:false});starts().forEach(kill);children.forEach(c=>{if(!exited(c))c.kill();});await wait(()=>children.every(exited),()=>'',5);fs.rmSync(root,{recursive:true,force:true});});
 await service.apply(service.prepare({enabled:true,startAtLogin:false,launchMode:'headless'}).token);fs.unlinkSync(path.join(service.root,'heartbeat.json'));
 const monitor=launch();await wait(()=>starts().length===1);kill(starts()[0]);await wait(()=>starts().length===2);
 monitor.kill();await wait(()=>exited(monitor));const replacement=launch();await wait(()=>service.status().monitor?.supervisorPid===replacement.pid);
 kill(starts()[1]);await wait(()=>starts().length===3);kill(starts()[2]);await wait(()=>service.status().monitor?.state==='needs_review');assert.equal(service.status().monitor.launches,3);
 service.resume();fs.unlinkSync(path.join(service.root,'heartbeat.json'));await wait(()=>starts().length===4);service.pause();kill(starts()[3]);await wait(()=>service.status().monitor?.state==='paused');await new Promise(r=>setTimeout(r,2200));assert.equal(starts().length,4);
});
