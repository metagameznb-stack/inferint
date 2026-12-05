'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),cp=require('node:child_process');
const leases=require('../src/lifecycle/profile-lease.cjs');
test('profile OS lease excludes another writer, is profile-bound and releases after a process crash',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-profile-lease-')),other=path.join(root,'other');fs.mkdirSync(other);
 let child,release; t.after(async()=>{release?.();if(child&&child.exitCode===null&&child.signalCode===null){child.kill();await new Promise(r=>child.once('exit',r));}fs.rmSync(root,{recursive:true,force:true});});
 const script="require(process.argv[1]).acquire(process.argv[2]).then(release=>{if(!release)process.exit(2);process.stdout.write('owned\\n');setInterval(()=>{},1000);});";
 child=cp.spawn(process.execPath,['-e',script,path.resolve('src/lifecycle/profile-lease.cjs'),root],{windowsHide:true,stdio:['ignore','pipe','pipe']});
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Profile lease fixture timed out')),10000);child.stdout.once('data',()=>{clearTimeout(timer);resolve();});child.once('error',reject);});
 assert.equal(await leases.acquire(root),null);const otherRelease=await leases.acquire(other);assert.equal(typeof otherRelease,'function');otherRelease();
 if(process.platform==='win32')assert.equal(leases.address(root.toUpperCase()),leases.address(root));
 child.kill();await new Promise(r=>child.once('exit',r));release=await leases.acquire(root);assert.equal(typeof release,'function');
});
