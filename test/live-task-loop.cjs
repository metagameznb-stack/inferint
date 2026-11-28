'use strict';
// Real app + real SSE connection, deterministic fake model. No GPU/server changes.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {Store}=require('../src/core.cjs');
async function run(){
 const root=process.env.INFERINT_TASK_LOOP_DIR,electron=process.env.INFERINT_TEST_EXECUTABLE;
 if(!root||!electron)throw Error('Set INFERINT_TASK_LOOP_DIR and INFERINT_TEST_EXECUTABLE');
 let chunks=0,closed=false;
 const server=http.createServer((req,res)=>{
  req.resume();if(req.url!=='/v1/chat/completions'){res.writeHead(404);return res.end('{}');}
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  const timer=setInterval(()=>{chunks++;res.write('data: '+JSON.stringify({choices:[{delta:{content:'Inspect the current failure and then repeat the identical operation again. '}}]})+'\n\n');if(chunks>=200){clearInterval(timer);res.end('data: [DONE]\n\n');}},5);
  res.on('close',()=>{closed=true;clearInterval(timer);});
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  const store=new Store(root);store.state.advancedMode=true;store.state.connections=[{id:'loop-fixture',base:'http://127.0.0.1:'+server.address().port,kind:'generic',models:[{id:'fixture-model'}],context:8192}];store.save();
  const executableArgs=process.env.INFERINT_TASK_LOOP_PACKAGED==='1'?[]:[path.resolve(__dirname,'..')];
  const child=spawn(electron,[...executableArgs,'--inferint-self-test','--live-chat-test','--task-loop-test'],{env:{...process.env,INFERINT_DATA_DIR:root},windowsHide:true,stdio:'ignore'});
  let timer;const exit=await new Promise((resolve,reject)=>{timer=setTimeout(()=>{child.kill();reject(Error('Task loop app test timed out'));},30000);child.on('error',reject);child.on('exit',resolve);}).finally(()=>clearTimeout(timer));
  assert.equal(exit,0);
  const report=JSON.parse(fs.readFileSync(path.join(root,'self-test.json'))),state=JSON.parse(fs.readFileSync(path.join(root,'state.json'))),chat=state.chats.find(c=>c.id===report.liveChat.id);
  assert.equal(report.renderErrors.length,0);assert.equal(report.liveChat.status,'interrupted');assert.equal(chat.taskRecord.status,'interrupted');assert.match(chat.messages.at(-1).error,/Sustained exact repetition/);assert.equal(closed,true);assert.ok(chunks<200);
  const result={passed:true,serverConnectionClosed:closed,chunksBeforeCancellation:chunks,messageStatus:report.liveChat.status,taskStatus:chat.taskRecord.status,reason:chat.messages.at(-1).error};fs.writeFileSync(path.join(root,'loop-result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }finally{await new Promise(r=>server.close(r));}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
