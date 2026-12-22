'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),net=require('node:net');
const {inspectListener}=require('../src/optimization/linux-identity.cjs');
const {PlatformAdapter}=require('../src/platform.cjs');
function fixture(change={}){
 let sample=0;
 const files={
  async readFile(p){
   if(p.endsWith('/boot_id'))return 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee\n';
   if(p.endsWith('/status'))return 'Uid:\t1000\t1000\t1000\t1000\n';
   return '41 (runner ) name) S 12 '+'0 '.repeat(17)+(sample===2?change.ticks||'42':'42');
  },
  async readlink(){return '/opt/runner';}
 };
 const platform={platform:'linux',async processAt(){
  sample++;
  return {pid:{value:41},executable:{value:'/opt/runner'},startedAt:{value:'fixed'},arguments:{value:['--token','sensitive']}};
 }};
 return {platform,files,uid:1000};
}
test('read-only runner discovery rejects reused PIDs and foreign users without exposing arguments',async()=>{
 const f=fixture(),row=await inspectListener(f.platform,8080,f);
 assert.equal(row.parentPid,12);assert.equal(row.startTicks,'42');assert(!JSON.stringify(row).includes('sensitive'));
 const g=fixture({ticks:'43'});
 await assert.rejects(inspectListener(g.platform,8080,g),/identity changed/);
 await assert.rejects(inspectListener(f.platform,8080,{...f,uid:1001}),/UID mismatch/);
});
test('Linux listener observation matches a disposable local server',{skip:process.platform!=='linux'},async t=>{
 const server=net.createServer();
 await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
 t.after(()=>server.close());
 const row=await inspectListener(new PlatformAdapter(),server.address().port);
 assert.equal(row.pid,process.pid);assert.equal(row.uid,process.getuid());assert.equal(row.parentPid,process.ppid);
});
test('backend discovery verifies the parent chain and rejects ambiguity, credentials and reparenting',async()=>{
 const {inspectBackend}=require('../src/optimization/linux-identity.cjs');
 const f=fixture(),read=f.files.readFile;
 let parent=41,ambiguous=false,args='runner\0--model\0/models/project model.gguf\0';
 f.files.readFile=async file=>{
  if(file.endsWith('/cmdline'))return args;
  if(file==='/proc/42/stat')return '42 (backend) S '+parent+' '+'0 '.repeat(17)+'53';
  return read(file);
 };
 f.platform.exec=async()=> 'Mon Dec 21 12:00:00 2026';
 f.platform.backendProcesses=async()=>ambiguous?[]:[{pid:42,executable:'/opt/runner'}];
 const inspect=()=>inspectBackend(f.platform,8080,'ollama',f);
 const result=await inspect();
 assert.deepEqual(result.args,['--model','/models/project model.gguf']);
 assert.equal(result.child.parentPid,result.owner.pid);
 ambiguous=true;await assert.rejects(inspect(),/single_backend/);ambiguous=false;
 args='runner\0--api-key\0private\0';await assert.rejects(inspect(),/credentials/);
 args='runner\0';f.platform.exec=async()=>{parent=42;return 'Mon Dec 21 12:00:00 2026';};
 await assert.rejects(inspect(),/ancestry/);
});
