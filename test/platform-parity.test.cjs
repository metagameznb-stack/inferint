'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),C=require('../scripts/parity/contract.cjs');
const ledger=require('../resources/parity/requirements.json'),copy=()=>JSON.parse(JSON.stringify(ledger)),guards=C.windowsOnlyChecks();
test('parity ledger covers every component, workflow and actual Windows-only test guard',()=>{
 const result=C.validate(ledger,{guards});assert.equal(result.requirements,24);assert.equal(result.workflows,14);assert.equal(result.auditedWindowsChecks,guards.length);assert.equal(result.auditedWindowsChecks,22);assert.equal(result.parityComplete,false);
});
test('a new or forgotten Windows-only check fails the parity audit instead of silently increasing Linux skips',()=>{
 const input=copy();input.windowsOnlyChecks.pop();assert.throws(()=>C.validate(input,{guards}),/Unaudited/);
 assert.throws(()=>C.validate(ledger,{guards:[...guards,{file:'test/new-native.test.cjs',name:'New platform behavior'}]}),/Unaudited/);
 const duplicate=copy();duplicate.windowsOnlyChecks[1].id=duplicate.windowsOnlyChecks[0].id;assert.throws(()=>C.validate(duplicate,{guards}),/Duplicate or invalid skip ID/);
});
test('a nonexistent Linux counterpart cannot stand in for native evidence',()=>{
 const input=copy(),row=input.windowsOnlyChecks.find(r=>r.disposition==='existing-equivalent');row.linuxTest.name='nonexistent native guarantee';assert.throws(()=>C.validate(input,{guards}),/does not exist/);
});
test('WSL/source evidence cannot be upgraded to physical reference-host qualification',()=>{
 const input=copy();input.requirements[0].linux.evidenceLevel='physical';assert.throws(()=>C.validate(input,{guards}),/Physical qualification/);
});
test('requirements cannot lose ownership, platform providers, criteria or workflow coverage',()=>{
 for(const change of [x=>x.requirements[0].milestone='later',x=>delete x.requirements[0].linux,x=>x.requirements[0].acceptance=[],x=>x.workflows.forEach(w=>w.requirements=w.requirements.filter(id=>id!=='PAR-001'))]){const input=copy();change(input);assert.throws(()=>C.validate(input,{guards}));}
});
test('repository evidence cannot point to an external absolute path or an escaping file',()=>{
 for(const file of ['../outside','/etc/passwd','C:/outside','src\\native\\WorkerLinux.cs'])assert.throws(()=>C.reference(file),/Invalid repository reference/);
});
test('changed workload definitions require explicit baseline review',()=>{
 assert.equal(C.sourceDigest(Buffer.from('case\r\n42\r\n')),C.sourceDigest(Buffer.from('case\n42\n')),'Checkout line endings cannot change a text workload baseline');
 assert.notEqual(C.sourceDigest(Buffer.from('case\n43\n')),C.sourceDigest(Buffer.from('case\n42\n')),'Actual workload edits must still invalidate the pin');
 assert.throws(()=>C.sourceDigest(Buffer.from([255])),/encoded data/);
 const input=copy();input.workloads[0].sha256='0'.repeat(64);assert.throws(()=>C.validate(input,{guards}),/Workload source changed/);
 const dependency=copy();dependency.workloads.find(w=>w.id==='coding').dependencies[0].sha256='0'.repeat(64);assert.throws(()=>C.validate(dependency,{guards}),/Workload source changed/);
});
test('reference validator rejects a symlink escaping the checked repository',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-parity-contract-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(path.join(root,'repo'));fs.mkdirSync(path.join(root,'outside'));fs.writeFileSync(path.join(root,'outside','evidence'),'fixture');fs.symlinkSync(path.join(root,'outside'),path.join(root,'repo','linked'),process.platform==='win32'?'junction':'dir');assert.throws(()=>C.reference('linked/evidence',path.join(root,'repo')),/escapes/);
});
