'use strict';
// Opt-in QA only: no permanent unit, startup registration, login or reboot.
if(process.env.INFERINT_P3_LIFECYCLE_CHECK!=='1'||process.platform!=='linux'||process.getuid()===0)throw Error('Use an unelevated Linux account and explicitly enable INFERINT_P3_LIFECYCLE_CHECK=1');
const fs=require('fs'),os=require('os'),path=require('path'),cp=require('child_process'),assert=require('assert/strict');
const {LifecycleService}=require('../../src/lifecycle/service.cjs');
const {atomic}=require('../../src/core.cjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-p3-fault-')),unit='inferint-p3-fault-'+require('crypto').randomUUID()+'.service';
const systemctl=(...args)=>cp.execFileSync('/usr/bin/systemctl',['--user',...args],{encoding:'utf8',timeout:15000});
async function wait(fn){for(let n=0;n<200;n++){const value=fn();if(value)return value;await new Promise(r=>setTimeout(r,100));}throw Error('Transient watchdog did not settle');}
let service;
(async()=>{try{
 const state=cp.spawnSync('/usr/bin/systemctl',['--user','is-active','graphical-session.target'],{encoding:'utf8'});assert.notEqual(state.stdout.trim(),'active','This fixture only runs without a desktop session');
 fs.mkdirSync(path.join(root,'src'));fs.writeFileSync(path.join(root,'src/main.cjs'),'// no application is launched by this fixture\n');
 service=new LifecycleService({store:{root,state:{profiles:[]},audit(){}},app:{getPath:()=>process.execPath,getAppPath:()=>root},launch(){}});
 await service.apply(service.prepare({enabled:true,startAtLogin:false}).token);
 // prepare/apply runs inside the real app. Here the Node controller is only a
 // fixture, so remove its synthetic app heartbeat before testing session wait.
 fs.unlinkSync(path.join(service.root,'heartbeat.json'));
 cp.execFileSync('/usr/bin/systemd-run',['--user','--quiet','--collect','--unit='+unit,'--property=Restart=on-failure','--property=RestartSec=1s','--property=KillMode=process',service.supervisor,'--config',service.file],{timeout:15000});
 await wait(()=>service.status().monitor?.state==='waiting_for_session');const first=service.status().monitor;assert.equal(first.launches,0);
 process.kill(first.supervisorPid,'SIGKILL');
 await wait(()=>{const s=service.status().monitor;return s?.state==='waiting_for_session'&&s.supervisorPid!==first.supervisorPid;});const second=service.status().monitor;assert.equal(second.launches,0);
 service.pause();await wait(()=>service.status().monitor?.state==='paused');atomic(service.file,{...service.policy(),enabled:false});await wait(()=>service.status().monitor?.state==='disabled');
 const result={passed:true,transientSystemdMonitorRestart:true,waitingWithoutConsumingAppRetries:true,pauseAndDisableObserved:true,productionStartupRegistrationChanged:false,actualBootOrLoginTest:false};
 fs.mkdirSync(path.join(process.cwd(),'.cache/parity-p3'),{recursive:true});fs.writeFileSync(path.join(process.cwd(),'.cache/parity-p3/linux-monitor-fault.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
}finally{if(service)atomic(service.file,{...service.policy(),enabled:false});const stop=cp.spawnSync('/usr/bin/systemctl',['--user','stop',unit],{stdio:'ignore',timeout:15000});if(stop.status!==0){const state=systemctl('show',unit,'--property=LoadState','--value').trim();if(state!=='not-found')throw Error('Inspect temporary watchdog cleanup: '+unit);}fs.rmSync(root,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
