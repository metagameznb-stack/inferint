'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {executionPolicy,assertLocalPolicy,environmentFor}=require('../src/execution/policy.cjs');
const {RunJournal}=require('../src/execution/run-journal.cjs');
function config(){return {chatId:'fixture',root:process.cwd(),commands:[],verifications:[],maxMinutes:1};}
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-contract-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return new RunJournal(root);}
test('default identity remains current user and environment inheritance omits unapproved credentials/options',()=>{
 const p=executionPolicy(config());assert.equal(p.runtime.identity,'current-user');assert.equal(p.runtime.isolation,'none');const env=environmentFor(p,{PATH:'tooling',OPENAI_API_KEY:'secret',AWS_SECRET_ACCESS_KEY:'secret',NODE_OPTIONS:'--require bad.js'});assert.deepEqual(env,{PATH:'tooling'});
});
test('changed policy, account selection or host ownership cannot reuse an existing revision',()=>{
 const c=config(),p=executionPolicy(c);assert.throws(()=>assertLocalPolicy(p,{...c,maxMinutes:2}),/changed/);assert.throws(()=>assertLocalPolicy(p,c,{identity:{host:'other',platform:process.platform,user:'other',uid:22}}),/changed/);assert.throws(()=>executionPolicy({...c,execution:{identity:'scoped-account'}}),/provisioned/);assert.throws(()=>executionPolicy({...c,execution:{isolation:'appcontainer',network:'inherit-user'}}),/deny-network/);
});
test('restart preserves unresolved operations and never manufactures a replay',t=>{
 const journal=fixture(t),id=journal.begin({chatId:'c',taskId:'t',policy:executionPolicy(config())});journal.pending(id,{id:'operation-1',name:'write_file'});const recovered=journal.recover();assert.equal(recovered.length,1);assert.equal(recovered[0].status,'interrupted');assert.equal(recovered[0].pending.id,'operation-1');assert.match(recovered[0].reason,/no replay/);assert.equal(journal.recover().length,0);
});
test('operations settle only against the matching run operation and uncertain completion stays interrupted',t=>{
 const j=fixture(t),id=j.begin({chatId:'c',taskId:'t',policy:executionPolicy(config())});j.pending(id,{id:'a'});assert.throws(()=>j.settled(id,'b',{}),/does not match/);assert.equal(j.finish(id,'complete','claimed').status,'interrupted');j.settled(id,'a',{exitCode:0});assert.equal(j.finish(id,'complete','verified').status,'complete');assert.throws(()=>j.file('../escape'),/identity/);
});
test('stored approvals cannot transfer hosts or identities, or authorize changed recipes',()=>{const {approvePolicy,assertApproved}=require('../src/execution/policy.cjs'),c=config(),identity={host:'a',platform:'win32',user:'owner',uid:-1,sid:'S-1-5-21-1'};c.approval=approvePolicy(c,{identity});assertApproved(c,{identity});assert.throws(()=>assertApproved(c,{identity:{...identity,sid:'S-1-5-21-2'}}),/another local identity/);assert.throws(()=>assertApproved({...c,maxMinutes:2},{identity}),/policy changed/);assert.throws(()=>executionPolicy({...c,execution:{network:'deny'}},{identity}),/requires an isolation/);assert.throws(()=>executionPolicy({...c,execution:{sandbox:true}},{identity}),/Unknown execution/);});
