'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const {CapabilityRuntime}=require('../src/runtime/client.cjs');
test('runtime endpoint keeps one writer, authenticates requests and recovers after a hard crash',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-endpoint-')),clients=[];
 t.after(async()=>{for(const client of clients)await client.close();fs.rmSync(root,{recursive:true,force:true});});
 const create=()=>{const client=new CapabilityRuntime({root,assetKey:'9'.repeat(64)});clients.push(client);return client;};
 const first=create(),initial=await first.start();assert.equal(initial.processId,first.child.pid);
 const duplicate=create();await assert.rejects(duplicate.start(),/initialize|startup/);
 if(!duplicate.exited)await new Promise(resolve=>duplicate.child.once('exit',resolve));
 assert.equal((await first.call('status')).processId,initial.processId);
 // A caller without the random bootstrap token receives no status or data.
 const received=await new Promise((resolve,reject)=>{const socket=net.connect(first.endpoint),data=[];socket.setTimeout(3000,()=>socket.destroy(Error('Unauthenticated socket did not close')));socket.on('connect',()=>socket.end(JSON.stringify({token:'0'.repeat(64),method:'status'})+'\n'));socket.on('data',chunk=>data.push(chunk));socket.on('error',reject);socket.on('close',()=>resolve(Buffer.concat(data)));});assert.equal(received.length,0);
 await new Promise(resolve=>{first.child.once('exit',resolve);first.child.kill('SIGKILL');});
 const replacement=create();assert.notEqual((await replacement.start()).processId,initial.processId);
 if(process.platform==='linux'){assert.equal(replacement.endpoint[0],'\0');assert.equal(fs.existsSync(path.join(root,'runtime.sock')),false);}
});
