"use strict";
// Synthetic host work only: no model, user profile, credentials or network.
// Keep every durability write intact; report warm-cache timings and byte counts.
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), crypto = require("node:crypto");
const {performance} = require("node:perf_hooks");
const root = path.resolve(__dirname, ".."), core = require("../src/core.cjs"), View = require("../src/chat/view.cjs"), Projection = require("../src/remote/projection.cjs");
const {parseHTML} = require("linkedom"), MessageList = require("../src/renderer/message-list.js");
const percentile = (a, p) => [...a].sort((a,b)=>a-b)[Math.min(a.length-1, Math.ceil(a.length*p)-1)];
function measure(name, fn, n=15) {
  fn(); const times=[]; let value;
  for(let i=0;i<n;i++){const start=performance.now();value=fn();times.push(performance.now()-start);}
  return {name,repetitions:n,p50Ms:percentile(times,.5),p95Ms:percentile(times,.95),maxMs:Math.max(...times),value};
}
function run() {
  const temporary=fs.mkdtempSync(path.join(root,".cache","harness-performance-")), cases=[];
  for(const [label,chats,messages] of [["small",1,100],["many-chats",100,100],["long-chat",1,10000]]) {
    const home=path.join(temporary,label), store=new core.Store(home);
    store.state.chats=Array.from({length:chats},(_,c)=>({id:crypto.randomUUID(),connectionId:"fixture",model:"fixture",title:"Synthetic conversation "+c,messages:Array.from({length:messages},(_,i)=>({id:crypto.randomUUID(),role:i%2?"assistant":"user",content:"x".repeat(1024),status:"complete"}))}));store.save();
    const chat=store.state.chats[0], output={label,chats,messagesPerChat:messages,profileBytes:fs.statSync(store.file).size,measurements:[]};
    const add=(...args)=>output.measurements.push(measure(...args));
    const snapshot=()=>({...store.state,logs:store.logs(),platform:core.platform()});
    add("snapshot-and-desktop-serialization",()=>Buffer.byteLength(JSON.stringify(snapshot())));
    add("portal-bootstrap",()=>Buffer.byteLength(JSON.stringify(Projection.bootstrap(snapshot(),chat.id))));
    const signatures=Projection.signatures(Projection.metadata(snapshot()));
    add("portal-unchanged-event-one-client",()=>Object.keys(Projection.patch(Projection.metadata(snapshot()),signatures).value).length);
    add("portal-unchanged-event-eight-clients",()=>{const s=Projection.metadata(snapshot()),after=Projection.signatures(s);let bytes=0;for(let i=0;i<8;i++)bytes+=JSON.stringify(Projection.patch(s,signatures,after).value).length;return bytes;});
    const {FullClient}=require('../src/remote/full.cjs'),session={},publisher={stateSequence:0,streams:new Set(),check:s=>{if(s!==session)throw Error('Unauthorized fixture');}};
    let writes=0;for(let i=0;i<8;i++)publisher.streams.add({session,stateSignatures:signatures,res:{writableLength:0,write:()=>{writes++;},destroy:()=>{throw Error('Unexpected fixture disconnect');}}});
    add("portal-publish-unchanged-eight-clients",()=>{FullClient.prototype.publish.call(publisher,{type:'state',data:snapshot()});return writes;});
    const {StateNotifier}=require('../src/state-notifier.cjs');
    add("snapshot-notification-burst-twenty",()=>{let builds=0;const notifier=new StateNotifier({snapshot:()=>{builds++;return snapshot();},publish:s=>JSON.stringify(s)});for(let i=0;i<20;i++)notifier.request();notifier.flush();notifier.dispose();return {requests:20,snapshots:builds};},5);
    add("history-page",()=>View.page(chat).messages.length);
    const known=View.page(chat).messages.map(m=>({id:m.id,revision:m._viewRevision}));
    add("unchanged-history-sync",()=>View.sync(chat,{known}).updates.length);
    add("model-history",()=>JSON.stringify(core.conversationHistory(chat)).length);
    add("draft-durable-write",()=>{chat.composeDraft={text:"An unsent draft",mode:"chat",sourceTools:false,imageMode:"describe",revision:(chat.composeDraft?.revision||0)+1};store.saveDraft(chat);return fs.statSync(path.join(home,"drafts",chat.id+".json")).size;},5);
    add("conversation-durable-write",()=>{store.saveConversation(chat);return fs.statSync(path.join(home,"conversation-checkpoints",chat.id+".json")).size;},5);
    // Interleave the previous pretty writer with the current exact-text writer
    // on the same fixture/path, so disk cache drift cannot explain the result.
    const paired={previous:[],current:[]},storage=require('../src/storage/profile.cjs');
    for(let i=0;i<12;i++)for(const kind of i%2?['current','previous']:['previous','current']){
      const start=performance.now();storage.saveConversation(home,store.state,chat,undefined,kind==='previous'?(file,record)=>core.atomic(file,record):core.atomic);paired[kind].push(performance.now()-start);
    }
    output.pairedConversationWrite=Object.fromEntries(Object.entries(paired).map(([kind,times])=>[kind,{p50Ms:percentile(times,.5),p95Ms:percentile(times,.95),repetitions:times.length}]));
    add("full-durable-write",()=>{store.save();return fs.statSync(store.file).size;},5);
    add("profile-hydration",()=>{const s=require("../src/storage/profile.cjs").read(store.file);return s.chats.length;},5);
    const {document}=parseHTML('<div id="messages"></div>'),container=document.getElementById("messages");let builds=0;
    const list=MessageList({container,welcome:document.createElement("p"),summary:()=>document.createElement("p"),build:m=>{builds++;const e=document.createElement("article");e.textContent=m.content;return e;},update:(e,m)=>{e.textContent=m.content;return true;}});chat.messages.at(-1).status="writing";list.render(chat);
    add("renderer-stream-update-dom-shim",()=>{chat.messages.at(-1).content+="x";list.render(chat);return {rendered:container.querySelectorAll("article").length,builds};});
    for(let i=0;i<1000;i++)fs.appendFileSync(path.join(home,"actions-2026-12-04.jsonl"),JSON.stringify({id:i,action:"fixture",detail:{text:"y".repeat(1024)}})+"\n");
    add("audit-tail",()=>store.logs().length);
    output.rssBytes=process.memoryUsage().rss;cases.push(output);
  }
  const report={schema:"inferint.harness-performance/1",created:new Date().toISOString(),node:process.version,platform:process.platform,cpu:os.cpus()[0].model,sourceCommit:require("node:child_process").execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8",windowsHide:true}).trim(),sourceWorktreeSha256:require('./benchmark-project-coding.cjs').sourceHash(),scope:"Synthetic warm-cache host timings, LinkeDOM rendering work counts and actual fsync/atomic writes. No inference, physical audio, real-browser latency or cold-disk claim.",temporary,cases};
  console.log(JSON.stringify(report,null,2));
}
if(require.main===module)run();
module.exports={measure};
