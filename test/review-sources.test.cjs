'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{ReviewSources,queries}=require('../src/optimization/review-sources.cjs');
const CHAT='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',OTHER='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function fixture({assisted=false,needsInput=false}={}){
 const calls=[],store={state:{chats:[{id:CHAT,title:'Chosen',messages:[{id:'user-1',role:'user',status:'complete',content:'llama.cpp recurrent state PRIVATE_HISTORY'},{id:'assistant-1',role:'assistant',status:'complete',content:'llama.cpp recurrent state is a prior assistant assertion.'}]},{id:OTHER,title:'Other',messages:[{id:'other-1',role:'user',content:'CROSS_CHAT_SECRET llama.cpp'}]}]}};
 const memory={available:()=>true,controls:{client:{call:async()=>({revision:'scope-revision'})}},call:async(name,args,options)=>{calls.push({kind:'memory',name,args,options});return{evidence:[{spaceId:'space',sourceId:'source',sourceRevision:1,sha256:'a'.repeat(64),start:0,end:20,text:'PRIVATE_MEMORY recurrent allocation guide.'}]};}};
 const web={available:()=>true,call:async(name,args)=>{calls.push({kind:'web',name,args});return needsInput?{status:'needs_input',jobId:'job'}:{status:'ok',jobId:'job',sources:[{status:'ok',sourceId:'page',jobId:'job',url:'https://github.com/ggml-org/llama.cpp',contentHash:'b'.repeat(64),fetchedAt:Date.now(),text:'Public original-page allocation information.'}]};}};
 return {calls,service:new ReviewSources({store,getMemory:()=>memory,getWeb:()=>web,getFeatures:()=>({memory:{revision:'memory-v1'},web:{revision:'web-v1'}}),getWebSettings:()=>({searchMode:assisted?'assisted':'searxng'})})};
}
test('selected memory and history plus original web pages supply distinct support and challenge searches',async()=>{
 const f=fixture(),p=await f.service.load({policy:{sourceChatId:CHAT,useWeb:true},engine:'llama.cpp',architecture:'qwen35',signal:new AbortController().signal});
 assert.ok(p.sources.some(s=>s.kind==='memory'));assert.ok(p.sources.some(s=>s.kind==='history'));assert.ok(p.sources.some(s=>s.kind==='web'));assert.ok(!JSON.stringify(p).includes('CROSS_CHAT_SECRET'));
 const searches=f.calls.filter(c=>c.kind==='web');assert.equal(searches.length,2);assert.notEqual(searches[0].args.query,searches[1].args.query);assert.ok(!JSON.stringify(searches).includes('PRIVATE'));assert.ok(searches.every(c=>c.args.pages===1));assert.ok(f.calls.filter(c=>c.kind==='memory').every(c=>c.options.context.chatId===CHAT));
});
test('unselected private contexts are not read, and assisted web never launches a background browser workflow',async()=>{
 const f=fixture({assisted:true}),p=await f.service.load({policy:{sourceChatId:null,useWeb:true},engine:'llama.cpp',signal:new AbortController().signal});assert.equal(f.calls.length,0);assert.equal(p.sources.length,0);assert.ok(p.coverage.some(c=>c.code==='web_assistance_required'));
});
test('a web handoff stops retries and is disclosed as incomplete source coverage',async()=>{
 const f=fixture({needsInput:true}),p=await f.service.load({policy:{sourceChatId:null,useWeb:true},engine:'llama.cpp',signal:new AbortController().signal});assert.equal(f.calls.filter(c=>c.kind==='web').length,1);assert.equal(p.sources.length,0);assert.ok(p.coverage.some(c=>c.status==='needs_input'));
});
test('public queries contain only catalogued engine/architecture terms',()=>{const q=queries('PRIVATE_SERVER_WITH_SECRET','PRIVATE_MODEL_FILENAME');assert.ok(!JSON.stringify(q).includes('PRIVATE'));assert.notEqual(q.support,q.challenge);});
test('credential-shaped text is redacted and source reads honor the currently selected conversation',async()=>{
 const f=fixture();f.service.store.state.chats[0].messages[0].content+=' password: super-secret-value Bearer private-api-token';const p=await f.service.load({policy:{sourceChatId:CHAT,useWeb:false},engine:'llama.cpp',signal:new AbortController().signal}),history=p.sources.find(s=>s.kind==='history');assert.ok(!JSON.stringify(p).includes('super-secret-value'));assert.ok(!JSON.stringify(p).includes('private-api-token'));const shown=await f.service.read(history,{sourceChatId:CHAT});assert.ok(shown.text.includes('REDACTED'));await assert.rejects(f.service.read(history,{sourceChatId:OTHER}),/no longer selected/);
});
test('search previews are not promoted to page evidence even if a provider labels the result OK',async()=>{
 const f=fixture();f.service.getWeb=()=>({available:()=>true,call:async()=>({status:'ok',jobId:'job',sources:[{status:'ok',sourceId:'preview',sourceType:'search_preview',url:'https://github.com/ggml-org/llama.cpp',text:'Preview only'}]})});const p=await f.service.load({policy:{sourceChatId:null,useWeb:true},engine:'llama.cpp',signal:new AbortController().signal});assert.equal(p.sources.length,0);assert.ok(p.coverage.some(c=>c.code==='no_read_page_evidence'));
});
test('source deletion epochs and provider availability invalidate an otherwise identical source scope',async()=>{const f=fixture(),policy={sourceChatId:null,useWeb:true},first=await f.service.scope(policy);f.service.getScopeEpoch=()=>1;const deleted=await f.service.scope(policy);assert.notDeepEqual(first,deleted);f.service.getWeb=()=>null;assert.equal((await f.service.scope(policy)).webAvailable,false);});
