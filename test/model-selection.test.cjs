'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm');
const {Store}=require('../src/core.cjs'),Primary=require('../src/remote/primary.cjs');
function setup(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-model-choice-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const store=new Store(root);store.state.connections=[{id:'server',models:[{id:'one'},{id:'two'}]}];const chat=store.newChat('server','one');Primary.select(store,{connectionId:'server',model:'one'});return {root,store,chat};}
test('model selection preserves the thread, sources, draft and project and survives restart',t=>{
 const {root,store,chat}=setup(t);chat.messages.push({role:'user',content:'Keep this context'});chat.composeDraft={text:'Unsent question',mode:'coding'};chat.attachments=[{id:'source'}];chat.projectId='project';const saved=JSON.parse(JSON.stringify(chat));
 Primary.select(store,{chatId:chat.id,connectionId:'server',model:'two'});const restored=new Store(root).state.chats.find(c=>c.id===chat.id);
 for(const key of Object.keys(saved))if(!['model','lastSessionRestore'].includes(key))assert.deepEqual(restored[key],saved[key]);assert.equal(restored.model,'two');assert.equal(restored.lastSessionRestore.mode,'rebuild');assert.equal(Primary.current(new Store(root)).model,'two');
});
test('busy or missing targets cannot partially change a conversation or the primary',t=>{
 const {store,chat}=setup(t),p={chatId:chat.id,connectionId:'server',model:'two'};
 assert.throws(()=>Primary.select(store,p,{busy:()=>true}),/Finish or stop/);chat.messages.push({status:'writing'});assert.throws(()=>Primary.select(store,p),/Finish or stop/);chat.messages=[];
 assert.throws(()=>Primary.select(store,{...p,chatId:'unknown'}),/not found/);assert.throws(()=>Primary.select(store,{...p,model:'unknown'}),/available/);assert.equal(chat.model,'one');assert.equal(Primary.current(store).model,'one');
});
function renderer(){const source=fs.readFileSync('src/renderer/app.js','utf8'),calls=[],notices=[],nodes={connection:{value:'server'},model:{value:'two'},'mode-pin':{value:'auto'}},context={api:{remote:false},modelSwitching:false,working:false,chatId:'thread',connectionId:'server',state:{},$:id=>nodes[id],notice:m=>notices.push(m),renderSelectors(){},render(){},connection:()=>({id:'server'}),availableConnections:()=>[{id:'server',models:[{id:'two'}]}],window:{InferintConversationVoice:{async stop(){calls.push('stop-voice');}},InferintSpeech:{async stopPlayback(){calls.push('stop-audio');}}},async action(name,p){calls.push({name,p});if(name==='bootstrap')return {primarySelection:{model:'two'}};}};
 vm.createContext(context);vm.runInContext(source.slice(source.indexOf('async function switchModel('),source.indexOf("$('new-chat').onclick=")),context);return {context,calls,notices,nodes};}
test('the shared picker stops voice before changing the same thread and blocks duplicate changes',async()=>{
 const f=renderer();await f.nodes.model.onchange();await new Promise(setImmediate);assert.deepEqual(f.calls.slice(0,2),['stop-voice','stop-audio']);const p=f.calls.find(c=>c.name==='primary-select').p;assert.equal(p.chatId,'thread');assert.equal(p.model,'two');assert.equal(f.context.chatId,'thread');assert.equal(f.context.modelSwitching,false);
 f.context.working=true;const before=f.calls.length;await f.context.switchModel('server','one');assert.equal(f.calls.length,before);assert.match(f.notices.at(-1),/Finish or stop/);
});
test('failed and in-flight model choices retain the selected conversation and release the UI lock',async()=>{
 const f=renderer();let release;f.context.action=async name=>{f.calls.push(name);if(name==='primary-select')await new Promise(r=>release=r);if(name==='bootstrap')throw Error('Disconnected');};const pending=f.context.switchModel('server','two');await new Promise(setImmediate);assert.equal(f.context.modelSwitching,true);await f.context.switchModel('server','one');assert.equal(f.calls.filter(c=>c==='primary-select').length,1);release();await pending;assert.equal(f.context.chatId,'thread');assert.equal(f.context.modelSwitching,false);
});

test('portal picker cannot initiate a model change even when a change event is forged',async()=>{const f=renderer();f.context.api.remote=true;await f.context.switchModel('server','two');assert.equal(f.calls.length,0);assert.equal(f.context.modelSwitching,false);});

test('opening a listed desktop conversation synchronizes the primary without changing its history',t=>{
 const {root,store,chat}=setup(t);chat.messages.push({role:'user',content:'Retained'});Primary.select(store,{connectionId:'server',model:'two'});Primary.followConversation(store,chat.id);assert.equal(Primary.current(store).model,'one');assert.equal(Primary.current(new Store(root)).model,'one');assert.equal(chat.messages[0].content,'Retained');
 store.state.primarySelection={connectionId:'missing',model:'offline'};Primary.followConversation(store,chat.id);assert.equal(store.state.primarySelection.model,'one');
});
test('opening history for a missing model does not replace the available primary',t=>{
 const {store,chat}=setup(t);chat.model='missing';assert.equal(Primary.followConversation(store,chat.id).model,'one');assert.equal(chat.model,'missing');assert.equal(Primary.current(store).model,'one');
});
test('desktop startup follows the primary while the portal retains its shared history view',()=>{
 const source=fs.readFileSync('src/renderer/app.js','utf8'),part=source.slice(source.indexOf('function initialSelection('),source.indexOf("action('bootstrap').then")),context={api:{remote:false}};vm.createContext(context);vm.runInContext(part,context);
 const s={primarySelection:{connectionId:'server',model:'one'},connections:[{id:'server'}],chats:[{id:'latest',connectionId:'server',model:'two'},{id:'matching',connectionId:'server',model:'one'}]};assert.equal(context.initialSelection(s).chatId,'matching');s.primarySelection.model='not-yet-used';assert.equal(context.initialSelection(s).chatId,null);assert.equal(context.initialSelection(s).connectionId,'server');context.api.remote=true;assert.equal(context.initialSelection(s).chatId,'latest');
});
test('a failed model-selection save rolls back the chat, primary and native-restore description',t=>{
 const {store,chat}=setup(t),oldRestore={mode:'native',message:'Existing route'};chat.lastSessionRestore=oldRestore;const previous=store.state.primarySelection;store.save=()=>{throw Error('disk full');};assert.throws(()=>Primary.select(store,{chatId:chat.id,connectionId:'server',model:'two'}),/disk full/);assert.equal(chat.model,'one');assert.equal(chat.lastSessionRestore,oldRestore);assert.equal(store.state.primarySelection,previous);
 delete chat.lastSessionRestore;delete store.state.primarySelection;assert.throws(()=>Primary.select(store,{chatId:chat.id,connectionId:'server',model:'two'}),/disk full/);assert.equal(Object.hasOwn(chat,'lastSessionRestore'),false);assert.equal(Object.hasOwn(store.state,'primarySelection'),false);
});
