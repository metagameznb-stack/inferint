'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{fork}=require('node:child_process');
const {CapabilityRuntime}=require('../src/runtime/client.cjs');
test('web RPC survives a normal page read longer than three seconds and uses the real parser worker',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-web-pipe-')),client=new CapabilityRuntime({root,assetKey:'b'.repeat(64),launch:()=>fork(path.join(__dirname,'fixtures/web-worker.cjs'),[],{stdio:['ignore','ignore','ignore','ipc'],windowsHide:true})});
  t.after(async()=>{await client.close();fs.rmSync(root,{recursive:true,force:true});});await client.start();const status=await client.call('status'),row=status.features.find(f=>f.id==='web');await client.call('configure',{feature:'web',enabled:true,provider:'web.public',expectedRevision:row.revision});
  const result=await client.call('webTool',{name:'cap_web_open',args:{url:'https://fixture.example.org/slow'},context:{},requestId:require('node:crypto').randomUUID()});assert.equal(result.status,'ok');assert.match(result.text,/controlled fixture/);assert.equal(result.untrusted,true);assert.ok(result.sourceId);
});
