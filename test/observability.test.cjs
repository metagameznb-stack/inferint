'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const {Journal,journal,within,clean}=require('../src/observability/journal.cjs'),{Collector,allocation}=require('../src/observability/collector.cjs');
function root(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-diagnostics-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
test('durable append survives another process, supports cursors, and detects damaged evidence',t=>{
 const dir=root(t),j=new Journal(dir),a=j.append('test.started',{value:1});assert.ok(a);
 const child=spawnSync(process.execPath,['-e',"require(process.argv[1]).journal(process.argv[2]).append('test.finished',{value:2})",path.resolve('src/observability/journal.cjs'),dir],{windowsHide:true,encoding:'utf8'});assert.equal(child.status,0,child.stderr);
 const rows=j.events({after:a.seq});assert.equal(rows.length,1);assert.equal(rows[0].kind,'test.finished');assert.equal(j.evidence([a.id])[0].detail.value,1);
 j.db(db=>db.prepare('UPDATE events SET record=? WHERE id=?').run('{}',a.id),{write:true});assert.throws(()=>j.evidence([a.id]),/unavailable/);assert.equal(j.health().healthy,false);
});
test('diagnostic metadata excludes credentials, prompts, tool arguments and free-form exception text',t=>{
 const dir=root(t),j=new Journal(dir),r=j.append('test.private',{apiKey:'TOP_SECRET',authorization:'Bearer TOP_SECRET',messages:[{content:'PRIVATE_PROMPT'}],query:'PRIVATE_QUERY',args:{token:'TOP_SECRET'},error:'REMOTE_ECHO_PRIVATE',output:12345678,tokens:[1234,5678],vector:[.1,.2],wallMs:12,promptTokens:42,model:'local-model',configuration:{kv_format:'f16'}});
 const serialized=JSON.stringify(j.evidence([r.id]));for(const secret of ['TOP_SECRET','PRIVATE_PROMPT','PRIVATE_QUERY','REMOTE_ECHO_PRIVATE'])assert.ok(!serialized.includes(secret));assert.ok(serialized.includes('"promptTokens":42'));assert.ok(serialized.includes('f16'));
 const detail=j.evidence([r.id])[0].detail;assert.equal(detail.output.omitted,true);assert.equal(detail.tokens.omitted,true);assert.equal(detail.vector.omitted,true);
});
test('capacity exhaustion preserves evidence and makes the storage gap persistent',t=>{
 const dir=root(t),j=new Journal(dir),r=j.append('test.preserved',{value:1});assert.ok(r);const tiny=new Journal(dir,{maxBytes:1});assert.equal(tiny.append('test.full'),null);assert.equal(new Journal(dir).health().healthy,false);assert.ok(fs.statSync(j.file).size>0);
});
test('model spans use real server usage and elapsed time without retaining model content',async t=>{
 const dir=root(t),{observedComplete}=require('../src/observability/model.cjs');let body;
 const complete=observedComplete(async(c,k,m,o)=>{body={c,k,m,o};o.onDelta({text:'PRIVATE_REPLY'});return {content:'PRIVATE_REPLY',usage:{prompt_tokens:17,completion_tokens:5},tool_calls:[]};});
 await within(dir,{chatId:'chat-1'},()=>complete({model:'fixture',kind:'llama.cpp',version:'b11960'},'TOP_SECRET',[{role:'user',content:'PRIVATE_PROMPT'}],{maxTokens:32}));
 const rows=journal(dir).events();assert.deepEqual(rows.map(r=>r.kind),['model.request.started','model.request.completed']);assert.equal(rows[1].detail.completionTokens,5);assert.equal(rows[1].detail.tokenCountSource,'server-usage');assert.ok(rows[1].detail.ttftMs>=0);assert.equal(rows[0].correlationId,rows[1].correlationId);assert.ok(!JSON.stringify(rows).includes('PRIVATE'));assert.equal(body.k,'TOP_SECRET');
});
test('failed/cancelled requests leave a durable failed span and never invent token counts',async t=>{
 const dir=root(t),{observedComplete}=require('../src/observability/model.cjs'),c=new AbortController();c.abort();
 await assert.rejects(within(dir,{chatId:'chat'},()=>observedComplete(async()=>{throw Error('PRIVATE_REMOTE_ERROR');})({model:'m'},'k',[],{signal:c.signal})),/PRIVATE_REMOTE_ERROR/);
 const rows=journal(dir).events();assert.equal(rows[1].kind,'model.request.failed');assert.equal(rows[1].detail.code,'cancelled');assert.ok(!JSON.stringify(rows).includes('PRIVATE_REMOTE_ERROR'));
});
test('timeout and output-loop aborts retain their diagnostic cause instead of appearing cancelled',async t=>{
 const dir=root(t),{observedComplete}=require('../src/observability/model.cjs');
 for(const [reason,code] of [[new DOMException('PRIVATE_DEADLINE','TimeoutError'),'timeout'],[Object.assign(Error('PRIVATE_LOOP'),{code:'OUTPUT_LOOP'}),'output_loop']]){
  const c=new AbortController();c.abort(reason);
  await assert.rejects(within(dir,{chatId:'chat'},()=>observedComplete(async()=>{throw Error('Transport aborted');})({model:'m'},'',[],{signal:c.signal})));
  assert.equal(journal(dir).events().at(-1).detail.code,code);
 }
 assert.ok(!JSON.stringify(journal(dir).events()).includes('PRIVATE_'));
});

test('engine allocation parsing is typed and arbitrary output never becomes retained content',t=>{
 const dir=root(t),c=new Collector(dir);assert.equal(allocation('llama_kv_cache: CUDA0 KV buffer size = 1024.50 MiB').bytes,1074266112);assert.equal(allocation('PRIVATE_PROMPT'),null);
 const stream=c.stream({profileId:'runner'},'stderr');stream.write(Buffer.from('llama_memory_recurrent: CUDA0 RS buffer size = 96.00 '));stream.write(Buffer.from('MiB\nPRIVATE_PROMPT Bearer SECRET\n'));stream.end();
 const rows=c.journal.events();assert.equal(rows[0].kind,'engine.allocation.reported');assert.equal(rows[0].confidence,'reported');assert.equal(rows[0].detail.bytes,96*1024**2);assert.equal(rows[1].kind,'engine.output.observed');assert.ok(!JSON.stringify(rows).includes('PRIVATE_PROMPT'));
});
test('detached engine log cursors resume after restart without duplicating complete lines',t=>{
 const dir=root(t),folder=path.join(dir,'runner-control');fs.mkdirSync(folder);const file=path.join(folder,'process-fixture.log');fs.writeFileSync(file,'llama_kv_cache: CUDA0 KV buffer size = 64.00 MiB\npartial');
 const c=new Collector(dir);c.controlLogs();assert.equal(c.journal.events().length,1);new Collector(dir).controlLogs();assert.equal(c.journal.events().length,1);
 fs.appendFileSync(file,' line\n');new Collector(dir).controlLogs();assert.equal(c.journal.events().length,2);
 fs.writeFileSync(file,'llama_kv_cache: CUDA0 KV buffer size = 32.00 MiB\n');new Collector(dir).controlLogs();assert.equal(c.journal.events({kind:'engine.allocation.reported'}).length,2);
});
test('an unchanged consumed engine log is skipped without re-reading, while appends still process',t=>{
 const dir=root(t),folder=path.join(dir,'runner-control');fs.mkdirSync(folder);
 const file=path.join(folder,'process-fixture.log');fs.writeFileSync(file,'llama_kv_cache: CUDA0 KV buffer size = 64.00 MiB\n');
 const c=new Collector(dir);c.controlLogs();assert.equal(c.journal.events().length,1);
 const cursor=c.journal.db(db=>{const row=db.prepare("SELECT record FROM cursors WHERE id LIKE 'engine-file:%'").get();return row&&row.record;});
 assert.ok(cursor,'a consumed log must leave a cursor recording the seen state');
 const seen=JSON.parse(cursor);assert.equal(seen.seenSize,fs.statSync(file).size);assert.equal(typeof seen.seenMtime,'number');
 const realOpen=fs.openSync;let logOpens=0;fs.openSync=function(target,...rest){if(String(target)===file)logOpens++;return realOpen.call(fs,target,...rest);};
 try{c.controlLogs();}finally{fs.openSync=realOpen;}
 assert.equal(logOpens,0,'an unchanged fully-consumed log must not be re-opened');
 assert.equal(c.journal.events().length,1,'a skipped file must not duplicate events');
 fs.appendFileSync(file,'llama_kv_cache: CUDA0 KV buffer size = 32.00 MiB\n');
 const realOpen2=fs.openSync;let reopened=0;fs.openSync=function(target,...rest){if(String(target)===file)reopened++;return realOpen2.call(fs,target,...rest);};
 try{c.controlLogs();}finally{fs.openSync=realOpen2;}
 assert.ok(reopened>0,'a changed log must be re-opened and processed');
 assert.equal(c.journal.events().length,2);
});
test('Store audit and already committed runtime events enter the same durable activity ledger',t=>{
 const dir=root(t),{Store}=require('../src/core.cjs'),{RuntimeStore}=require('../src/runtime/store.cjs'),store=new Store(dir);store.audit('fixture.action',{tokens:10});
 const runtime=new RuntimeStore({root:path.join(dir,'runtime')});runtime.event(null,'fixture.committed',{count:3});const c=new Collector(dir);c.runtime();c.runtime();
 assert.equal(c.journal.events({kind:'fixture.action'}).length,1);assert.equal(c.journal.events({kind:'runtime.fixture.committed'}).length,1);runtime.close();
});
test('embedding observations preserve the transport exactly and exclude token arrays, text and vectors',async t=>{
 const dir=root(t),{embeddingClass}=require('../src/observability/embeddings.cjs');let actual;
 class Original {constructor(profile){this.profile=profile;}async call(route,body,signal){actual={route,body,signal};return{data:[{embedding:[.1,.2]}]};}}
 const Wrapped=embeddingClass(Original,dir),p=new Wrapped({model:'embedding-fixture',modelArtifact:{sha256:'a'.repeat(64)},runtime:{sha256:'b'.repeat(64)}}),body={input:[[101,202,303]],privateText:'PRIVATE_TEXT'};
 const value=await p.call('/v1/embeddings',body);assert.equal(actual.body,body);assert.equal(actual.route,'/v1/embeddings');assert.deepEqual(value.data[0].embedding,[.1,.2]);
 const rows=journal(dir).events();assert.equal(rows[0].detail.inputTokens,3);assert.equal(rows[1].detail.vectorCount,1);assert.ok(!JSON.stringify(rows).includes('PRIVATE_TEXT'));assert.equal(rows[0].detail.input,undefined);assert.equal(rows[1].detail.data,undefined);assert.equal(rows[1].detail.embedding,undefined);
});
test('journal clean() strips absolute paths, traversal and credential-shaped tokens under whitelisted keys',()=>{
 const omitted=(v,k)=>{const r=clean(v,k||'model');return !!r&&r.omitted===true;};
 assert.ok(omitted('/home/zaibatsu/models/llama.Q4_K_M.gguf'));
 assert.ok(omitted('../../etc/passwd','channel'));
 assert.ok(omitted('C:\\Users\\Bob\\model.bin','name'));
 assert.ok(omitted('sk-proj-abc123def456','source'));
 assert.ok(omitted('ghp_xxxxxxxxxxxx9999','model'));
 assert.ok(omitted('AKIAIOSFODNN7EXAMPLE','name'));
 assert.ok(omitted('eyJhbGciOiAI.eyJzdWIiOm5vdCByZWFsbHk.bloop123456','engine'));
});
test('journal clean() keeps model identifiers and reduces base URLs to origin only',()=>{
 assert.equal(clean('Qwen/Qwen3-0.6B','model'),'Qwen/Qwen3-0.6B');
 assert.equal(clean('gemma4-e2b-q4','engine'),'gemma4-e2b-q4');
 assert.equal(clean('https://api.example.com/v1/chat/completions','base'),'https://api.example.com');
 assert.equal(clean('http://127.0.0.1:8084/v1','base'),'http://127.0.0.1:8084');
});
