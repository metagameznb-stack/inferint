'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {ReviewScheduler,KEY,RETRY_MS}=require('../src/optimization/review-scheduler.cjs');
const {reviewWork}=require('../src/optimization/review-work.cjs');
function fixture(t,{work=async()=>({evaluated:1}),busy=false,processAlive=()=>true}={}) {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-review-schedule-'));let now=Date.UTC(2026,10,17),isBusy=busy;const timers=[];
 const options={root,work,isBusy:()=>isBusy,now:()=>now,processAlive,setTimer:(fn,ms)=>{const timer={fn,ms,unref(){}};timers.push(timer);return timer;},clearTimer:t=>{t.cleared=true;}};
 const scheduler=new ReviewScheduler(options);t.after(async()=>{await scheduler.close();fs.rmSync(root,{recursive:true,force:true});});return{root,scheduler,options,timers,advance:n=>{now+=n;},busy:v=>{isBusy=v;}};
}
test('default 15-minute recurrence persists last/next runs and does not replay a backlog',async t=>{
 let runs=0;const f=fixture(t,{work:async()=>({evaluated:++runs})});assert.equal(f.scheduler.status().policy.intervalMinutes,15);await f.scheduler.tick();assert.equal(runs,1);assert.equal(f.scheduler.status().lastRun.state,'completed');await f.scheduler.tick();assert.equal(runs,1);
 f.advance(86400000);await f.scheduler.tick();assert.equal(runs,2);assert.equal(f.scheduler.status().nextDueAt-f.scheduler.now(),15*60000);assert.equal(f.scheduler.status().history.filter(r=>r.kind.endsWith('completed')).length,2);
});
test('active model use defers a due review without consuming it, then runs when idle',async t=>{
 let runs=0;const f=fixture(t,{busy:true,work:async()=>{runs++;return {};}});await f.scheduler.tick();assert.equal(runs,0);assert.equal(f.scheduler.status().phase,'waiting-idle');assert.equal(f.scheduler.status().history[0].code,'model_busy');
 f.busy(false);f.advance(RETRY_MS);await f.scheduler.tick();assert.equal(runs,1);
});
test('overlapping ticks and a second owner cannot overlap one durable review',async t=>{
 let release,runs=0;const f=fixture(t,{work:()=>{runs++;return new Promise(r=>{release=r;});}}),first=f.scheduler.tick(),same=f.scheduler.tick();assert.equal(first,same);const other=new ReviewScheduler(f.options);await other.tick();assert.equal(runs,1);release({evaluated:1});await first;await other.close();assert.equal(f.scheduler.status().active,null);
});
test('a dead owner is recorded interrupted and one catch-up run recovers persisted progress',async t=>{
 let cursor;const f=fixture(t,{processAlive:()=>false,work:async ctx=>{cursor=ctx.targetCursor;return {};}});
 f.scheduler.journal.batch(({db})=>{const s=JSON.parse(db.prepare('SELECT record FROM cursors WHERE id=?').get(KEY).record);s.active={id:'old-run',owner:'old-owner',pid:99999,leaseUntil:f.scheduler.now()+999999,startedAt:f.scheduler.now()-100};s.targetCursor=8;db.prepare('UPDATE cursors SET record=? WHERE id=?').run(JSON.stringify(s),KEY);});
 await f.scheduler.tick();assert.equal(cursor,8);assert.ok(f.scheduler.status().history.some(r=>r.kind.endsWith('interrupted')));assert.equal(f.scheduler.status().lastRun.state,'completed');
});
test('policy revisions prevent lost edits and disabled schedules do not run',async t=>{
 let runs=0;const f=fixture(t,{work:async()=>{runs++;return {};}}),s=f.scheduler.status();const changed=f.scheduler.configure({expectedRevision:s.revision,policy:{enabled:false,intervalMinutes:30,stageValidated:false}});assert.equal(changed.phase,'disabled');
 assert.throws(()=>f.scheduler.configure({expectedRevision:s.revision,policy:{enabled:true}}),/changed/);assert.equal(f.scheduler.journal.health().healthy,true);await f.scheduler.tick();assert.equal(runs,0);assert.throws(()=>f.scheduler.requestRun(),/Enable/);
});
test('configuration changes and shutdown cancel work while preserving the enabled preference',async t=>{
 const f=fixture(t,{work:ctx=>new Promise(resolve=>ctx.signal.addEventListener('abort',()=>resolve({evaluated:0}),{once:true}))}),pending=f.scheduler.tick(),s=f.scheduler.status();f.scheduler.configure({expectedRevision:s.revision,policy:{enabled:true,intervalMinutes:20,stageValidated:false}});await pending;assert.equal(f.scheduler.status().lastRun.state,'cancelled');assert.equal(f.scheduler.status().policy.intervalMinutes,20);
 f.advance(20*60000);const again=f.scheduler.tick();await f.scheduler.close();await again;assert.equal(f.scheduler.status().lastRun.state,'cancelled');assert.equal(f.scheduler.status().policy.enabled,true);
});
test('failures are durable and storage gaps prevent a job from claiming execution',async t=>{
 const f=fixture(t,{work:async()=>{throw Error('PRIVATE_FAILURE');}});await f.scheduler.tick();assert.equal(f.scheduler.status().lastRun.state,'failed');assert.ok(!JSON.stringify(f.scheduler.journal.events()).includes('PRIVATE_FAILURE'));
 f.scheduler.journal.failed(Error('disk full'));assert.equal(f.scheduler.status().phase,'blocked-storage');const result=await f.scheduler.tick();assert.equal(result.phase,'blocked-storage');
});
test('Run now is explicit and periodic timers are stopped on close',async t=>{
 let runs=0;const f=fixture(t,{work:async()=>{runs++;return {};}});f.scheduler.start();await f.scheduler.pending;const accepted=f.scheduler.requestRun();assert.equal(accepted.accepted,true);await f.scheduler.pending;assert.equal(runs,2);await f.scheduler.close();assert.ok(f.timers.every(t=>t.cleared));
});
test('review work rotates bounded targets and forwards review-only policy without engine actions',async()=>{
 const evaluated=[],progress=[];let forwarded;const signal=new AbortController().signal,targets=Array.from({length:12},(_,n)=>({base:'http://127.0.0.1:1234',model:'model-'+n}));
 const work=reviewWork({collector:{poll:async()=>{}},resources:{evaluate:async p=>evaluated.push(p.model)},suggestions:{refresh:async o=>{forwarded=o;}},getControl:()=>({binding:()=>null}),getTargets:()=>targets});
 const result=await work({signal,policy:{stageValidated:false},targetCursor:8,checkpoint:n=>progress.push(n)});assert.equal(result.evaluated,8);assert.deepEqual(evaluated,['model-8','model-9','model-10','model-11','model-0','model-1','model-2','model-3']);assert.equal(progress.at(-1),4);assert.equal(forwarded.stageValidated,false);
});
test('a conversation starting mid-review stops further probes and suggestion staging',async()=>{
 let busy=false,refreshes=0;const work=reviewWork({collector:{poll:async()=>{}},resources:{evaluate:async()=>{busy=true;}},suggestions:{refresh:async()=>{refreshes++;}},getControl:()=>({binding:()=>null}),getTargets:()=>[{base:'http://127.0.0.1:1',model:'m'}],isBusy:()=>busy});
 await assert.rejects(work({signal:new AbortController().signal,policy:{stageValidated:true},targetCursor:0,checkpoint:()=>{}}),e=>e.code==='REVIEW_DEFERRED');assert.equal(refreshes,0);
});
test('an expired owner cannot overwrite a newer run after its lease is recovered',async t=>{
 let release;const f=fixture(t,{work:async ctx=>{await new Promise(r=>{release=r;});ctx.assertCurrent();return {evaluated:9};}}),pending=f.scheduler.tick();
 f.advance(180001);const other=new ReviewScheduler({...f.options,work:async()=>({evaluated:2})});await other.tick();const completed=other.status().lastRun.id;release();const old=await pending;assert.equal(old.finished,false);assert.equal(other.status().lastRun.id,completed);assert.equal(other.status().lastRun.metrics.evaluated,2);await other.close();
});
test('scope checks notice policy revocation by another owner before staging work',async t=>{
 let release;const f=fixture(t,{work:async ctx=>{await new Promise(r=>{release=r;});ctx.assertCurrent();return {};}}),pending=f.scheduler.tick(),other=new ReviewScheduler(f.options),s=other.status();other.configure({expectedRevision:s.revision,policy:{enabled:false,intervalMinutes:15,stageValidated:false}});release();await pending;assert.equal(f.scheduler.status().lastRun.state,'cancelled');assert.equal(f.scheduler.status().policy.enabled,false);await other.close();
});
test('known resource violations remove a target from background model corroboration',async()=>{
 let targets;const work=reviewWork({collector:{poll:async()=>{}},resources:{evaluate:async()=>({constraints:{feasibility:'infeasible'}})},suggestions:{refresh:async()=>{}},modelReviewer:{run:async o=>{targets=o.targets;return {reviewed:0};}},getControl:()=>({binding:()=>null}),getTargets:()=>[{base:'http://127.0.0.1:1',model:'m'}]});await work({signal:new AbortController().signal,policy:{modelReview:true,stageValidated:false},targetCursor:0,checkpoint:()=>{}});assert.deepEqual(targets,[]);
});
test('revoking source authority cancels the active job without disabling its recurrence',async t=>{
 const f=fixture(t,{work:ctx=>new Promise(resolve=>ctx.signal.addEventListener('abort',()=>resolve({}),{once:true}))}),task=f.scheduler.tick();f.scheduler.cancel();await task;assert.equal(f.scheduler.status().lastRun.state,'cancelled');assert.equal(f.scheduler.status().policy.enabled,true);
});
