'use strict';
const {app,BrowserWindow}=require('electron'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=process.env.INFERINT_EXECUTION_APP_DIR,node=process.env.INFERINT_TEST_NODE;
if(!root||fs.existsSync(root)||!node)throw Error('Choose a fresh INFERINT_EXECUTION_APP_DIR and INFERINT_TEST_NODE');
fs.mkdirSync(root,{recursive:true});process.env.INFERINT_DATA_DIR=path.join(root,'data');
let requests=0,closeAttempted=false;
const fail=e=>{fs.writeFileSync(path.join(root,'error.txt'),e.stack||String(e));app.exit(1);};process.on('uncaughtException',fail);process.on('unhandledRejection',fail);
const server=http.createServer((req,res)=>{let body='';req.on('data',d=>body+=d);req.on('end',()=>{
 if(req.url!=='/v1/chat/completions'){res.writeHead(404);return res.end('{}');}
 try{
  const input=JSON.parse(body);assert.ok(input.tools.some(tool=>tool.function.name==='write_file'));requests++;
  if(requests===1){const win=BrowserWindow.getAllWindows()[0];assert.ok(win);win.close();assert.equal(win.isDestroyed(),false);closeAttempted=true;}
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  if(requests===1)res.write('data: '+JSON.stringify({choices:[{delta:{content:'I am done.'}}]})+'\n\n');
  else {const name=requests<=10?'write_file':'finish_task',args=requests<10?{path:'part'+requests+'.txt',content:'implementation '+requests,expectedSha256:null}:requests===10?{path:'answer.txt',content:'42',expectedSha256:null}:{summary:'Run the approved check'};res.write('data: '+JSON.stringify({choices:[{delta:{tool_calls:[{index:0,id:'runtime-call-'+requests,type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]})+'\n\n');}
  res.end('data: [DONE]\n\n');
 }catch(e){res.destroy();fail(e);}
});});
server.listen(0,'127.0.0.1',()=>{
 try{
  const {Store}=require('../src/core.cjs'),{TaskService}=require('../src/tasks/service.cjs');const project=path.join(root,'project');fs.mkdirSync(project);
  const store=new Store(process.env.INFERINT_DATA_DIR);store.state.advancedMode=true;store.state.executionBackground=true;store.state.connections=[{id:'fixture',base:'http://127.0.0.1:'+server.address().port,kind:'generic',models:[{id:'fixture'}],context:100000}];
  const chat=store.newChat('fixture','fixture'),tasks=new TaskService({store});tasks.create({chatId:chat.id,objective:'Create answer.txt containing 42',criteria:['Approved check passes'],plan:['Implement','Verify']});
  const config={chatId:chat.id,root:project,maxMinutes:1,commands:[{name:'check',executable:node,args:['-e',"process.exit(require('fs').readFileSync('answer.txt','utf8')==='42'?0:1)"],timeoutMs:5000}],verifications:[{criterionId:chat.taskRecord.criteria[0].id,command:'check'}]};config.verificationPins=require('../src/execution/verification-integrity.cjs').pinVerification(config);config.approval=require('../src/execution/policy.cjs').approvePolicy(config);store.state.taskWorkspaces={[chat.taskRecord.id]:config};store.save();
  app.on('will-quit',()=>{try{const report=JSON.parse(fs.readFileSync(path.join(store.root,'self-test.json'),'utf8')),saved=JSON.parse(fs.readFileSync(store.file,'utf8')),owner=saved.chats[0].taskRecord.events.find(e=>e.type==='runtime_owner');assert.equal(report.autonomous.status,'complete');assert.deepEqual(report.renderErrors,[]);assert.equal(requests,11);assert.equal(closeAttempted,true);assert.ok(owner);assert.equal(owner.detail.pid,report.capabilityRuntime.processId);assert.notEqual(owner.detail.pid,process.pid);assert.equal(report.executionOwnership?.length||0,0);assert.equal(fs.readFileSync(path.join(project,'answer.txt'),'utf8'),'42');fs.writeFileSync(path.join(root,'result.json'),JSON.stringify({passed:true,requests,verifiedCompletion:true,runtimePid:owner.detail.pid,electronPid:process.pid,windowClosePreservedExecution:true,backgroundExplicitlyEnabled:true,actualWorkspaceAndChecker:true,modelSimulated:true,renderErrors:report.renderErrors},null,2));server.close();}catch(e){fail(e);}});
  process.argv.push('--inferint-self-test','--autonomous-self-test');require('../src/main.cjs');
 }catch(e){fail(e);}
});
setTimeout(()=>fail(Error('Runtime-owned app qualification timed out')),45000).unref();
