'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{parseHTML}=require('linkedom');
test('a delayed portal patch cannot replace a newer bootstrap at the same sequence',async()=>{
 const {document,window}=parseHTML('<html><body><div id="messages"></div></body></html>');let stream;
 const current={_remoteSequence:5,chats:[{id:'current',messages:[]},{id:'newly-added',messages:[]}],busyChatIds:[]},events=[];
 window.InferintChatState=require('../src/renderer/chat-state.js');
 const sandbox={window,document,console,navigator:{},location:{replace:()=>{throw Error('Unexpected signout');}},crypto:require('node:crypto'),setTimeout:()=>1,setInterval:()=>1,
  MutationObserver:class{observe(){}},EventSource:class{constructor(){stream=this;}close(){}},
  fetch:async route=>({ok:true,status:200,json:async()=>route==='/api/state'?{access:'full-chat',csrf:'fixture',now:Date.now()}:route==='/api/pending'?{now:Date.now(),prompts:[],downloads:[],uncertain:[]}:structuredClone(current)})};
 vm.runInNewContext(fs.readFileSync(require.resolve('../src/remote/web/remote-bridge.js'),'utf8'),sandbox);
 document.dispatchEvent(new window.Event('DOMContentLoaded'));await window.inferint.call('bootstrap');window.inferint.onEvent(e=>events.push(e));
 const send=(sequence,data)=>stream.onmessage({data:JSON.stringify({type:'state-patch',sequence,data})});
 send(5,{chats:[{id:'current'}]});send(4,{chats:[]});assert.equal(events.length,0);
 assert.equal((await window.inferint.call('bootstrap')).chats.length,2);
 send(6,{busyChatIds:['current']});assert.equal(events.length,1);assert.deepEqual(Array.from(events[0].data.busyChatIds),['current']);
 assert.equal((await window.inferint.call('bootstrap'))._remoteSequence,6);assert.equal(events[0].data.chats.length,2);
});
