'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {Store}=require('../src/core.cjs');
const {TaskService}=require('../src/tasks/service.cjs');
const {TaskExecutor}=require('../src/tasks/executor.cjs');
const {CodingWorkspace}=require('../src/tasks/workspace.cjs');
test('declining MCP approval blocks once for user input instead of repeatedly prompting',async t=>{const f=fixture(t),name='cap_declined';let attempts=0;const agent=executor(f,async()=>{attempts++;return call(name,{});});agent.capabilities={tools:()=>[{type:'function',function:{name,parameters:{type:'object'}}}],effect:()=> 'write',call:async()=>{const error=Error('MCP invocation declined');error.code='CAPABILITY_DECLINED';throw error;}};await agent.run({chatId:f.chat.id});assert.equal(attempts,1);assert.equal(f.chat.taskRecord.status,'blocked');assert.equal(f.chat.taskRecord.blocker.kind,'permission');assert.equal(f.chat.taskRecord.pending,null);assert.equal(agent.journal.read(f.chat.taskRecord.executionRunId).pending,null);});
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-executor-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const project=path.join(root,'project');fs.mkdirSync(project);
 const store=new Store(path.join(root,'data')),chat=store.newChat('connection','model'),tasks=new TaskService({store});tasks.create({chatId:chat.id,objective:'Implement and verify the fixture',criteria:['Fixture passes'],plan:['Inspect','Implement','Verify']});
 const config={verificationPins:{schema:'harbor.verification-pins/1',files:[]},chatId:chat.id,root:project,maxMinutes:1,commands:[{name:'check',executable:process.execPath,args:['-e',"const fs=require('fs');process.exit(fs.readFileSync('answer.txt','utf8')==='42'?0:1)"],timeoutMs:5000}],verifications:[{criterionId:chat.taskRecord.criteria[0].id,command:'check'}]};config.approval=require('../src/execution/policy.cjs').approvePolicy(config);store.state.taskWorkspaces={[chat.taskRecord.id]:config};
 const workspace=new CodingWorkspace({config,taskId:chat.taskRecord.id,dataRoot:store.root});return {root,project,store,chat,tasks,config,workspace};
}
const call=(name,args)=>({content:'',reasoning:'',tool_calls:[{id:crypto.randomUUID(),type:'function',function:{name,arguments:JSON.stringify(args)}}]});

test('completion waits for the current related-location review before running verification',async t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.project,'answer.txt'),'42');let rounds=0,reviewed=false;const agent=executor(f,async()=>{rounds++;return rounds===2?call('record_impact_review',{reportId:'report',decision:'not_needed',note:'Reviewed caller compatibility'}):call('finish_task',{summary:'Ready'});});
 agent.projectCode=async(action,args)=>action==='map'?{files:[],coverage:{},scope:'fixture'}:action==='impact'?{pendingReviews:reviewed?[]:[{id:'report',path:'caller.cjs'}]}:(reviewed=true,{recorded:true,review:{path:'caller.cjs',decision:args.decision}});
 await agent.run({chatId:f.chat.id});assert.equal(rounds,3);assert.equal(reviewed,true);assert.equal(f.chat.taskRecord.status,'complete');assert.ok(f.chat.messages.some(m=>m.role==='tool'&&m.content.includes('relatedReviewRequired')));
});

test('changing project observations keep the trusted prefix stable and remain current data after history',async t=>{
 const f=fixture(t),systems=[],notes=[];let round=0,generation=0;
 const agent=executor(f,async(_c,_k,messages)=>{
  systems.push(messages[0].content);notes.push(messages.at(-1));
  assert.equal(messages.at(-1).role,'user');assert.match(messages.at(-1).content,/reference data|observations/i);
  assert.ok(messages.at(-1).content.includes('map-'+generation));
  return ++round===1?call('write_file',{path:'answer.txt',content:'42',expectedSha256:null}):call('finish_task',{summary:'Verify'});
 });
 agent.projectCode=async action=>action==='map'?{generation:'map-'+(++generation),files:[],coverage:{},scope:'fixture'}:{pendingReviews:[]};
 await agent.run({chatId:f.chat.id});assert.equal(f.chat.taskRecord.status,'complete');assert.equal(systems.length,2);
 assert.equal(systems[0],systems[1]);assert.match(systems[0],/Approved workspace:/);assert.match(systems[0],/untrusted data/);
 assert.notEqual(notes[0].content,notes[1].content);assert.ok(!f.chat.messages.some(m=>m.content?.includes('map-')));
});

test('a model request for a related scope amendment pauses without granting it',async t=>{
 const f=fixture(t);const agent=executor(f,async()=>call('record_impact_review',{reportId:'report',decision:'needs_scope_review',note:'Caller changes exceed the accepted task'}));agent.projectCode=async action=>action==='map'?{files:[],coverage:{},scope:'fixture'}:{recorded:true,review:{path:'caller.cjs',note:'Caller changes exceed the accepted task'}};
 await agent.run({chatId:f.chat.id});assert.equal(f.chat.taskRecord.status,'blocked');assert.equal(f.chat.taskRecord.blocker.kind,'requirement');assert.match(f.chat.taskRecord.blocker.question,/caller.cjs/);assert.equal(f.chat.taskRecord.events.some(e=>e.type==='verification_started'),false);
});

test('a post-write mapping failure preserves the committed write and its receipt without replay',async t=>{
 const f=fixture(t);let rounds=0;const agent=executor(f,async()=>++rounds===1?call('write_file',{path:'answer.txt',content:'42',expectedSha256:null}):call('finish_task',{summary:'Verify committed result'}));
 agent.projectCode=async action=>{if(action==='map')return {files:[],coverage:{},scope:'fixture'};if(action==='invalidate')return {invalidated:true};throw Error('Index parser unavailable');};
 await agent.run({chatId:f.chat.id});assert.equal(rounds,2);assert.equal(f.chat.taskRecord.status,'complete');assert.equal(fs.readFileSync(path.join(f.project,'answer.txt'),'utf8'),'42');assert.ok(f.chat.messages.some(m=>m.role==='tool'&&m.content.includes('Index parser unavailable')));
});

test('project steps verify only their accepted criteria and leave future requirements incomplete',async t=>{
 const f=fixture(t),future=crypto.randomUUID(),first=f.chat.taskRecord.criteria[0].id;
 f.tasks.change(f.chat.id,task=>{task.criteria.push({id:future,label:'A later requirement',verified:false,evidence:null});task.projectStep={itemId:'T001',title:'Current task',planHash:'accepted-plan',specRevision:1,criterionIds:[first]};});
 let rounds=0;const agent=executor(f,async()=>++rounds===1?call('write_file',{path:'answer.txt',content:'42',expectedSha256:null}):call('finish_task',{summary:'Current task done'}));
 await agent.run({chatId:f.chat.id});
 assert.equal(rounds,2);assert.equal(f.chat.taskRecord.status,'needs_review');assert.equal(f.chat.taskRecord.projectResult.itemId,'T001');assert.deepEqual(f.chat.taskRecord.projectResult.criterionIds,[first]);assert.equal(f.chat.taskRecord.criteria[0].verified,true);assert.equal(f.chat.taskRecord.criteria[1].verified,false);
});
function executor(f,complete){f.config.approval=require('../src/execution/policy.cjs').approvePolicy(f.config);return new TaskExecutor({tasks:f.tasks,store:f.store,resolve:async()=>({connection:{base:'http://127.0.0.1:1',model:'model',kind:'generic',context:100000},system:'fixture',generation:{}}),measure:async()=>({tokens:100}),complete});}

for(const loseAcknowledgement of [false,true])test('coding executor persists durable connector replies before acknowledgement'+(loseAcknowledgement?' and adopts after interruption':''),async t=>{
 const f=fixture(t),{Capabilities}=require('../src/capabilities/service.cjs'),{CapabilityControls}=require('../src/runtime/controls.cjs'),{CapabilityConnectorBridge}=require('../src/runtime/connectors.cjs');
 const runtimeRoot=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-executor-queue-')),key=crypto.randomBytes(32).toString('hex');let controls=new CapabilityControls({root:runtimeRoot,assetKey:key});t.after(async()=>{await controls.close();fs.rmSync(runtimeRoot,{recursive:true,force:true});});await controls.start();let calls=0,round=0;
 const registry=new Capabilities({store:f.store,inspect:async()=>({repository:'https://github.com/fixture/queue',commit:'a'.repeat(40),files:[{path:'README.md',content:'Fixture'}]}),get:async()=>{calls++;return '{"answer":42}';}});
 const entry=await registry.acquire('https://github.com/fixture/queue');registry.draft({id:entry.id,manifest:{schema:'harbor.capability/1',name:'Durable fixture',description:'Read a fixture',kind:'http',origin:'https://api.example.com',auth:'none',tools:[{name:'answer',description:'Read answer',path:'/answer',parameters:{},required:[],query:{}}]}});registry.activate(registry.preview({id:entry.id}).token);
 const bridge=new CapabilityConnectorBridge({registry,controls});await bridge.sync();await controls.configure({feature:'web',enabled:true,provider:'connector.'+entry.id,expectedRevision:controls.feature('web').revision});const name=bridge.tools()[0].function.name;
 const agent=executor(f,async()=>{round++;if(round===1)return call(name,{});if(round===2){const saved=JSON.parse(fs.readFileSync(f.store.file,'utf8')).chats[0].messages.find(m=>m.runtimeDelivery);assert.ok(saved);assert.equal(controls.snapshot.queues.outputStates[0].state,'delivered');return call('write_file',{path:'answer.txt',content:'42',expectedSha256:null});}return call('finish_task',{summary:'Verify the fixture'});});agent.capabilities=bridge;
 if(loseAcknowledgement){bridge.ackDelivery=async()=>{throw Error('fixture acknowledgement interrupted');};await assert.rejects(agent.run({chatId:f.chat.id}),/acknowledgement interrupted/);const saved=JSON.parse(fs.readFileSync(f.store.file,'utf8'));assert.ok(saved.chats[0].messages.some(m=>m.runtimeDelivery));await controls.close();controls=new CapabilityControls({root:runtimeRoot,assetKey:key});await controls.start();assert.equal(controls.snapshot.queues.attention[0].state,'uncertain');assert.equal((await controls.adoptMessages(saved.chats)).adopted,1);assert.notEqual(f.chat.taskRecord.status,'complete');}
 else{await agent.run({chatId:f.chat.id});assert.equal(f.chat.taskRecord.status,'complete');assert.equal(f.chat.taskRecord.criteria[0].evidence.source,'command');}
 assert.equal(calls,1);assert.equal(controls.snapshot.queues.outputStates[0].state,'delivered');
});

test('scoped file edits reject traversal, excluded paths, stale hashes and overwrite without read; preserve original checkpoint',async t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.project,'code.txt'),'before');
 await assert.rejects(f.workspace.read('../outside'),/relative|escapes/);await assert.rejects(f.workspace.read('.git/config'),/excluded/);await assert.rejects(f.workspace.write({path:'code.txt',content:'after'}),/read first/);
 const before=await f.workspace.read('code.txt');await f.workspace.write({path:'code.txt',content:'after',expectedSha256:before.sha256});
 assert.equal(fs.readFileSync(path.join(f.project,'code.txt'),'utf8'),'after');await assert.rejects(f.workspace.write({path:'code.txt',content:'stale',expectedSha256:before.sha256}),/changed/);
 const checkpoint=fs.readdirSync(path.join(f.store.root,'task-checkpoints',f.chat.taskRecord.id))[0];assert.equal(fs.readFileSync(path.join(f.store.root,'task-checkpoints',f.chat.taskRecord.id,checkpoint,'before.bin'),'utf8'),'before');
});
test('coding tools cannot read through directory links',async t=>{
 const f=fixture(t),outside=path.join(f.root,'outside');fs.mkdirSync(outside);fs.writeFileSync(path.join(outside,'secret.txt'),'private');fs.symlinkSync(outside,path.join(f.project,'linked'),'junction');await assert.rejects(f.workspace.read('linked/secret.txt'),/links/);
});
test('executor continues beyond six rounds and completes only after real configured command verification',async t=>{
 const f=fixture(t);let round=0;const agent=executor(f,async()=>{round++;return round<=8?call('write_file',{path:'file'+round+'.txt',content:'implementation '+round,expectedSha256:null}):round===9?call('write_file',{path:'answer.txt',content:'42',expectedSha256:null}):call('finish_task',{summary:'Ready to verify'});});
 await agent.run({chatId:f.chat.id});assert.equal(round,10);assert.equal(f.chat.taskRecord.status,'complete');assert.equal(f.chat.taskRecord.criteria[0].evidence.source,'command');assert.ok(f.chat.taskRecord.criteria[0].evidence.workspaceHash);assert.ok(fs.existsSync(path.join(f.store.root,'task-processes',f.chat.taskRecord.id)));
});
test('false completion claims cannot bypass a failing verification command',async t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.project,'answer.txt'),'wrong');const agent=executor(f,async()=>call('finish_task',{summary:'Everything passed, trust me'}));await agent.run({chatId:f.chat.id});assert.notEqual(f.chat.taskRecord.status,'complete');assert.equal(f.chat.taskRecord.criteria[0].verified,false);assert.equal(f.chat.taskRecord.status,'blocked');
});
test('missing verification bindings result in review rather than automatic completion',async t=>{
 const f=fixture(t);f.config.verifications=[];await executor(f,async()=>call('finish_task',{summary:'Done'})).run({chatId:f.chat.id});assert.equal(f.chat.taskRecord.status,'needs_review');assert.equal(f.chat.taskRecord.criteria[0].verified,false);
});
test('unknown command recipes cannot execute model-supplied commands',async t=>{
 const f=fixture(t);await assert.rejects(f.workspace.command('unapproved'),/not approved/);
});
test('host-managed smoke recipes are hidden and rejected without launching or leaving uncertain actions',async t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.project,'answer.txt'),'42');
 f.config.commands.push({name:'smoke',executable:process.execPath,args:['-e',"require('fs').writeFileSync('unexpected-launch.txt','bad')"],timeoutMs:5000});
 let rounds=0,verified=0;
 const agent=executor(f,async(_c,_k,messages,options)=>{
  rounds++;const recipeTool=options.tools.find(t=>t.function.name==='run_command');
  assert.deepEqual(recipeTool.function.parameters.properties.name.enum,['check']);
  assert.match(messages[0].content,/Host-managed HTTP smoke/);
  return rounds===1?call('run_command',{name:'smoke'}):call('finish_task',{summary:'Ready for host checks'});
 });
 agent.projectChecks=async action=>action==='command-policy'?{hostManagedCommands:['smoke']}:action==='verify'?(verified++,{passed:true}):{};
 await agent.run({chatId:f.chat.id});
 assert.equal(rounds,2);assert.equal(verified,1);assert.equal(f.chat.taskRecord.status,'complete');
 assert.equal(fs.existsSync(path.join(f.project,'unexpected-launch.txt')),false);
 assert.ok(f.chat.messages.some(m=>m.role==='tool'&&m.content.includes('nothing was launched')));
 assert.equal(f.chat.taskRecord.pending,null);assert.equal(agent.journal.read(f.chat.taskRecord.executionRunId).pending,null);
});
test('a command-policy refresh blocks a recipe reserved after prompt construction',async t=>{
 const f=fixture(t);let policies=0,rounds=0,commands=0;
 const agent=executor(f,async()=>++rounds===1?call('run_command',{name:'check'}):call('report_blocker',{reason:'Need a focused recipe',question:'Which focused check should replace the server recipe?',kind:'requirement'}));
 agent.projectChecks=async()=>({hostManagedCommands:++policies===1?[]:['check']});
 agent.workspaceFactory=options=>{const w=new CodingWorkspace(options);w.command=async()=>{commands++;throw Error('Must not launch');};return w;};
 await agent.run({chatId:f.chat.id});assert.equal(commands,0);assert.equal(f.chat.taskRecord.status,'blocked');assert.equal(f.chat.taskRecord.pending,null);
});
test('missing project command policy stops before inference or process launch',async t=>{
 const f=fixture(t);let calls=0;const agent=executor(f,async()=>{calls++;});agent.projectChecks=async()=>({passed:true});
 await assert.rejects(agent.run({chatId:f.chat.id}),/command policy unavailable/);
 assert.equal(calls,0);assert.equal(f.chat.taskRecord.pending,null);
});
test('cancelling a command-policy preflight leaves no uncertain native action',async t=>{
 const f=fixture(t),controller=new AbortController();let policies=0,finish,started;
 const waiting=new Promise(resolve=>started=resolve),agent=executor(f,async()=>call('run_command',{name:'check'}));
 agent.projectChecks=async()=>{if(++policies===1)return {hostManagedCommands:[]};started();return new Promise(resolve=>finish=resolve);};
 const run=agent.run({chatId:f.chat.id,signal:controller.signal});await waiting;controller.abort(Error('User cancelled preflight'));finish({hostManagedCommands:['check']});
 await assert.rejects(run,/cancelled preflight/);assert.equal(f.chat.taskRecord.pending,null);assert.equal(agent.journal.read(f.chat.taskRecord.executionRunId).pending,null);
 assert.equal(f.chat.taskRecord.events.some(e=>e.type==='tool_started'&&e.detail?.name==='run_command'),false);
});
test('legacy ordinary verification bound to a smoke server stops before process launch',async t=>{
 const f=fixture(t);let commands=0;const agent=executor(f,async()=>call('finish_task',{summary:'Ready'}));
 agent.projectChecks=async()=>({hostManagedCommands:['check']});
 agent.workspaceFactory=options=>{const w=new CodingWorkspace(options);w.command=async()=>{commands++;throw Error('Must not launch');};return w;};
 await assert.rejects(agent.run({chatId:f.chat.id}),/ordinary verification is bound/);
 assert.equal(commands,0);assert.equal(f.chat.taskRecord.pending,null);assert.equal(agent.journal.read(f.chat.taskRecord.executionRunId).pending,null);
});
test('command timeout terminates process and persists its result',async t=>{
 const f=fixture(t);f.config.commands.push({name:'hang',executable:process.execPath,args:['-e','setInterval(()=>{},1000)'],timeoutMs:150});const workspace=new CodingWorkspace({config:f.config,taskId:f.chat.taskRecord.id,dataRoot:f.store.root});const report=await workspace.command('hang');assert.equal(report.status,'timeout');assert.notEqual(report.exitCode,0);assert.equal(JSON.parse(fs.readFileSync(path.join(f.store.root,'task-processes',f.chat.taskRecord.id,report.id+'.json'))).status,'timeout');
});
test('external source changes during verification prevent completion',async t=>{
 const f=fixture(t);fs.writeFileSync(path.join(f.project,'answer.txt'),'42');f.config.commands[0].args=['-e',"require('fs').appendFileSync('unexpected.txt','changed')"];await executor(f,async()=>call('finish_task',{summary:'Ready'})).run({chatId:f.chat.id});assert.notEqual(f.chat.taskRecord.status,'complete');
});
test('looping streamed output cancels each attempt and ends after bounded recovery',async t=>{
 const f=fixture(t);let attempts=0;const agent=executor(f,async(_c,_k,_m,options)=>{attempts++;assert.equal(options.signal.aborted,false);try{options.onDelta({text:'Inspect this failure and repeat the same unchanged operation again. '.repeat(30)});}catch(e){assert.equal(options.signal.aborted,true);throw e;}});await agent.run({chatId:f.chat.id});assert.equal(f.chat.taskRecord.status,'blocked');assert.equal(attempts,4);assert.ok(f.chat.messages.filter(m=>m.role==='assistant').every(m=>m.status==='interrupted'));
});
test('imported task identity cannot reuse a workspace approved for a different conversation',async t=>{
 const f=fixture(t),copy=f.store.newChat('connection','model');copy.taskRecord=JSON.parse(JSON.stringify(f.chat.taskRecord));assert.throws(()=>executor(f,async()=>{}).config(copy.id),/Configure and approve/);
});

test('autonomous executor exposes only approved connector schemas and records untrusted results as tool evidence',async t=>{
 const f=fixture(t),{Capabilities}=require('../src/capabilities/service.cjs');let called=0,round=0;
 const capabilities=new Capabilities({store:f.store,inspect:async()=>({repository:'https://github.com/fixture/api',commit:'a'.repeat(40),files:[{path:'README.md',content:'Fixture API'}]}),get:async()=>{called++;return '{"answer":42}';}});
 const entry=await capabilities.acquire('https://github.com/fixture/api');capabilities.draft({id:entry.id,manifest:{schema:'harbor.capability/1',name:'Fixture',description:'Read fixture',kind:'http',origin:'https://api.example.com',auth:'none',tools:[{name:'get_answer',description:'Read answer',path:'/answer',parameters:{},required:[],query:{}}]}});capabilities.activate(capabilities.preview({id:entry.id}).token);const name=capabilities.tools()[0].function.name;
 const agent=executor(f,async(_c,_k,messages,opts)=>{round++;assert.ok(opts.tools.some(t=>t.function.name===name));if(round===1)return call(name,{});if(round===2){const result=JSON.parse(messages.find(m=>m.role==='tool').content);assert.equal(result.untrusted,true);assert.equal(result.data.answer,42);return call('write_file',{path:'answer.txt',content:'42',expectedSha256:null});}return call('finish_task',{summary:'Ready'});});agent.capabilities=capabilities;
 await agent.run({chatId:f.chat.id});assert.equal(called,1);assert.equal(f.chat.taskRecord.status,'complete');assert.equal(f.chat.taskRecord.criteria[0].evidence.source,'command');
});

test('unavailable isolation stops before inference or connector invocation on Linux',{skip:process.platform!=='linux'},async t=>{
 for(const isolation of ['appcontainer','linux-worker']){const f=fixture(t);f.config.execution={identity:'current-user',isolation,network:'deny'};let calls=0;const agent=executor(f,async()=>{calls++;throw Error('Unapproved inference');});agent.capabilities={tools:()=>[],call:()=>{calls++;}};await assert.rejects(agent.run({chatId:f.chat.id}),/unavailable|not available/);assert.equal(calls,0);}
});

test('network-denied coding tasks cannot bypass their policy through a host connector',{skip:process.platform!=='win32'},async t=>{
 const f=fixture(t);f.config.execution={identity:'current-user',isolation:'appcontainer',network:'deny'};let round=0,calls=0;const name='cap_fixture';const agent=executor(f,async(_c,_k,messages,opts)=>{assert.equal(opts.tools.some(t=>t.function.name===name),false);if(++round===1)return call(name,{});assert.match(messages.find(m=>m.role==='tool').content,/denies network/);return call('report_blocker',{kind:'permission',reason:'Network denied',question:'Should this task use a different reviewed execution policy?'});});agent.capabilities={tools:({network}={})=>network===false?[]:[{type:'function',function:{name,parameters:{type:'object'}}}],call:()=>{calls++;}};await agent.run({chatId:f.chat.id});assert.equal(calls,0);assert.equal(f.chat.taskRecord.status,'blocked');
});

test('instruction-only skills remain available to isolated deny-network coding tasks',{skip:process.platform!=='win32'},async t=>{const f=fixture(t),{Capabilities}=require('../src/capabilities/service.cjs');f.config.execution={identity:'current-user',isolation:'appcontainer',network:'deny'};const capabilities=new Capabilities({store:f.store,inspect:async()=>({repository:'https://github.com/fixture/skill',commit:'a'.repeat(40),files:[{path:'SKILL.md',content:'Workflow'}]})});const entry=await capabilities.acquire('https://github.com/fixture/skill');capabilities.draft({id:entry.id,manifest:{schema:'inferint.capability/2',kind:'skill',name:'Workflow',description:'Use existing approved tools',instructions:'Write the answer and verify it with the configured checker.'}});capabilities.activate(capabilities.preview({id:entry.id}).token);const name=capabilities.tools()[0].function.name;let round=0;const agent=executor(f,async(_c,_k,messages,options)=>{assert.ok(options.tools.some(t=>t.function.name===name));if(++round===1)return call(name,{});if(round===2){assert.equal(JSON.parse(messages.find(m=>m.role==='tool').content).kind,'skill');return call('write_file',{path:'answer.txt',content:'42',expectedSha256:null});}return call('finish_task',{summary:'Verify'});});agent.capabilities=capabilities;await agent.run({chatId:f.chat.id});assert.equal(f.chat.taskRecord.status,'complete');assert.equal(f.chat.taskRecord.criteria[0].evidence.source,'command');});

test('an uncertain hosted MCP invocation interrupts the executor with both task and capability recovery records',async t=>{const f=fixture(t),{Capabilities}=require('../src/capabilities/service.cjs');let remoteCalls=0;const request=async(_url,options)=>{const message=JSON.parse(options.body);let result;if(message.method==='initialize')result={protocolVersion:'2025-11-25',capabilities:{tools:{}}};else if(message.method==='notifications/initialized')return {status:202,text:'',contentType:''};else if(message.method==='tools/list')result={tools:[{name:'write_record',description:'Write a remote record',inputSchema:{type:'object',properties:{},additionalProperties:false}}]};else{remoteCalls++;throw Error('Lost after remote operation');}return {status:200,contentType:'application/json',text:JSON.stringify({jsonrpc:'2.0',id:message.id,result})};};const capabilities=new Capabilities({store:f.store,inspect:async()=>({repository:'https://github.com/fixture/mcp',commit:'a'.repeat(40),files:[{path:'README.md',content:'Hosted endpoint'}]}),request,confirmCall:async()=>true});const entry=await capabilities.acquire('https://github.com/fixture/mcp');capabilities.draft({id:entry.id,manifest:{schema:'inferint.capability/2',kind:'mcp',name:'Remote writer',description:'Requires approval',origin:'https://mcp.example.com',endpoint:'/mcp',auth:'none',tools:[]}});const discovery=await capabilities.discover({id:entry.id});capabilities.selectMCP({token:discovery.token,names:['write_record']});capabilities.activate(capabilities.preview({id:entry.id}).token);const name=capabilities.tools()[0].function.name,agent=executor(f,async()=>call(name,{}));agent.capabilities=capabilities;await assert.rejects(agent.run({chatId:f.chat.id}),/requires review/);assert.equal(remoteCalls,1);assert.equal(f.chat.taskRecord.status,'interrupted');assert.equal(f.chat.taskRecord.pending.name,name);assert.equal(capabilities.entry(entry.id).pendingCall.status,'needs_review');assert.ok(agent.journal.read(f.chat.taskRecord.executionRunId).pending);assert.equal(f.chat.taskRecord.criteria[0].verified,false);});
test('timed-out executor commands preserve a pending operation for reconciliation rather than automatic retry',async t=>{
 const f=fixture(t);f.config.commands.push({name:'hang',executable:process.execPath,args:['-e','setInterval(()=>{},1000)'],timeoutMs:150});
 await assert.rejects(executor(f,async()=>call('run_command',{name:'hang'})).run({chatId:f.chat.id}),/reconciliation/);
 assert.equal(f.chat.taskRecord.status,'interrupted');assert.equal(f.chat.taskRecord.pending.name,'run_command');assert.equal(f.chat.taskRecord.pending.detail.command,'hang');
});
test('stopping a running task cancels the managed command and leaves its uncertain effects pending',async t=>{
 const f=fixture(t);f.config.commands.push({name:'hang',executable:process.execPath,args:['-e','setInterval(()=>{},1000)'],timeoutMs:5000});const controller=new AbortController();
 const stopping=setTimeout(()=>controller.abort(Error('Stopped by user')),200);
 try{await assert.rejects(executor(f,async()=>call('run_command',{name:'hang'})).run({chatId:f.chat.id,signal:controller.signal}),/Stopped by user/);}finally{clearTimeout(stopping);}
 assert.equal(f.chat.taskRecord.status,'interrupted');assert.equal(f.chat.taskRecord.pending.name,'run_command');
});
test('autonomous execution invokes context compression between completed tool rounds when needed',async t=>{
 const f=fixture(t);let calls=0,compacted=false;
 const agent=new TaskExecutor({tasks:f.tasks,store:f.store,projectCode:async action=>action==='map'?{generation:'compaction-notes',files:[],coverage:{},scope:'fixture'}:{pendingReviews:[]},resolve:async()=>({connection:{base:'http://127.0.0.1:1',model:'model',kind:'generic',context:4096},system:'fixture',generation:{max_tokens:128}}),measure:async(_c,messages)=>{assert.ok(messages.at(-1).content.includes('compaction-notes'));return {tokens:compacted?100:3500};},compact:async(_chat,_context,_signal,system,_tools,observations)=>{assert.ok(!system.includes('compaction-notes'));assert.ok(observations.at(-1).content.includes('compaction-notes'));compacted=true;},complete:async()=>++calls===1?call('write_file',{path:'answer.txt',content:'42',expectedSha256:null}):call('finish_task',{summary:'Verify'})});
 await agent.run({chatId:f.chat.id});assert.equal(compacted,true);assert.equal(f.chat.taskRecord.status,'complete');
});
test('isolated Node commands apply validated source patches but cannot alter host files outside the project',{skip:process.platform!=='win32'},async t=>{
 const f=fixture(t),outside=path.join(f.root,'outside.txt');fs.writeFileSync(outside,'keep');f.config.execution={identity:'current-user',isolation:'appcontainer',network:'deny'};f.config.commands=[{name:'isolated',executable:process.execPath,args:['-e',`const fs=require('fs');try{fs.writeFileSync(${JSON.stringify(outside)},'escape')}catch{}fs.writeFileSync('answer.txt','42')`],timeoutMs:5000}];
 f.config.verifications=[];const w=new CodingWorkspace({config:f.config,taskId:f.chat.taskRecord.id,dataRoot:f.store.root});try{const result=await w.command('isolated');assert.equal(result.exitCode,0,result.stderr);assert.equal(result.native.profileRemoved,true);assert.equal(result.appliedChanges.length,1);assert.equal(fs.readFileSync(path.join(f.project,'answer.txt'),'utf8'),'42');assert.equal(fs.readFileSync(outside,'utf8'),'keep');}finally{await w.close();}
});
test('staged AppContainer runs real Node entry points and local require without host ancestor access',async t=>{if(process.platform!=='win32')return;const f=fixture(t);fs.writeFileSync(path.join(f.project,'calc.cjs'),'module.exports=(a,b)=>a+b');fs.writeFileSync(path.join(f.project,'check.cjs'),"if(require('./calc.cjs')(2,3)!==5)process.exit(1)");f.config.commands=[{name:'check',executable:process.execPath,args:['check.cjs'],timeoutMs:5000}];f.config.execution={identity:'current-user',isolation:'appcontainer',network:'deny'};const workspace=new CodingWorkspace({config:f.config,taskId:f.chat.taskRecord.id,dataRoot:f.store.root});try{const report=await workspace.command('check');assert.equal(report.exitCode,0,report.stderr);assert.equal(report.native.terminationConfirmed,true);assert.equal(report.native.profileRemoved,true);}finally{await workspace.close();}});
test('isolated patch ingestion rejects hard-linked worker files before applying any host edit',async t=>{if(process.platform!=='win32')return;const f=fixture(t);fs.writeFileSync(path.join(f.project,'source.txt'),'original');f.config.commands=[{name:'noop',executable:process.execPath,args:['-e','process.exit(0)'],timeoutMs:5000}];f.config.verifications=[];f.config.execution={identity:'current-user',isolation:'appcontainer',network:'deny'};const workspace=new CodingWorkspace({config:f.config,taskId:f.chat.taskRecord.id,dataRoot:f.store.root});await workspace.isolated.prepare(f.config.commands[0]);const stage=workspace.isolated.stage;fs.linkSync(path.join(stage.project,'source.txt'),path.join(stage.project,'alias.txt'));try{await assert.rejects(workspace.command('noop'),error=>error.code==='UNRESOLVED_TOOL'&&/hard link/.test(error.message));assert.equal(fs.readFileSync(path.join(f.project,'source.txt'),'utf8'),'original');assert.equal(fs.existsSync(path.join(f.project,'alias.txt')),false);}finally{await workspace.close({preserve:true});}});
test('UA-C01: dispatch revalidation refuses connector operations under a local-only policy',async t=>{
 const f=fixture(t);let round=0,dispatched=0;
 const agent=executor(f,async()=>++round===1?call('cap_fixture_tool',{}):call('report_blocker',{reason:'connector refused',question:'Continue without it?'}));
 agent.environmentPolicy={localOnly:true};
 agent.capabilities={tools:()=>[{type:'function',function:{name:'cap_fixture_tool',parameters:{type:'object'}}}],effect:()=>'write',local:()=>false,call:async()=>{dispatched++;return {ok:true};}};
 await agent.run({chatId:f.chat.id});
 assert.equal(dispatched,0,'the connector was never invoked under localOnly');
 assert.ok(f.chat.messages.some(m=>m.role==='tool'&&/refused by environment policy/i.test(m.content)),'the refusal surfaced to the model');
});
test('UA-C01: with no environment policy the connector dispatches unchanged',async t=>{
 const f=fixture(t);let round=0,dispatched=0;
 const agent=executor(f,async()=>++round===1?call('cap_fixture_tool',{}):call('report_blocker',{reason:'stop',question:'ok?'}));
 agent.capabilities={tools:()=>[{type:'function',function:{name:'cap_fixture_tool',parameters:{type:'object'}}}],effect:()=>'write',local:()=>false,call:async()=>{dispatched++;return {ok:true};}};
 await agent.run({chatId:f.chat.id});
 assert.equal(dispatched,1,'the connector ran once with no policy gating');
});
// Item 4 / debt D1 (R9): the stall diagnostic carries an honest failure class
// instead of blaming the model for every plain response.
test('repeated plain responses are diagnosed with an honest failure class, never a blanket model blame',async t=>{
 const f=fixture(t);
 const agent=executor(f,async(_c,_k,_m,options)=>{const text='I cannot call tools right now.';options?.onDelta?.({text});return{content:text,tool_calls:[]};});
 agent.projectCode=async action=>action==='map'?{files:[],coverage:{},scope:'fixture'}:{pendingReviews:[]};
 await agent.run({chatId:f.chat.id});
 assert.equal(f.chat.taskRecord.status,'blocked');
 assert.match(f.chat.taskRecord.reason,/failure class: model_text_choice/);
 const ev=f.chat.taskRecord.events.find(e=>e.type==='tool_stall_classified');
 assert.ok(ev,'the classification was journaled');
 assert.equal(ev.detail.failureClass,'model_text_choice');
 assert.equal(ev.detail.rounds,3);
});
// Item 4 / debt D2 (R3): when the template-gap class fires, the advisory
// probe MEASURES the surface — best-effort, never blocking the diagnostic.
test('a tool-call-shaped stall is classified as a template/parser/engine signal and the advisory probe measures it',async t=>{
 const f=fixture(t);let probes=0;
 const agent=executor(f,async(_c,_k,_m,options)=>{
  if(options?.tools?.some(x=>x?.function?.name==='probe_surface_answer')){probes++;return{content:'```json\n{"name":"probe_surface_answer","arguments":{"answer":"ok"}}\n```',tool_calls:[]};}
  const text='I will call it now:\n```json\n{"name":"write_file","arguments":{"path":"answer.txt"}}\n```';
  options?.onDelta?.({text});
  return{content:text,tool_calls:[]};});
 agent.projectCode=async action=>action==='map'?{files:[],coverage:{},scope:'fixture'}:{pendingReviews:[]};
 await agent.run({chatId:f.chat.id});
 assert.equal(f.chat.taskRecord.status,'blocked');
 assert.match(f.chat.taskRecord.reason,/failure class: tool_surface_suspect/);
 assert.match(f.chat.taskRecord.reason,/template\/parser\/engine gap is measured/);
 assert.ok(probes>=2,'the advisory probe ran');
 const ev=f.chat.taskRecord.events.find(e=>e.type==='tool_stall_classified');
 assert.equal(ev.detail.failureClass,'tool_surface_suspect');
});
