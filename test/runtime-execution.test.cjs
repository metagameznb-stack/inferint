'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
const {Store} = require('../src/core.cjs'), {TaskService, hash} = require('../src/tasks/service.cjs');
const {CapabilityControls} = require('../src/runtime/controls.cjs'), {ExecutionBridge} = require('../src/runtime/execution-bridge.cjs');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const KEY = '6'.repeat(64);
async function fixture(t, {pause = false, commandPause = false, capability = false} = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-execution-')), project = path.join(root, 'project'); fs.mkdirSync(project);
  const store = new Store(path.join(root, 'data')), chat = store.newChat('fixture', 'fixture'), tasks = new TaskService({store});
  tasks.create({chatId: chat.id, objective: 'Write the fixture and verify it', criteria: ['The fixture passes its checker'], plan: ['Write', 'Verify']});
  const config = {chatId: chat.id, root: project, maxMinutes: 1, commands: [{name: 'check', executable: process.execPath, args: ['-e', "process.exit(require('fs').readFileSync('answer.txt','utf8')==='42'?0:1)"], timeoutMs: 5000}], verifications: [{criterionId: chat.taskRecord.criteria[0].id, command: 'check'}], verificationPins: {schema: 'harbor.verification-pins/1', files: []}};
  if(commandPause)config.commands.push({name:'hang',executable:process.execPath,args:['-e',"require('fs').writeFileSync('command-pid.txt',String(process.pid));setInterval(()=>{},1000)"],timeoutMs:10000});
  config.approval = require('../src/execution/policy.cjs').approvePolicy(config); store.state.taskWorkspaces = {[chat.taskRecord.id]: config}; store.save();
  let requests = 0, providerCalls = 0, acknowledgedDurable = false, capBridge = null, capName = null; const pending = [];
  const server = http.createServer((req, res) => {if(req.method!=='POST'){res.writeHead(404);res.end();return;}let body=''; req.on('data', d=>body+=d); req.on('end',()=>{
    const input = JSON.parse(body); requests++; assert.ok(input.tools.some(tool=>tool.function.name==='write_file'));
    if (pause) {pending.push(res); return;}
    const writing=requests===(capability?2:1),name=commandPause?'run_command':capability&&requests===1?capName:writing?'write_file':'finish_task',args=commandPause?{name:'hang'}:capability&&requests===1?{}:writing?{path:'answer.txt',content:'42',expectedSha256:null}:{summary:'Ready to verify'};
    res.writeHead(200,{'Content-Type':'text/event-stream'});res.end('data: '+JSON.stringify({choices:[{delta:{tool_calls:[{index:0,id:'call-'+requests,type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]})+'\n\ndata: [DONE]\n\n');
  });}); await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let controls = new CapabilityControls({root: path.join(store.root,'runtime'),assetKey:KEY}); await controls.start();
  if(capability){const {Capabilities}=require('../src/capabilities/service.cjs'),{CapabilityConnectorBridge}=require('../src/runtime/connectors.cjs');const registry=new Capabilities({store,inspect:async()=>({repository:'https://github.com/fixture/runtime',commit:'a'.repeat(40),files:[{path:'README.md',content:'Fixture'}]}),get:async()=>{providerCalls++;return '{"answer":42}';}});const entry=await registry.acquire('https://github.com/fixture/runtime');registry.draft({id:entry.id,manifest:{schema:'harbor.capability/1',name:'Runtime fixture',description:'Read fixture',kind:'http',origin:'https://api.example.com',auth:'none',tools:[{name:'answer',description:'Read answer',path:'/answer',parameters:{},required:[],query:{}}]}});registry.activate(registry.preview({id:entry.id}).token);capBridge=new CapabilityConnectorBridge({registry,controls});await capBridge.sync();await controls.configure({feature:'web',enabled:true,provider:'connector.'+entry.id,expectedRevision:controls.feature('web').revision});capName=capBridge.tools()[0].function.name;}
  const host = async ({method, config: scope, args, signal}) => {assert.equal(hash(scope),hash(config));if(method==='resolve')return {context:{connection:{base:'http://127.0.0.1:'+server.address().port,kind:'generic',model:'fixture',context:100000},key:'',system:'Fixture',generation:{},compression:{enabled:false}},capabilities:{tools:capBridge?.tools()||[],localNames:[],effects:capName?{[capName]:'read'}:{}}};if(method==='measure')return {tokens:100};if(method==='capabilityCall'){let delivery;const value=await capBridge.call(args.name,args.args,{signal,context:{chatId:chat.id,taskId:chat.taskRecord.id,callId:args.callId},onDelivery:r=>{delivery=r;}});return {value,delivery};}if(method==='capabilityAck'){const view=await controls.client.executionView(chat.id);assert.ok(view.value.chat.messages.some(message=>message.runtimeDelivery?.id===args.id));await capBridge.ackDelivery(args);acknowledgedDurable=true;return {acknowledged:true};}throw Error('Unexpected broker method');};
  const bridge = new ExecutionBridge({controls,store,host});
  t.after(async()=>{await controls.close(); for(const res of pending)res.destroy();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));fs.rmSync(root,{recursive:true,force:true});});
  return {root,project,store,chat,config,bridge,host,controls,get requests(){return requests;},get providerCalls(){return providerCalls;},get acknowledgedDurable(){return acknowledgedDurable;},replaceControls(value){controls=value;}};
}
async function wait(fn) {for(let i=0;i<300;i++){if(fn())return;await new Promise(resolve=>setTimeout(resolve,10));}throw Error('Fixture did not reach expected state');}

test('actual runtime owns coding generation, workspace writes and verified completion before handoff', async t=>{
  const f=await fixture(t);const result=await f.bridge.run(f.chat.id,{signal:new AbortController().signal});
  assert.equal(result.status,'complete');assert.notEqual(result.runtimePid,process.pid);assert.equal(f.requests,2);
  assert.equal(fs.readFileSync(path.join(f.project,'answer.txt'),'utf8'),'42');assert.equal(f.chat.taskRecord.criteria[0].evidence.source,'command');
  assert.equal(f.chat.taskRecord.events.find(event=>event.type==='runtime_owner').detail.pid,result.runtimePid);
  assert.equal(f.bridge.owns(f.chat.id),false);assert.equal((await f.controls.client.call('executionList')).at(0).owner,'host');
  const disk=new Store(f.store.root,{recoverWriting:false}).state;assert.equal(disk.chats[0].taskRecord.status,'complete');assert.equal(disk.chats[0].runtimeExecution.proof,f.chat.runtimeExecution.proof);assert.equal(disk.taskWorkspaces[f.chat.taskRecord.id].root,f.project);
});

test('actual runtime revalidates learned context over authenticated IPC before a local write',async t=>{
 const f=await fixture(t);let boundaries=0;
 f.bridge.host=async request=>{
  if(request.method==='learningBoundary'){boundaries++;if(f.requests>0)throw Error('Learning context changed before tool execution');return {valid:true};}
  const result=await f.host(request);if(request.method==='resolve')result.context.learningBound=true;return result;
 };
 await assert.rejects(f.bridge.run(f.chat.id,{signal:new AbortController().signal}),/Learning context changed/);
 assert.equal(f.requests,1);assert.equal(boundaries,2);assert.equal(fs.existsSync(path.join(f.project,'answer.txt')),false);assert.equal(f.chat.taskRecord.pending,null);
});

test('main-process stale writes cannot overwrite a live runtime-owned task', async t=>{
  const f=await fixture(t,{pause:true}),stop=new AbortController(),run=f.bridge.run(f.chat.id,{signal:stop.signal});await wait(()=>f.requests===1);
  f.chat.taskRecord.objective='Stale main-process overwrite';assert.throws(()=>f.store.save(),/owned by the runtime/);assert.notEqual(f.chat.taskRecord.objective,'Stale main-process overwrite');
  stop.abort();await assert.rejects(run,/stopped|abort/i);assert.notEqual(f.chat.taskRecord.status,'complete');assert.equal(f.bridge.owns(f.chat.id),false);
});

test('an external deadline remains a timeout across the protected runtime boundary', async t=>{
  const f=await fixture(t,{pause:true}),deadline=new AbortController(),run=f.bridge.run(f.chat.id,{signal:deadline.signal});
  const failed=assert.rejects(run,/time budget|timed out/i);await wait(()=>f.requests===1);
  deadline.abort(new DOMException('Fixture deadline','TimeoutError'));await failed;
  assert.equal(f.chat.taskRecord.status,'interrupted');assert.match(f.chat.taskRecord.reason,/time budget|timed out/i);
  assert.doesNotMatch(f.chat.taskRecord.reason,/by user/i);assert.equal(f.requests,1);assert.equal(f.bridge.owns(f.chat.id),false);
  assert.equal((await f.controls.client.call('executionList')).at(0).owner,'host');
  const saved=require('../src/storage/profile.cjs').read(f.store.file).chats[0];
  assert.equal(saved.taskRecord.status,'interrupted');assert.equal(saved.taskRecord.pending,null);
});

test('runtime loss preserves its authoritative checkpoint and recovery never calls the model again', async t=>{
  const f=await fixture(t,{pause:true}),run=f.bridge.run(f.chat.id,{signal:new AbortController().signal});const failed=assert.rejects(run,/Runtime|runtime/);await wait(()=>f.requests===1);
  await new Promise(resolve=>{f.controls.client.child.once('exit',resolve);f.controls.client.child.kill('SIGKILL');});await failed;
  const controls=new CapabilityControls({root:path.join(f.store.root,'runtime'),assetKey:KEY});f.replaceControls(controls);await controls.start();
  const legacy=new Store(f.store.root,{recoverWriting:false}),bridge=new ExecutionBridge({controls,store:legacy,host:f.host});await bridge.recover();
  assert.equal(legacy.state.chats[0].taskRecord.status,'interrupted');assert.equal(f.requests,1);assert.equal(bridge.owns(f.chat.id),false);
});

test('recovery detects divergent user edits and explicit restoration preserves an encrypted backup', async t=>{
  const f=await fixture(t,{pause:true}),run=f.bridge.run(f.chat.id,{signal:new AbortController().signal});const failed=assert.rejects(run,/Runtime|runtime/);await wait(()=>f.requests===1);
  await new Promise(resolve=>{f.controls.client.child.once('exit',resolve);f.controls.client.child.kill('SIGKILL');});await failed;
  const legacy=new Store(f.store.root,{recoverWriting:false});legacy.state.chats[0].taskRecord.objective='User changed this while the app was closed';legacy.save();
  const controls=new CapabilityControls({root:path.join(f.store.root,'runtime'),assetKey:KEY});f.replaceControls(controls);await controls.start();
  const bridge=new ExecutionBridge({controls,store:legacy,host:f.host});await bridge.recover();assert.equal(bridge.summary()[0].conflict,true);assert.match(legacy.state.chats[0].taskRecord.objective,/User changed/);
  const chat=legacy.state.chats[0],config=legacy.state.taskWorkspaces[chat.taskRecord.id],expected=require('../src/runtime/execution-state.cjs').fingerprint(chat,config);
  await assert.rejects(bridge.restore(chat.id,'stale'),/changed during recovery/);const restored=await bridge.restore(chat.id,expected);assert.ok(restored.backupAssetId);assert.equal(bridge.owns(chat.id),false);assert.equal(f.requests,1);
  const first=await controls.client.call('assetRead',{id:restored.backupAssetId,ownerId:'execution-recovery',audienceId:'local-owner',sequence:0});assert.match(Buffer.from(first.data,'base64').toString(),/User changed/);
});

test('execution checkpoints reject stale writers and forged projection receipts', async t=>{
  const f=await fixture(t);await f.controls.close();
  const runtime=new RuntimeStore({root:path.join(f.store.root,'runtime'),assetKey:KEY});try{
  const meta=runtime.executions.acquire({chat:f.chat,config:f.config,expectedRevision:0}),value=runtime.executions.read(f.chat.id).value;
  assert.throws(()=>runtime.executions.write(f.chat.id,'old-epoch',meta.revision,value,'running'),/stale/);
  assert.throws(()=>runtime.executions.mirrorAck({chatId:f.chat.id,epoch:meta.epoch,revision:1,digest:meta.digest,proof:'0'.repeat(64)}),/receipt/);
  const view=runtime.executions.openView(f.chat.id);assert.throws(()=>runtime.executions.release({chatId:f.chat.id,epoch:meta.epoch,revision:1,digest:meta.digest,proof:view.proof}),/final durable projection/);
  value.chat.taskRecord.pending={callId:'old-call',name:'run_command',effect:'write',action:'a'.repeat(64)};value.chat.taskRecord.executionRunId=require('node:crypto').randomUUID();
  runtime.executions.write(f.chat.id,meta.epoch,meta.revision,value,'stopped');const finished=runtime.executions.openView(f.chat.id),receipt={chatId:f.chat.id,epoch:meta.epoch,revision:finished.meta.revision,digest:finished.meta.digest,proof:finished.proof};runtime.executions.mirrorAck(receipt);runtime.executions.release(receipt);value.chat.taskRecord.pending=null;
  assert.throws(()=>runtime.executions.acquire({...value,expectedRevision:finished.meta.revision}),/Reconcile the previous/);
  }finally{runtime.close();}
});

test('runtime-owned coding keeps connector delivery behind its durable encrypted checkpoint',async t=>{
  const f=await fixture(t,{capability:true});await f.bridge.run(f.chat.id,{signal:new AbortController().signal});assert.equal(f.chat.taskRecord.status,'complete');assert.equal(f.providerCalls,1);assert.equal(f.requests,3);assert.equal(f.acknowledgedDurable,true);assert.ok(f.controls.snapshot.queues.outputStates.some(row=>row.state==='delivered'));
});

test('killing the runtime terminates its supervised command and preserves unresolved work',async t=>{
  const f=await fixture(t,{commandPause:true}),run=f.bridge.run(f.chat.id,{signal:new AbortController().signal}),failed=assert.rejects(run,/Runtime|runtime/);
  await wait(()=>fs.existsSync(path.join(f.project,'command-pid.txt')));const pid=Number(fs.readFileSync(path.join(f.project,'command-pid.txt'),'utf8'));
  await new Promise(resolve=>{f.controls.client.child.once('exit',resolve);f.controls.client.child.kill('SIGKILL');});await failed;
  await wait(()=>{try{process.kill(pid,0);return false;}catch{return true;}});
  const controls=new CapabilityControls({root:path.join(f.store.root,'runtime'),assetKey:KEY});f.replaceControls(controls);await controls.start();const legacy=new Store(f.store.root,{recoverWriting:false}),bridge=new ExecutionBridge({controls,store:legacy,host:f.host});await bridge.recover();
  assert.equal(legacy.state.chats[0].taskRecord.pending.name,'run_command');assert.equal(legacy.state.chats[0].taskRecord.status,'interrupted');assert.equal(f.requests,1);
});

test('missing checkpoint keys preserve ownership and expose recovery instead of overwriting state',async t=>{
  const f=await fixture(t,{pause:true}),run=f.bridge.run(f.chat.id,{signal:new AbortController().signal}),failed=assert.rejects(run,/Runtime|runtime/);await wait(()=>f.requests===1);await new Promise(resolve=>{f.controls.client.child.once('exit',resolve);f.controls.client.child.kill('SIGKILL');});await failed;
  const controls=new CapabilityControls({root:path.join(f.store.root,'runtime'),assetKey:'9'.repeat(64)});f.replaceControls(controls);await controls.start();const legacy=new Store(f.store.root,{recoverWriting:false}),before=JSON.stringify(legacy.state.chats[0]),bridge=new ExecutionBridge({controls,store:legacy,host:f.host});await bridge.recover();assert.equal(bridge.owns(f.chat.id),true);assert.match(bridge.summary()[0].reason,/key|storage/);assert.equal(JSON.stringify(legacy.state.chats[0]),before);assert.equal(f.requests,1);
});

test('v2 queue migration keeps a checked backup and preserves opaque accepted bodies',t=>{
  const {DatabaseSync}=require('node:sqlite'),crypto=require('node:crypto'),directory=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-execution-v2-'));t.after(()=>fs.rmSync(directory,{recursive:true,force:true}));
  const db=new DatabaseSync(path.join(directory,'runtime.sqlite'));db.exec(fs.readFileSync(path.join(__dirname,'fixtures/runtime-v1.sql'),'utf8'));db.exec(fs.readFileSync(path.join(__dirname,'fixtures/runtime-v2-queue.sql'),'utf8'));const id=crypto.randomUUID();db.prepare('INSERT INTO jobs(id,source_key,feature,provider,revision,digest,effect,state,created,updated) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id,'accepted-v2','web','legacy.strata','old-revision','a'.repeat(64),'send','queued',1000,1000);db.prepare('INSERT INTO queue_inbox(job_id,route_hash,body) VALUES (?,?,?)').run(id,'b'.repeat(64),'opaque-v2-encrypted-body');db.close();
  const runtime=new RuntimeStore({root:directory,assetKey:KEY});try{assert.equal(runtime.db.prepare('PRAGMA user_version').get().user_version,9);assert.equal(runtime.db.prepare('SELECT body FROM queue_inbox WHERE job_id=?').get(id).body,'opaque-v2-encrypted-body');const backups=fs.readdirSync(directory).filter(name=>name.startsWith('runtime.pre-execution-v2-'));assert.equal(backups.length,1);const previous=new DatabaseSync(path.join(directory,backups[0]),{readOnly:true});try{assert.equal(previous.prepare('PRAGMA user_version').get().user_version,2);assert.equal(previous.prepare('PRAGMA quick_check').get().quick_check,'ok');}finally{previous.close();}}finally{runtime.close();}
});

test('large checkpoint views remain stable while revisions advance and stale receipts cannot release ownership',async t=>{
  const f=await fixture(t);await f.controls.close();const runtime=new RuntimeStore({root:path.join(f.store.root,'runtime'),assetKey:KEY});try{
    f.chat.messages.push({id:require('node:crypto').randomUUID(),role:'user',content:'private-history '.repeat(10000),status:'complete'});
    const first=runtime.executions.acquire({chat:f.chat,config:f.config,expectedRevision:0}),view=runtime.executions.openView(f.chat.id),value=runtime.executions.read(f.chat.id).value;value.chat.taskRecord.reason='Changed runtime state';const latest=runtime.executions.write(f.chat.id,first.epoch,first.revision,value,'stopped');
    const chunks=[];for(let offset=0;offset<view.bytes;){const part=Buffer.from(runtime.executions.chunk({ticket:view.ticket,offset}).data,'base64');chunks.push(part);offset+=part.length;}const old=JSON.parse(Buffer.concat(chunks).toString());assert.notEqual(old.chat.taskRecord.reason,value.chat.taskRecord.reason);
    const receipt={chatId:f.chat.id,epoch:first.epoch,revision:first.revision,digest:first.digest,proof:view.proof};runtime.executions.mirrorAck(receipt);assert.throws(()=>runtime.executions.release(receipt),/final durable projection/);assert.equal(runtime.executions.row(f.chat.id).revision,latest.revision);assert.equal(runtime.db.prepare('SELECT owner FROM execution_sessions').get().owner,'runtime');
  }finally{runtime.close();}
});

test('a stale host checkpoint cannot reset cumulative runtime task budgets',async t=>{
  const f=await fixture(t);await f.bridge.run(f.chat.id,{signal:new AbortController().signal});const before=f.requests;f.chat.taskRecord.status='planned';f.chat.taskRecord.usage.rounds=0;f.store.save();await assert.rejects(f.bridge.run(f.chat.id,{signal:new AbortController().signal}),/reset task budgets/);assert.equal(f.requests,before);
});

test('loss of broker heartbeat stops execution and retains a recoverable checkpoint',async t=>{
  const f=await fixture(t,{pause:true}),run=f.bridge.run(f.chat.id,{signal:new AbortController().signal}),failed=assert.rejects(run,/runtime|Runtime|broker/i);await wait(()=>f.requests===1);
  clearInterval(f.controls.client.brokerTimer);await failed;assert.equal(f.requests,1);
  const controls=new CapabilityControls({root:path.join(f.store.root,'runtime'),assetKey:KEY});f.replaceControls(controls);await controls.start();const legacy=new Store(f.store.root,{recoverWriting:false}),bridge=new ExecutionBridge({controls,store:legacy,host:f.host});await bridge.recover();assert.equal(legacy.state.chats[0].taskRecord.status,'interrupted');assert.equal(f.requests,1);
});
