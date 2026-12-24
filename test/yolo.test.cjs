'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {approvedScope,escalationsFor,authorizeUnderYolo}=require('../src/execution/yolo.cjs');

// The approved scope is the authority boundary YOLO may auto-approve within.
const baseConfig={root:'/work/project',commands:[{name:'check'},{name:'build'}],execution:{identity:'current-user',isolation:'none',network:'inherit-user'}};

test('approvedScope derives the authority boundary from the approved config only',()=>{
 const scope=approvedScope(baseConfig);
 assert.equal(scope.workspace,'/work/project');
 assert.deepEqual(scope.commands,['check','build']);
 assert.equal(scope.identity,'current-user');assert.equal(scope.isolation,'none');assert.equal(scope.network,'inherit-user');
 assert.throws(()=>approvedScope(null),/approved configuration/);
 // Defaults are applied when the config omits execution details.
 assert.deepEqual(approvedScope({root:'/w'}),{workspace:'/w',commands:[],identity:'current-user',isolation:'none',network:'inherit-user'});
});

test('escalationsFor is empty for a request wholly inside the approved scope',()=>{
 const scope=approvedScope(baseConfig);
 assert.deepEqual(escalationsFor({workspace:'/work/project',commands:['check','build']},scope),[]);
 assert.deepEqual(escalationsFor({},scope),[]); // an empty request widens nothing
 // A command already in the approved set is not a widening.
 assert.deepEqual(escalationsFor({commands:['build']},scope),[]);
});

test('escalationsFor names every authority dimension a request would widen',()=>{
 const scope=approvedScope(baseConfig);
 assert.deepEqual(escalationsFor({workspace:'/elsewhere'},scope),['workspace']);
 assert.deepEqual(escalationsFor({commands:['deploy']},scope),['command:deploy']);
 assert.deepEqual(escalationsFor({commands:['check','deploy']},scope),['command:deploy']);
 assert.deepEqual(escalationsFor({identity:'scoped-account'},scope),['identity']);
 assert.deepEqual(escalationsFor({isolation:'appcontainer'},scope),['isolation']);
 assert.deepEqual(escalationsFor({network:'deny'},scope),['network']);
 assert.deepEqual(escalationsFor({workspace:'/x',network:'deny',commands:['deploy']},scope),['workspace','command:deploy','network']);
 assert.throws(()=>escalationsFor(null,scope),/request/);
 assert.throws(()=>escalationsFor({},null),/approved scope/);
});

test('YOLO auto-approves a request wholly inside the approved scope',()=>{
 const scope=approvedScope(baseConfig);
 const result=authorizeUnderYolo({request:{commands:['check']},scope,yolo:true});
 assert.equal(result.approved,true);assert.equal(result.autoApproved,true);assert.deepEqual(result.escalated,[]);
});

test('without YOLO nothing is auto-approved, even inside scope',()=>{
 const scope=approvedScope(baseConfig);
 const result=authorizeUnderYolo({request:{commands:['check']},scope,yolo:false});
 assert.equal(result.approved,false);assert.equal(result.autoApproved,false);assert.deepEqual(result.escalated,[]);
});

test('HARD FLOOR: a scope-widening request is never auto-approved, even with YOLO on',()=>{
 const scope=approvedScope(baseConfig);
 for(const request of [{workspace:'/elsewhere'},{commands:['deploy']},{identity:'scoped-account'},{isolation:'appcontainer'},{network:'deny'}]){
  const result=authorizeUnderYolo({request,scope,yolo:true});
  assert.equal(result.approved,false,JSON.stringify(request));
  assert.equal(result.autoApproved,false,JSON.stringify(request));
  assert.ok(result.escalated.length>0,JSON.stringify(request));
 }
 // The YOLO flag can never suppress an escalation: same request, yolo on vs off.
 const on=authorizeUnderYolo({request:{network:'deny'},scope,yolo:true});
 const off=authorizeUnderYolo({request:{network:'deny'},scope,yolo:false});
 assert.deepEqual(on.escalated,off.escalated);assert.equal(on.approved,off.approved);
});