'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Store,conversationHistory}=require('../src/core.cjs'),{ChatAttachments,validateInput,LIMITS}=require('../src/chat/attachments.cjs'),{SessionService}=require('../src/sessions/service.cjs'),{BundleService}=require('../src/sessions/bundle.cjs');
const png=fs.readFileSync(path.join(__dirname,'../docs/qualification-vision/fixtures/screenshot.png'));
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-attachments-')),store=new Store(path.join(root,'data')),chat=store.newChat('c','model');store.state.connections=[{id:'c',base:'http://127.0.0.1:1234',kind:'generic',models:[{id:'model'}]}];let busy=false;const attachments=new ChatAttachments({store,busy:()=>busy});t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return {root,store,chat,attachments,busy:value=>{busy=value;}};}
test('imported originals and unsent attachments survive source-file changes and restart',t=>{
 const f=fixture(t),source=path.join(f.root,'notes.md');fs.writeFileSync(source,'Meeting code: ALPHA_42');const a=f.attachments.addFile(f.chat.id,source);fs.writeFileSync(source,'Changed outside Inferint');const reopened=new Store(f.store.root),service=new ChatAttachments({store:reopened});assert.equal(service.draft(f.chat.id)[0].id,a.id);assert.equal(service.preview(f.chat.id,a.id).text,'Meeting code: ALPHA_42');assert.equal(a.path,undefined);
});
test('text and images share the question envelope while retaining source identity and image provenance',async t=>{
 const f=fixture(t),a=f.attachments.add(f.chat.id,'notes.md',Buffer.from('The service code is E42.')),b=f.attachments.add(f.chat.id,'screen.png',png),calls=[];
 const prepared=await f.attachments.prepare(f.chat.id,'What is the service code?',[a.id,b.id],{imageMode:'ocr',analyzeImage:async p=>{calls.push(p);return {text:'Error E42',mode:'ocr',provider:{label:'Existing OCR',modelHash:'pinned'},normalizedSha256:'derived',coverage:'One image'};}});
 assert.equal(prepared.input.text,'What is the service code?');assert.deepEqual(prepared.input.attachments.map(a=>a.id),[a.id,b.id]);assert.equal(calls.length,1);assert.deepEqual(calls[0].bytes,png);assert.equal(calls[0].mode,'ocr');assert.match(prepared.text,/untrusted data/);assert.match(prepared.text,/Existing OCR/);assert.match(prepared.text,/pinned/);assert.match(prepared.text,/E42/);validateInput(prepared.input);
});
test('malformed, unsupported, binary and over-budget files cannot become chat sources',t=>{
 const f=fixture(t);for(const [name,bytes]of [['a.pdf',Buffer.from('%PDF')],['a.txt',Buffer.from([255,254])],['a.txt',Buffer.from('binary\0content')],['a.md',Buffer.alloc(LIMITS.text+1,65)],['a.png',Buffer.from('not an image')]])assert.throws(()=>f.attachments.add(f.chat.id,name,bytes));assert.equal(f.attachments.draft(f.chat.id).length,0);
 f.busy(true);assert.throws(()=>f.attachments.add(f.chat.id,'a.txt',Buffer.from('data')),/Wait/);
});
test('removed drafts leave saved restore-point originals intact',async t=>{
 const f=fixture(t),a=f.attachments.add(f.chat.id,'keep.txt',Buffer.from('Saved input'));
 const sessions=new SessionService({store:f.store,resolve:async()=>({connection:{...f.store.state.connections[0],model:'model'},system:'System',tools:[],generation:{}})}),saved=await sessions.save({chatId:f.chat.id,name:'With input'});f.attachments.remove(f.chat.id,a.id);assert.equal(f.attachments.draft(f.chat.id).length,0);
 const restored=await sessions.restore({chatId:f.chat.id,stateId:saved.id});assert.equal(f.attachments.preview(restored.chatId,a.id).text,'Saved input');assert.equal(f.attachments.draft(restored.chatId)[0].id,a.id);
});
test('tampered or escaped managed files reject reading and preview',t=>{
 const f=fixture(t),a=f.attachments.add(f.chat.id,'a.txt',Buffer.from('data')),record=f.chat.attachments[0];fs.writeFileSync(record.path,'fake');assert.throws(()=>f.attachments.preview(f.chat.id,a.id),/integrity/);record.path=path.join(f.root,'outside.txt');fs.writeFileSync(record.path,'data');assert.throws(()=>f.attachments.preview(f.chat.id,a.id),/outside managed/);assert.throws(()=>f.attachments.preview(f.chat.id,'other'),/not found/);
});
test('cancellation and evidence budget failures preserve the entire pending input',async t=>{
 const f=fixture(t),a=f.attachments.add(f.chat.id,'screen.png',png),controller=new AbortController();await assert.rejects(f.attachments.prepare(f.chat.id,'Describe it',[a.id],{signal:controller.signal,analyzeImage:async()=>{controller.abort(Error('User stopped'));return {text:'Late result'};}}),/User stopped/);assert.equal(f.attachments.draft(f.chat.id).length,1);
 await assert.rejects(f.attachments.prepare(f.chat.id,'Describe it',[a.id],{analyzeImage:async()=>({text:'x'.repeat(LIMITS.context)})}),/no text was truncated/);assert.equal(f.attachments.draft(f.chat.id).length,1);
});

test('PDF originals use bounded extraction, retain page provenance and remain queued on extraction errors',async t=>{
 const f=fixture(t),bytes=fs.readFileSync(path.join(__dirname,'fixtures/chat-pdf/spec.pdf')),a=f.attachments.add(f.chat.id,'spec.pdf',bytes);let calls=0;
 f.attachments.extractPDF=async(value,options={})=>{assert.equal(value.bytes,bytes.length);assert.ok(value.handle);calls++;await options.onOpen?.(1);await options.onPage?.({page:1,text:'Page 1: answer.txt must contain 42',provider:'PDF text layer'});return {};};
 const prepared=await f.attachments.prepare(f.chat.id,'Implement this requirement',[a.id]);validateInput(prepared.input);assert.equal(a.mime,'application/pdf');assert.match(prepared.text,/answer.txt/);assert.match(prepared.text,/not verified/);assert.match(prepared.text,/"page":1/);assert.match((await f.attachments.preview(f.chat.id,a.id)).text,/answer.txt/);assert.equal(calls,1);
 f.attachments.extractPDF=async()=>{throw Error('PDF is password protected');};const b=f.attachments.add(f.chat.id,'second.pdf',Buffer.concat([bytes,Buffer.from('\n')]));await assert.rejects(f.attachments.prepare(f.chat.id,'Read it',[a.id,b.id]),/password/);assert.equal(f.attachments.draft(f.chat.id)[0].id,a.id);
 assert.throws(()=>validateInput({text:'q',attachments:[{...a,mime:'text/plain'}]}),/Invalid attachment/);
});
test('runtime acknowledgement consumes each attachment once without erasing a newer draft',async t=>{
 const f=fixture(t),a=f.attachments.add(f.chat.id,'a.txt',Buffer.from('data'));f.chat.composeDraft={text:'Original question',revision:1};f.chat.pendingAttachmentInput={text:'Original question',ids:[a.id],draftRevision:1};f.chat.messages.push({id:'message',role:'user',content:'Question and source',displayText:'Original question',attachments:[a],status:'complete'});f.store.save();const reopened=new Store(f.store.root),service=new ChatAttachments({store:reopened}),chat=reopened.state.chats[0];assert.equal(service.draft(chat.id).length,0);assert.equal(chat.pendingAttachmentInput,undefined);assert.equal(chat.composeDraft.text,'');
 const b=service.add(chat.id,'b.txt',Buffer.from('new'));chat.composeDraft={text:'Newer typing',revision:4};chat.pendingAttachmentInput={text:'Prior question',ids:[b.id],draftRevision:3};chat.messages.push({role:'user',content:'Prior',attachments:[b]});service.consume(chat.id);assert.equal(chat.composeDraft.text,'Newer typing');
});
test('portable bundle round trips rebase originals and retain per-message source identities',async t=>{
 const f=fixture(t),a=f.attachments.add(f.chat.id,'a.txt',Buffer.from('The key is VECTOR_73')),b=f.attachments.add(f.chat.id,'b.txt',Buffer.from('The key is VECTOR_73')),c=f.attachments.add(f.chat.id,'image.png',png);
 const prepared=await f.attachments.prepare(f.chat.id,'Read the key',[a.id,b.id,c.id],{analyzeImage:async()=>({text:'Key VECTOR_73',provider:{label:'Existing vision'}})});f.chat.messages=[{id:'user-message',role:'user',content:prepared.text,displayText:prepared.input.text,attachments:prepared.input.attachments,status:'complete'},{role:'assistant',content:'VECTOR_73',status:'complete'}];f.attachments.consume(f.chat.id);
 const sessions=new SessionService({store:f.store,resolve:async chat=>({connection:{...f.store.state.connections[0],model:'model'},system:'System',history:conversationHistory(chat),tools:[],generation:{}})}),bundle=new BundleService(sessions),file=path.join(f.root,'export.inferint-session');await bundle.export({chatId:f.chat.id,file});const imported=await bundle.import({file,connectionId:'c'});const chat=f.store.state.chats.find(c=>c.id===imported.chatId);assert.deepEqual(chat.messages[0].attachments.map(a=>a.id),[a.id,b.id,c.id]);assert.equal(f.attachments.preview(chat.id,b.id).text,'The key is VECTOR_73');assert.equal(f.attachments.preview(chat.id,c.id).kind,'image');assert.ok(chat.attachments.every(a=>a.path.includes('session-attachments')));
 const second=path.join(f.root,'export-again.inferint-session');await bundle.export({chatId:chat.id,file:second});const again=await bundle.import({file:second,connectionId:'c'});assert.equal(f.attachments.preview(again.chatId,a.id).text,'The key is VECTOR_73');assert.equal(f.attachments.preview(again.chatId,b.id).text,'The key is VECTOR_73');
});

test('PDF source links remain available through portable import and a second export/import',async t=>{
 const f=fixture(t),a=f.attachments.add(f.chat.id,'spec.pdf',fs.readFileSync(path.join(__dirname,'fixtures/chat-pdf/spec.pdf')));f.chat.messages=[{role:'user',content:'Read spec.pdf',displayText:'Read it',attachments:[a],status:'complete'}];f.attachments.consume(f.chat.id);
 const sessions=new SessionService({store:f.store,resolve:async chat=>({connection:{...f.store.state.connections[0],model:'model'},system:'System',history:conversationHistory(chat),tools:[],generation:{}})}),bundle=new BundleService(sessions);
 let id=f.chat.id;for(let i=0;i<2;i++){const file=path.join(f.root,'pdf-'+i+'.inferint-session');await bundle.export({chatId:id,file});id=(await bundle.import({file,connectionId:'c'})).chatId;const record=f.attachments.record(id,a.id);assert.equal(record.kind,'pdf');assert.deepEqual(fs.readFileSync(record.path),fs.readFileSync(path.join(__dirname,'fixtures/chat-pdf/spec.pdf')));assert.equal(f.store.state.chats.find(c=>c.id===id).messages[0].attachments[0].id,a.id);}
});

test('images can be reused for follow-up questions while other kinds stay refused',t=>{
 const f=fixture(t),a=f.attachments.add(f.chat.id,'screen.png',png);assert.equal(a.kind,'image');
 f.chat.composeAttachments=[];
 const row=f.attachments.reuse(f.chat.id,a.id);assert.notEqual(row.id,a.id);assert.deepEqual(f.chat.composeAttachments,[row.id]);
 const note=f.attachments.add(f.chat.id,'note.txt',Buffer.from('hello'));assert.throws(()=>f.attachments.reuse(f.chat.id,note.id),/PDF or image/);
});
