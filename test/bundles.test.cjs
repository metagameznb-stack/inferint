'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {pipeline}=require('node:stream/promises');
const yazl=require('yazl');
const core=require('../src/core.cjs');
const {SessionService}=require('../src/sessions/service.cjs');
const {NativeSlots,fileHash,digest}=require('../src/sessions/native-slots.cjs');
const {BundleService}=require('../src/sessions/bundle.cjs');

function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-bundle-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const store=new core.Store(root);store.state.connections=[{id:'destination',base:'http://127.0.0.1:1234',kind:'llama.cpp',secret:'NEVER_EXPORT_CREDENTIAL',models:[{id:'model'}]}];
 const chat=store.newChat('destination','model');chat.messages=[{role:'user',content:'Keep the original',status:'complete'},{role:'assistant',content:'Saved',status:'complete'}];
 const sessions=new SessionService({store,resolve:async()=>({connection:{...store.state.connections[0],model:'model'},system:'Instructions',history:core.conversationHistory(chat),tools:[],generation:{},compression:{enabled:false,threshold:0.8}})});
 const bundle=new BundleService(sessions),file=path.join(root,'session.inferint-session');return {root,store,chat,sessions,bundle,file};
}
async function rewrite(file,modify){
 const yauzl=require('yauzl');const zip=await new Promise((r,j)=>yauzl.open(file,{lazyEntries:true},(e,z)=>e?j(e):r(z)));
 const parts=[];await new Promise((r,j)=>{zip.on('error',j);zip.on('end',r);zip.on('entry',entry=>zip.openReadStream(entry,(e,s)=>{if(e)return j(e);const chunks=[];s.on('data',c=>chunks.push(c));s.on('error',j);s.on('end',()=>{parts.push([entry.fileName,Buffer.concat(chunks)]);zip.readEntry();});}));zip.readEntry();});
 modify(parts);const out=new yazl.ZipFile();for(const [name,data]of parts)out.addBuffer(data,name,{compress:false});const writing=pipeline(out.outputStream,fs.createWriteStream(file));out.end({forceZip64Format:true});await writing;
}

test('ZIP64 portable round trip preserves source, recipe, inline media and interrupted work without credentials or replay',async t=>{
 const f=fixture(t);f.chat.messages.push({role:'assistant',content:'Partial',status:'interrupted'},{role:'user',content:[{type:'image_url',image_url:{url:'data:image/png;base64,AABB'}}],status:'complete'});
 const original=JSON.stringify(f.chat);await f.bundle.export({chatId:f.chat.id,file:f.file});
 const data=fs.readFileSync(f.file);assert.ok(data.includes(Buffer.from([0x50,0x4b,0x06,0x06])));assert.ok(!data.includes(Buffer.from('NEVER_EXPORT_CREDENTIAL')));
 const r=await f.bundle.import({file:f.file,connectionId:'destination'}),chat=f.sessions.chat(r.chatId),state=f.sessions.read(r.chatId,r.stateId);
 assert.notEqual(chat.id,f.chat.id);assert.equal(JSON.stringify(f.chat),original);assert.deepEqual(chat.messages,f.chat.messages);assert.equal(state.configuration.system,'Instructions');assert.ok(state.configuration.history.length);assert.equal(r.nativeIncluded,false);assert.equal(chat.lastSessionRestore.mode,'rebuild');
});
test('generated files are bundled by content and recovered as attachments without overwriting originals',async t=>{
 const f=fixture(t),source=path.join(f.root,'outputs','report.txt');fs.mkdirSync(path.dirname(source));fs.writeFileSync(source,'Important output');
 f.chat.messages.push({role:'tool',content:JSON.stringify({created:true,path:source}),tool_call_id:'archived',status:'complete'});
 await f.bundle.export({chatId:f.chat.id,file:f.file});fs.unlinkSync(source);
 const r=await f.bundle.import({file:f.file,connectionId:'destination'}),chat=f.sessions.chat(r.chatId);
 assert.equal(fs.readFileSync(chat.bundleAttachments[0].path,'utf8'),'Important output');assert.equal(fs.existsSync(source),false);
 const reexport=path.join(f.root,'again.inferint-session');await f.bundle.export({chatId:r.chatId,stateId:r.stateId,file:reexport});
});
test('missing attachment aborts export and preserves an existing destination file',async t=>{
 const f=fixture(t);f.chat.attachments=[{path:path.join(f.root,'missing')}];fs.writeFileSync(f.file,'existing backup');
 await assert.rejects(f.bundle.export({chatId:f.chat.id,file:f.file}),/ENOENT/);assert.equal(fs.readFileSync(f.file,'utf8'),'existing backup');
});
test('compression archive chains and their original generated files survive import and re-export',async t=>{
 const f=fixture(t),archive=path.join(f.root,'archives','before.json'),output=path.join(f.root,'outputs','earlier.txt');
 fs.mkdirSync(path.dirname(archive));fs.mkdirSync(path.dirname(output));fs.writeFileSync(output,'Earlier generated file');
 fs.writeFileSync(archive,JSON.stringify({messages:[{role:'user',content:'Original unabridged turn',status:'complete'},{role:'tool',content:JSON.stringify({created:true,path:output}),status:'complete'}]}));
 f.chat.summary='Earlier conversation summarized';f.chat.lastCompression={archive};
 await f.bundle.export({chatId:f.chat.id,file:f.file});
 const r=await f.bundle.import({file:f.file,connectionId:'destination'}),chat=f.sessions.chat(r.chatId);
 assert.equal(chat.bundleAttachments.length,2);assert.ok(chat.bundleAttachments.some(a=>fs.readFileSync(a.path,'utf8').includes('Original unabridged turn')));
 fs.unlinkSync(archive);fs.unlinkSync(output);
 await f.bundle.export({chatId:r.chatId,stateId:r.stateId,file:path.join(f.root,'reexport.inferint-session')});
});
test('missing compression archive prevents a falsely complete portable export',async t=>{
 const f=fixture(t);f.chat.lastCompression={archive:path.join(f.root,'archives','missing.json')};
 await assert.rejects(f.bundle.export({chatId:f.chat.id,file:f.file}),/ENOENT/);
});
test('external images cannot silently masquerade as self-contained portable sessions',async t=>{
 const f=fixture(t);f.chat.messages.push({role:'user',content:[{type:'image_url',image_url:{url:'https://example.com/image.png'}}],status:'complete'});
 await assert.rejects(f.bundle.export({chatId:f.chat.id,file:f.file}),/External image/);
});
test('corrupt required checkpoint rejects import without adding conversations',async t=>{
 const f=fixture(t);await f.bundle.export({chatId:f.chat.id,file:f.file});await rewrite(f.file,parts=>{parts.find(p=>p[0]==='checkpoint.json')[1]=Buffer.from('{}');});
 await assert.rejects(f.bundle.import({file:f.file,connectionId:'destination'}),/required|hash/);assert.equal(f.store.state.chats.length,1);
});
test('unsafe or unlisted archive entries are rejected before writing any imported files',async t=>{
 const f=fixture(t);await f.bundle.export({chatId:f.chat.id,file:f.file});await rewrite(f.file,parts=>parts.push(['unexpected.txt',Buffer.from('bad')]));
 await assert.rejects(f.bundle.import({file:f.file,connectionId:'destination'}),/unsafe/);assert.equal(f.store.state.chats.length,1);
});
test('duplicate entries and future schemas are rejected',async t=>{
 const f=fixture(t);await f.bundle.export({chatId:f.chat.id,file:f.file});await rewrite(f.file,parts=>parts.push(parts.find(p=>p[0]==='checkpoint.json')));
 await assert.rejects(f.bundle.import({file:f.file,connectionId:'destination'}),/duplicate/);
 await f.bundle.export({chatId:f.chat.id,file:f.file});await rewrite(f.file,parts=>{const m=parts.find(p=>p[0]==='manifest.json'),v=JSON.parse(m[1]);v.minimumReader=99;m[1]=Buffer.from(JSON.stringify(v));});
 await assert.rejects(f.bundle.import({file:f.file,connectionId:'destination'}),/schema/);
});
async function withNative(f){
 const s=await f.sessions.save({chatId:f.chat.id}),state=f.sessions.read(f.chat.id,s.id),filename='inferint-session-'+crypto.randomUUID()+'.bin',file=f.sessions.native.file(filename);
 fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,'opaque engine state');
 state.native={status:'saved',filename,fingerprint:'test-only',tokens:12,...await fileHash(file)};
 state.integrity=digest({conversation:state.conversation,configuration:state.configuration,native:state.native});core.atomic(f.sessions.file(f.chat.id,s.id),state);return s.id;
}
test('native state imports under a fresh private filename and is not loaded automatically',async t=>{
 const f=fixture(t),stateId=await withNative(f);await f.bundle.export({chatId:f.chat.id,stateId,file:f.file,includeCache:true});
 const r=await f.bundle.import({file:f.file,connectionId:'destination'}),state=f.sessions.read(r.chatId,r.stateId);
 assert.equal(r.nativeIncluded,true);assert.equal(fs.readFileSync(f.sessions.native.file(state.native.filename),'utf8'),'opaque engine state');assert.equal(f.sessions.routes.size,0);
});
test('missing or corrupt optional native payload falls back to portable conversation',async t=>{
 const f=fixture(t),stateId=await withNative(f);await f.bundle.export({chatId:f.chat.id,stateId,file:f.file,includeCache:true});
 await rewrite(f.file,parts=>{const native=parts.find(p=>p[0]==='native/state.bin');native[1]=Buffer.alloc(native[1].length,0);});
 let r=await f.bundle.import({file:f.file,connectionId:'destination'});assert.equal(r.nativeIncluded,false);assert.ok(r.warnings.length);assert.equal(f.sessions.chat(r.chatId).messages.length,2);
 await rewrite(f.file,parts=>parts.splice(parts.findIndex(p=>p[0]==='native/state.bin'),1));
 const prior=fs.promises.statfs;fs.promises.statfs=async()=>({bavail:2*64*1024**2+512*1024**2+fs.statSync(f.store.file).size,bsize:1});
 try{r=await f.bundle.import({file:f.file,connectionId:'destination'});assert.equal(r.nativeIncluded,false);assert.ok(r.warnings.length);}finally{fs.promises.statfs=prior;}
});
test('failed durable import rolls back memory and removes checkpoint and payload files',async t=>{
 const f=fixture(t),stateId=await withNative(f);await f.bundle.export({chatId:f.chat.id,stateId,file:f.file,includeCache:true});
 const before=fs.readdirSync(f.sessions.native.root);f.store.save=()=>{throw Error('Disk full');};
 await assert.rejects(f.bundle.import({file:f.file,connectionId:'destination'}),/Disk full/);assert.equal(f.store.state.chats.length,1);assert.deepEqual(fs.readdirSync(f.sessions.native.root),before);
});
test('native restore routing is discarded if conversation history changes and missing telemetry remains unverified',async t=>{
 const f=fixture(t);f.sessions.native.describe=async()=>({available:true,fingerprint:'same'});
 f.sessions.routes.set(f.chat.id,{fingerprint:'same',system:'Instructions',historyHash:require('../src/sessions/service.cjs').historyHash(f.chat)});
 f.chat.messages.push({role:'user',content:'Changed',status:'complete'});assert.deepEqual(await f.sessions.requestOptions(f.chat,{},'Instructions'),{});
 f.chat.lastSessionRestore={mode:'native'};f.sessions.completed(f.chat,{});assert.equal(f.chat.lastSessionRestore.mode,'unverified');
});

test('a project conversation bundles its library record and source assets, restores fresh IDs, and can be re-exported',async t=>{
 const f=fixture(t),kit=require('./fixtures/portable-kit.cjs').seed(f.store);
 await f.bundle.export({chatId:f.chat.id,file:f.file});const checked=await f.bundle.inspect(f.file);assert.equal(checked.manifest.minimumReader,2);assert.equal(checked.manifest.attachments[0].entry.startsWith('project-files/'),true);assert.equal([...checked.listed.keys()].filter(k=>/^(attachments|project-files)\//.test(k)).length,1);checked.archive.zip.close();
 const destination=fixture(t),result=await destination.bundle.import({file:f.file,connectionId:'destination'}),chat=destination.sessions.chat(result.chatId);
 const projects=new(require('../src/projects/service.cjs').ProjectSpecs)({store:destination.store}),p=projects.get(chat.projectId);
 assert.notEqual(chat.projectId,kit.id);assert.equal(chat.projectRestore.status,'review-required');assert.equal(p.inputs[0].chatId,chat.id);assert.equal(new(require('../src/chat/attachments.cjs').ChatAttachments)({store:destination.store}).preview(chat.id,p.inputs[0].attachments[0].id).text,'Original submitted specification');assert.equal(chat.bundleAttachments[0].path,chat.attachments[0].path);
 assert.equal(fs.readFileSync(path.join(destination.root,...p.portability.sources[0].path.split('/')),'utf8'),'Original submitted specification');assert.equal(p.acceptance,null);assert.equal(p.portability.progress.T001.status,'done');
 assert.equal(fs.existsSync(path.join(destination.root,'sprite-display')),false);
 const again=path.join(destination.root,'again.inferint-session');await destination.bundle.export({chatId:chat.id,stateId:result.stateId,file:again});
 const third=fixture(t),second=await third.bundle.import({file:again,connectionId:'destination'}),p2=new(require('../src/projects/service.cjs').ProjectSpecs)({store:third.store}).get(third.sessions.chat(second.chatId).projectId);
 assert.equal(fs.existsSync(IOPath(third.root,p2.portability.archive+'/previous/checks.json')),true);
 function IOPath(root,name){return path.join(root,...name.split('/'));}
});

test('legacy project bundles detach missing references visibly and cannot revive an old project task',async t=>{
 const f=fixture(t);await f.bundle.export({chatId:f.chat.id,file:f.file});
 await rewrite(f.file,parts=>{const checkpoint=parts.find(p=>p[0]==='checkpoint.json'),state=JSON.parse(checkpoint[1]);state.conversation.projectId=crypto.randomUUID();state.integrity=digest({conversation:state.conversation,configuration:state.configuration,native:state.native});checkpoint[1]=Buffer.from(JSON.stringify(state));const manifest=JSON.parse(parts.find(p=>p[0]==='manifest.json')[1]),row=manifest.files.find(f=>f.path==='checkpoint.json');row.bytes=checkpoint[1].length;row.sha256=crypto.createHash('sha256').update(checkpoint[1]).digest('hex');parts.find(p=>p[0]==='manifest.json')[1]=Buffer.from(JSON.stringify(manifest));});
 const result=await f.bundle.import({file:f.file,connectionId:'destination'}),chat=f.sessions.chat(result.chatId);assert.equal(chat.projectId,undefined);assert.equal(chat.projectRestore.status,'missing');assert.match(result.warnings.join(),/not included/);
});

test('missing or corrupted required project payload cannot create a conversation or project',async t=>{
 const f=fixture(t);require('./fixtures/portable-kit.cjs').seed(f.store);await f.bundle.export({chatId:f.chat.id,file:f.file});
 await rewrite(f.file,parts=>{const p=parts.find(p=>p[0].startsWith('project-data/'));p[1]=Buffer.from('corrupt');});
 const destination=fixture(t),before=destination.store.state.chats.length;await assert.rejects(destination.bundle.import({file:f.file,connectionId:'destination'}),/required|mismatch/);assert.equal(destination.store.state.chats.length,before);assert.equal(fs.existsSync(path.join(destination.root,'projects')),false);
});

test('insufficient space rejects session staging before creating imported projects or conversations',async t=>{const f=fixture(t);require('./fixtures/portable-kit.cjs').seed(f.store);await f.bundle.export({chatId:f.chat.id,file:f.file});const destination=fixture(t),prior=fs.promises.statfs;fs.promises.statfs=async()=>({bavail:1,bsize:1});try{await assert.rejects(destination.bundle.import({file:f.file,connectionId:'destination'}),/Insufficient disk space/);assert.equal(destination.store.state.chats.length,1);assert.equal(fs.existsSync(path.join(destination.root,'projects')),false);assert.equal(fs.readdirSync(destination.root).some(n=>n.startsWith('.bundle-import-')),false);}finally{fs.promises.statfs=prior;}});
