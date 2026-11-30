"use strict";
const {test}=require('node:test'),assert=require('node:assert/strict');
const P=require('../src/managed-runner-process.cjs');
const entry=()=>({child:{pid:42,exitCode:null,signalCode:null,kill:()=>{}}}),base='http://127.0.0.1:8080';
test('Linux endpoint ownership follows accessible process ancestry and rejects foreign listeners',async()=>{
 const e=entry(),files={readFile:async file=>file.includes('/88/')?'88 (name with ) characters) S 77 42 0':'77 (worker) S 42 42 0'},processAt=async()=>({pid:{value:88}});
 assert.equal(await P.endpointOwned(e,base,{platform:'linux',files,processAt}),true);
 assert.equal(await P.endpointOwned(e,base,{platform:'linux',files:{readFile:async()=>{throw Error('Permission denied');}},processAt}),false);
 assert.equal(await P.endpointOwned(e,base,{platform:'linux',files:{readFile:async()=> '88 (foreign) S 1 1 0'},processAt}),false);
 e.child.exitCode=0;assert.equal(await P.endpointOwned(e,base,{platform:'linux',files,processAt}),false);
});
test('macOS endpoint ownership requires every listening PID to belong to the tracked child tree',async()=>{
 const e=entry(),exec=async(cmd,args)=>cmd.endsWith('lsof')?'88\n':args[1]==='88'?'42\n':'1\n';assert.equal(await P.endpointOwned(e,base,{platform:'darwin',exec}),true);
 assert.equal(await P.endpointOwned(e,base,{platform:'darwin',exec:async(cmd,args)=>cmd.endsWith('lsof')?'88\n99\n':exec(cmd,args)}),false);
 assert.equal(await P.endpointOwned(e,base,{platform:'darwin',exec:async()=>{throw Error('Unavailable');}}),false);
});
test('Windows endpoint ownership checks descendants and refuses mixed foreign listeners',async()=>{
 const e=entry(),exec=async cmd=>cmd==='netstat.exe'?' TCP 127.0.0.1:8080 0.0.0.0:0 LISTENING 88\n':JSON.stringify([{ProcessId:88,ParentProcessId:42}]);assert.equal(await P.endpointOwned(e,base,{platform:'win32',exec}),true);
 assert.equal(await P.endpointOwned(e,base,{platform:'win32',exec:async cmd=>cmd==='netstat.exe'?' TCP 127.0.0.1:8080 0.0.0.0:0 LISTENING 88\n TCP [::1]:8080 [::]:0 LISTENING 99\n':exec(cmd)}),false);
});
test('termination addresses a tracked child/group rather than killing an arbitrary port owner',async()=>{
 const e=entry(),calls=[];await P.terminate({...e,ownedProcessGroup:true},{platform:'linux',kill:(...args)=>calls.push(args)});assert.deepEqual(calls,[[-42,'SIGTERM']]);calls.length=0;
 e.child.kill=signal=>calls.push(signal);await P.terminate(e,{platform:'darwin'});assert.deepEqual(calls,['SIGTERM']);calls.length=0;
 await P.terminate(e,{platform:'win32',exec:async(cmd,args)=>calls.push({cmd,args})});assert.deepEqual(calls,[{cmd:'taskkill.exe',args:['/PID','42','/T','/F']}]);
});
