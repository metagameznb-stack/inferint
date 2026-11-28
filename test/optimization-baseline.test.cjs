'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const {Baseline,nativeRequest,WORKLOAD}=require('../src/optimization/baseline.cjs');
const {hash}=require('../src/observability/journal.cjs');
function fixture(t,{request,resolve,isBusy,budgetMs}={}){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-baseline-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));let acquired=0,released=0,calls=[];
 const target={base:'http://127.0.0.1:18099',model:'fixture'},identity=Object.fromEntries(['modelFingerprint','engineFingerprint','hardwareFingerprint','baselineHash','environmentFingerprint'].map(k=>[k,hash(k)]));
 const runner={...target,key:'never-persist-this-credential',kind:'llama.cpp',version:'b11960-test',context:4096,identity};
 const sample={tokens_evaluated:3,tokens_predicted:128,ttftMs:20,wallMs:1300,text:'An ordinary answer with enough useful detail.',timings:{predicted_per_second:100,cache_n:0}};
 const defaultRequest=async(c,route,body,signal)=>{calls.push({route,body});signal.throwIfAborted();if(route==='/apply-template')return{prompt:'synthetic private template'};if(route==='/tokenize')return{tokens:[1,2,3]};return {...sample,timings:{...sample.timings}};};
 const service=new Baseline({root,resolve:resolve|| (async()=>runner),request:request||defaultRequest,isBusy:isBusy||(()=>false),acquire:()=>{acquired++;return()=>{released++;};},...(budgetMs?{budgetMs}:{})});
 return {root,target,runner,sample,service,calls,acquired:()=>acquired,released:()=>released};
}
test('baseline runs one warm-up and six token-sized samples, stores metadata and cannot qualify suggestions',async t=>{
 const f=fixture(t);const started=f.service.start(f.target);assert.equal(started.accepted,true);const report=await f.service.pending;
 assert.equal(report.state,'completed');assert.equal(report.samples.length,6);assert.equal(f.calls.filter(c=>c.route==='/completion').length,7);assert.deepEqual(report.summary,{serverDecodeTokensPerSecond:100,ttftMs:20,clientTokensPerSecond:128/1.3});assert.equal(report.qualification,false);assert.equal(f.released(),1);
 const sent=f.calls.filter(c=>c.route==='/completion');assert.ok(sent.every(c=>Array.isArray(c.body.prompt)&&c.body.cache_prompt===false&&c.body.n_predict===128));
 assert.equal(f.service.journal.events({kind:'experiment.sample'}).length,0);assert.equal(f.service.journal.events({kind:'optimization.baseline.sample'}).length,6);
 const stored=f.service.journal.db(db=>JSON.stringify({events:db.prepare('SELECT record FROM events').all(),cursors:db.prepare('SELECT record FROM cursors').all()}));for(const value of [f.runner.key,'synthetic private template',f.sample.text,WORKLOAD.prompts[0]])assert.equal(stored.includes(value),false);
 const reopened=new Baseline({root:f.root});assert.equal(reopened.status(f.target).report.id,report.id);assert.equal(reopened.status(f.target).report.samples.length,6);
 const next=f.service.start(f.target),pending=f.service.pending;f.service.cancel(next.id);await pending;const old=f.service.journal.db(db=>JSON.parse(db.prepare('SELECT record FROM cursors WHERE id=?').get('baseline-report:'+report.id).record));assert.equal(old.state,'completed');assert.equal(old.samples.length,6);
});
test('baseline refuses remote or credential-bearing endpoints, overlapping jobs, busy starts and storage gaps',async t=>{
 const f=fixture(t);for(const base of ['https://example.com','http://user:pass@localhost:80','http://localhost:80/proxy','http://localhost:80?key=secret'])assert.throws(()=>f.service.start({...f.target,base}),/local endpoint/);
 f.service.start(f.target);assert.throws(()=>f.service.start(f.target),/idle model/);assert.throws(()=>f.service.assertAction('send'),/Cancel the baseline/);assert.throws(()=>f.service.assertAction('control-apply'),/Cancel the baseline/);assert.doesNotThrow(()=>f.service.assertAction('config-evaluate'));await f.service.pending;
 const busy=fixture(t,{isBusy:()=>true});assert.throws(()=>busy.service.start(busy.target),/idle model/);assert.equal(busy.acquired(),0);
 f.service.journal.failed(Error('disk full'));assert.throws(()=>f.service.start(f.target),/storage unavailable/);
});
test('missing or inconsistent counts, cache hits, truncation and loops cannot produce a completed baseline',async t=>{
 for(const change of [{tokens_predicted:12.5},{tokens_evaluated:2},{truncated:true},{timings:{predicted_per_second:100,cache_n:2}},{timings:{predicted_per_second:100}},{timings:{}},{text:('one two three four five six seven eight ').repeat(20)}]){
  let f;f=fixture(t,{request:async(c,route)=>route==='/apply-template'?{prompt:'x'}:route==='/tokenize'?{tokens:[1,2,3]}:{...f.sample,...change}});f.service.start(f.target);const r=await f.service.pending;assert.equal(r.state,'failed');assert.equal(r.code,'baseline_sample_unreliable');assert.equal(r.samples.length,0);assert.equal(f.released(),1);
 }
});
test('configuration drift and estimated tokenizer responses fail before a report can complete',async t=>{
 let f,calls=0;f=fixture(t,{resolve:async()=>++calls<3?f.runner:{...f.runner,identity:{...f.runner.identity,baselineHash:hash('changed')}}});f.service.start(f.target);assert.equal((await f.service.pending).code,'baseline_environment_changed');
 const small=fixture(t);small.runner.context=129;small.service.start(small.target);assert.equal((await small.service.pending).code,'baseline_prompt_does_not_fit');
});
test('cancel and shutdown abort pending requests, preserve partial reports and release the reservation',async t=>{
 for(const shutdown of [false,true]){
  let entered;const ready=new Promise(r=>entered=r),f=fixture(t,{request:async(c,route,body,signal)=>{entered();return new Promise((resolve,reject)=>{if(signal.aborted)return reject(signal.reason);signal.addEventListener('abort',()=>reject(signal.reason),{once:true});});}});
  const run=f.service.start(f.target),pending=f.service.pending;await ready;assert.throws(()=>f.service.cancel('wrong-run'),/not active/);if(shutdown)await f.service.close();else f.service.cancel(run.id);const r=await pending;assert.equal(r.state,'cancelled');assert.equal(f.service.active,null);assert.equal(f.released(),1);assert.equal(f.service.status(f.target).report.code,'baseline_cancelled');
 }
});
test('a bounded time budget and foreground activity invalidate the measurement',async t=>{
 let entered;const ready=new Promise(r=>entered=r),f=fixture(t,{budgetMs:40,request:async(c,route,body,signal)=>{entered();return new Promise((resolve,reject)=>{signal.addEventListener('abort',()=>reject(signal.reason),{once:true});});}});f.service.start(f.target);await ready;const keepAlive=setTimeout(()=>{},200);const r=await f.service.pending;clearTimeout(keepAlive);assert.equal(r.code,'baseline_time_budget_exceeded');assert.equal(f.released(),1);
 let busy=false,g;g=fixture(t,{isBusy:()=>busy,request:async()=>{busy=true;return{prompt:'x'};}});g.service.start(g.target);assert.equal((await g.service.pending).code,'baseline_foreground_activity');
});
test('native transport measures multi-token chunks, requires a terminal frame and rejects malformed streams',async t=>{
 const server=http.createServer((req,res)=>{req.resume();res.setHeader('Content-Type','text/event-stream');if(req.url==='/completion'){
  res.write('data: '+JSON.stringify({content:'multiple tokens together',stop:false})+'\n\n');setTimeout(()=>res.end('data: '+JSON.stringify({content:' and more',stop:true,tokens_evaluated:3,tokens_predicted:12,timings:{predicted_per_second:120}})+'\n\n'),15);
 }else res.end('data: broken\n\n');});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});
 const c={base:'http://127.0.0.1:'+server.address().port},r=await nativeRequest(c,'/completion',{},AbortSignal.timeout(2000));assert.equal(r.tokens_predicted,12);assert.ok(r.ttftMs>0);assert.ok(r.wallMs>=r.ttftMs);assert.equal(r.text,'multiple tokens together and more');
 for(const content of ['data: {"content":"x","stop":false}\n\n','data: invalid\n\n','data: {"error":"failure"}\n\n']){await assert.rejects(nativeRequest(c,'/completion',{},AbortSignal.timeout(2000),{fetchImpl:async()=>new Response(content,{headers:{'Content-Type':'text/event-stream'}})}),/baseline stream/);}
 await assert.rejects(nativeRequest(c,'/completion',{},AbortSignal.timeout(2000),{fetchImpl:async()=>new Response('{}',{headers:{'Content-Type':'application/json'}})}),/stream required/);
});
