'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {Store}=require('../src/core.cjs'),{TaskService}=require('../src/tasks/service.cjs');
async function run(){
 const root=process.env.INFERINT_AUTONOMOUS_TEST_DIR,executable=process.env.INFERINT_TEST_EXECUTABLE;if(!root||!executable)throw Error('Set INFERINT_AUTONOMOUS_TEST_DIR and INFERINT_TEST_EXECUTABLE');
 const project=path.join(root,'project');fs.mkdirSync(project,{recursive:true});let rounds=0;
 const server=http.createServer((req,res)=>{
  let body='';req.on('data',c=>body+=c);req.on('end',()=>{
   if(req.url!=='/v1/chat/completions'){res.writeHead(404);return res.end('{}');}
   const request=JSON.parse(body);if(!request.tools?.some(t=>t.function.name==='write_file')){res.writeHead(400,{'Content-Type':'application/json'});return res.end(JSON.stringify({error:{message:'Expected the coding executor tools'}}));}rounds++;
   res.writeHead(200,{'Content-Type':'text/event-stream'});
   if(rounds===1)res.write('data: '+JSON.stringify({choices:[{delta:{content:'I am done.'}}]})+'\n\n');
   else {const name=rounds<=10?'write_file':'finish_task',args=rounds<=9?{path:'part'+rounds+'.txt',content:'implementation '+rounds,expectedSha256:null}:rounds===10?{path:'answer.txt',content:'42',expectedSha256:null}:{summary:'Implementation ready; run the configured check'};
    res.write('data: '+JSON.stringify({choices:[{delta:{tool_calls:[{index:0,id:'call-'+rounds,type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]})+'\n\n');}
   res.end('data: [DONE]\n\n');
  });
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  const store=new Store(path.join(root,'data'));store.state.advancedMode=true;store.state.connections=[{id:'fixture',base:'http://127.0.0.1:'+server.address().port,kind:'generic',models:[{id:'fixture-model'}],context:100000}];
  const chat=store.newChat('fixture','fixture-model'),tasks=new TaskService({store});tasks.create({chatId:chat.id,objective:'Create answer.txt containing 42',criteria:['Approved checker passes'],plan:['Implement','Verify']});
  store.state.taskWorkspaces={[chat.taskRecord.id]:{chatId:chat.id,root:project,maxMinutes:1,commands:[{name:'check',executable:process.execPath,args:['-e',"process.exit(require('fs').readFileSync('answer.txt','utf8')==='42'?0:1)"],timeoutMs:5000}],verifications:[{criterionId:chat.taskRecord.criteria[0].id,command:'check'}]}};for(const config of Object.values(store.state.taskWorkspaces)){config.verificationPins=require('../src/execution/verification-integrity.cjs').pinVerification(config);config.approval=require('../src/execution/policy.cjs').approvePolicy(config);}store.save();
  const args=process.env.INFERINT_AUTONOMOUS_PACKAGED==='1'?[]:[path.resolve(__dirname,'..')];
  const child=spawn(executable,[...args,'--inferint-self-test','--autonomous-self-test',...(process.env.INFERINT_PROMPT_ROUTE_TEST==='1'?['--prompt-route-self-test']:[])],{env:{...process.env,INFERINT_DATA_DIR:store.root},windowsHide:true,stdio:'ignore'});let timer;
  const exit=await new Promise((resolve,reject)=>{timer=setTimeout(()=>{child.kill();reject(Error('Autonomous app test timed out'));},30000);child.on('error',reject);child.on('exit',resolve);}).finally(()=>clearTimeout(timer));assert.equal(exit,0);
  const report=JSON.parse(fs.readFileSync(path.join(store.root,'self-test.json')));assert.equal(report.renderErrors.length,0);assert.equal(report.autonomous.status,'complete');assert.equal(rounds,11);assert.equal(report.autonomous.evidence[0].source,'command');assert.equal(fs.readFileSync(path.join(project,'answer.txt'),'utf8'),'42');const saved=JSON.parse(fs.readFileSync(path.join(store.root,'sessions',chat.id,'auto.json')));assert.ok(saved.configuration.tools.some(t=>t.function.name==='write_file'));
  if(process.env.INFERINT_PROMPT_ROUTE_TEST==='1'){const state=JSON.parse(fs.readFileSync(store.file));assert.equal(state.chats[0].messages.filter(m=>m.content==='Fix the code in answer.txt so the approved checker passes').length,1);assert.equal(state.chats[0].pendingCodingRequest,undefined);}
  const result={passed:true,promptRouted:process.env.INFERINT_PROMPT_ROUTE_TEST==='1',requests:rounds,status:report.autonomous.status,criterionEvidence:report.autonomous.evidence[0],plainTextDidNotStopExecution:true};fs.writeFileSync(path.join(root,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }finally{await new Promise(r=>server.close(r));}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
