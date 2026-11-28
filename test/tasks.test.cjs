'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Store}=require('../src/core.cjs');
const {TaskService,hash}=require('../src/tasks/service.cjs');
const {OutputGuard}=require('../src/tasks/output-guard.cjs');
function fixture(t,limits={}){const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-task-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const store=new Store(root),chat=store.newChat('connection','model');let busy=false;const service=new TaskService({store,busy:()=>busy});service.create({chatId:chat.id,objective:'Fix the reported defect',constraints:['Preserve user files'],criteria:['Regression test passes'],plan:['Inspect failure','Fix and verify'],limits});return {root,store,chat,service,setBusy:value=>busy=value};}
function observe(f,{args={},result='same',error=null,name='inspect',effect='read'}={}){const callId=crypto.randomUUID();const allowed=f.service.beforeTool(f.chat.id,{callId,name,args,effect});if(allowed)f.service.afterTool(f.chat.id,{callId,result,error});return allowed;}

test('durable objective, constraints, plan and acceptance evidence survive restart; active work becomes interrupted',t=>{
 const f=fixture(t);f.service.begin(f.chat.id);f.service.round(f.chat.id);observe(f,{result:'diagnostic'});
 const store=new Store(f.root),service=new TaskService({store});const task=service.record(f.chat.id);
 assert.equal(task.status,'interrupted');assert.equal(task.objective,'Fix the reported defect');assert.equal(task.progress.evidence.length,1);assert.equal(task.usage.rounds,1);
});
test('same semantic argument objects hash identically and novel arguments with unchanged results earn no progress',t=>{
 assert.equal(hash({b:2,a:1}),hash({a:1,b:2}));const f=fixture(t);f.service.begin(f.chat.id);
 observe(f,{args:{query:1},result:'unchanged'});observe(f,{args:{query:2},result:'unchanged'});assert.equal(f.chat.taskRecord.progress.evidence.length,1);assert.equal(f.chat.taskRecord.progress.noProgress,1);
});
test('repeated tool results trigger host recovery and another identical action is blocked before execution',t=>{
 const f=fixture(t);f.service.begin(f.chat.id);for(let i=0;i<3;i++)assert.equal(observe(f),true);
 assert.equal(f.chat.taskRecord.status,'recovering');assert.equal(observe(f),false);assert.equal(f.chat.taskRecord.status,'blocked');assert.equal(f.chat.taskRecord.usage.actions,3);
});
test('same failure with changing arguments triggers bounded recovery and a new successful diagnostic can recover',t=>{
 const f=fixture(t);f.service.begin(f.chat.id);for(let i=0;i<3;i++)observe(f,{args:{attempt:i},error:'Permission denied',result:null});
 assert.equal(f.chat.taskRecord.status,'recovering');assert.ok(f.service.guidance(f.chat.id));observe(f,{name:'inspect_permissions',result:'Missing write permission'});
 assert.equal(f.chat.taskRecord.status,'active');assert.equal(f.chat.taskRecord.usage.recoveries,1);
});
test('alternating cycles are detected without counting ordinary changed observations as a loop',t=>{
 const f=fixture(t);f.service.begin(f.chat.id);for(let i=0;i<6;i++)observe(f,{name:i%2?'B':'A',result:i%2?'B':'A'});
 assert.equal(f.chat.taskRecord.status,'recovering');assert.match(f.chat.taskRecord.reason,/alternating/);
});
test('polling alone does not prove progress or trigger a repeated-output diagnosis',t=>{
 const f=fixture(t);f.service.begin(f.chat.id);for(let i=0;i<20;i++)observe(f,{effect:'poll',result:'running'});
 assert.equal(f.chat.taskRecord.status,'active');assert.equal(f.chat.taskRecord.progress.evidence.length,0);assert.equal(f.chat.taskRecord.usage.actions,20);
});
test('round and action budgets are enforced in host code and usage is not reset by recovery review',t=>{
 const f=fixture(t,{maxRounds:1});f.service.begin(f.chat.id);assert.equal(f.service.round(f.chat.id),true);assert.equal(f.service.round(f.chat.id),false);
 assert.equal(f.chat.taskRecord.status,'blocked');assert.throws(()=>f.service.resume({chatId:f.chat.id,approach:'Try again'}),/budget/);
});
test('model completion proposals cannot complete tasks; user verification is required and writes invalidate it',t=>{
 const f=fixture(t);f.service.begin(f.chat.id);f.service.proposed(f.chat.id);assert.equal(f.chat.taskRecord.status,'needs_review');assert.throws(()=>f.service.complete(f.chat.id),/verify/);
 f.service.verify({chatId:f.chat.id,criterionId:f.chat.taskRecord.criteria[0].id,note:'Ran the regression test: pass'});
 f.service.begin(f.chat.id);observe(f,{effect:'write',result:'new file'});assert.equal(f.chat.taskRecord.criteria[0].verified,false);
 f.service.proposed(f.chat.id);f.service.verify({chatId:f.chat.id,criterionId:f.chat.taskRecord.criteria[0].id,note:'Retested after final change'});f.service.complete(f.chat.id);assert.equal(f.chat.taskRecord.status,'complete');
});
test('restart with an in-flight write requires explicit outcome reconciliation before any retry',t=>{
 const f=fixture(t);f.service.begin(f.chat.id);f.service.beforeTool(f.chat.id,{callId:'write-1',name:'create_file',args:{path:'x'},effect:'write'});
 const store=new Store(f.root),service=new TaskService({store});assert.equal(service.record(f.chat.id).status,'interrupted');assert.throws(()=>service.resume({chatId:f.chat.id,approach:'Inspect the output'}),/Reconcile/);
 service.resume({chatId:f.chat.id,approach:'Confirmed file exists; verify contents next',reconciliation:'completed'});assert.equal(service.record(f.chat.id).pending,null);assert.equal(service.record(f.chat.id).usage.actions,1);
});
test('failed persistence rolls task mutation back and busy UI cannot change verification',t=>{
 const f=fixture(t),before=JSON.stringify(f.chat.taskRecord);f.store.save=()=>{throw Error('disk full');};assert.throws(()=>f.service.begin(f.chat.id),/disk full/);assert.equal(JSON.stringify(f.chat.taskRecord),before);
 f.setBusy(true);assert.throws(()=>f.service.verify({chatId:f.chat.id,criterionId:'x',note:'Checked'}),/active response/);
});
test('untracked conversations retain normal chat behavior',t=>{
 const f=fixture(t),chat=f.store.newChat('connection','model');assert.equal(f.service.beforeTool(chat.id,{callId:'x'}),true);assert.equal(f.service.instructions(chat.id),'');assert.doesNotThrow(()=>f.service.proposed(chat.id));
});
test('recovery attempts have a cumulative budget and new evidence does not reset it',t=>{
 const f=fixture(t,{maxRecoveries:1,repeatLimit:2});f.service.begin(f.chat.id);
 observe(f,{error:'failure',result:null});observe(f,{error:'failure',result:null});assert.equal(f.chat.taskRecord.status,'recovering');
 observe(f,{name:'diagnostic',result:'new evidence'});assert.equal(f.chat.taskRecord.status,'active');
 observe(f,{error:'failure',result:null});observe(f,{error:'failure',result:null});assert.equal(f.chat.taskRecord.status,'blocked');assert.match(f.chat.taskRecord.reason,/Recovery budget exhausted/);
});
test('task checkpoints travel in session bundles but restored verification and execution authority are cleared',async t=>{
 const f=fixture(t);f.store.state.connections=[{id:'connection',kind:'generic',base:'http://127.0.0.1:1234',models:[{id:'model'}]}];
 f.service.verify({chatId:f.chat.id,criterionId:f.chat.taskRecord.criteria[0].id,note:'Verified in original workspace'});f.service.complete(f.chat.id);
 const {SessionService}=require('../src/sessions/service.cjs'),{BundleService}=require('../src/sessions/bundle.cjs');
 const sessions=new SessionService({store:f.store,resolve:async()=>({connection:f.store.state.connections[0],system:'fixture',tools:[]})}),bundles=new BundleService(sessions),file=path.join(f.root,'task.inferint-session');
 await bundles.export({chatId:f.chat.id,file});const restored=await bundles.import({file,connectionId:'connection'}),task=sessions.chat(restored.chatId).taskRecord;
 assert.equal(task.objective,f.chat.taskRecord.objective);assert.equal(task.status,'interrupted');assert.equal(task.criteria[0].verified,false);assert.equal(task.criteria[0].evidence,null);assert.equal(f.chat.taskRecord.status,'complete');
});
test('stream guard detects sustained exact prose cycles across arbitrary delta boundaries',()=>{
 const guard=new OutputGuard(),phrase='Inspect the current failure and then try the identical operation again. ';let loop=null;
 const stream=phrase.repeat(30);for(let i=0;i<stream.length;i+=7){loop=guard.observe('answer',stream.slice(i,i+7));if(loop)break;}
 assert.equal(loop?.kind,'repeated_output');assert.equal(loop.channel,'answer');assert.ok(loop.received<stream.length);
});
test('stream guard inspects reasoning separately and tolerates common repetitive code and numeric tables',()=>{
 const guard=new OutputGuard();assert.equal(guard.observe('answer','0, 0, 0,\n'.repeat(300)),null);assert.equal(guard.observe('reasoning','}\n'.repeat(2000)),null);
 const phrase='I should inspect this issue before deciding which action to take. ';assert.ok(new OutputGuard().observe('reasoning',phrase.repeat(40)));
 const ordinary=new OutputGuard();for(let i=0;i<100;i++)assert.equal(ordinary.observe('answer',`const result${i} = await inspectItem(${i});\n`),null);
});
