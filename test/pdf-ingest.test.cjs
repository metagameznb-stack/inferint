'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {Store}=require('../src/core.cjs'),{ChatAttachments,LIMITS}=require('../src/chat/attachments.cjs'),{PdfIndex}=require('../src/chat/pdf-index.cjs'),{range,copyPDF}=require('../src/chat/pdf-files.cjs'),{PDF,estimate}=require('../src/chat/pdf-policy.cjs');
const specimen=fs.readFileSync(path.join(__dirname,'fixtures/chat-pdf/spec.pdf'));
function fixture(t,extract){const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-pdf-ingest-')),store=new Store(path.join(root,'data')),chat=store.newChat('c','m'),attachments=new ChatAttachments({store,extractPDF:extract});t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return {root,store,chat,attachments};}
test('disk index checkpoints pages, selects distant matching excerpts and exposes sampling honestly',t=>{
 const f=fixture(t),sha='a'.repeat(64);let index=new PdfIndex(f.root,sha);index.begin(120);for(let page=1;page<=120;page++)index.append({page,text:('Ordinary page material. '.repeat(180))+(page===113?' NEEDLE_ZEBRA_813 specific answer.':''),provider:'Text layer'});index.finish();let result=index.select('Find NEEDLE_ZEBRA_813',5000);assert.match(result.text,/Page 113/);assert.match(result.text,/NEEDLE_ZEBRA_813/);assert.equal(result.index.partialSelection,true);assert.match(result.coverage,/Only selected excerpts/);const overview=index.select('Summarize this document',5000);assert.equal(overview.index.selection,'sampled overview');assert.ok(overview.index.excerptPages.some(p=>p>1));index.close();index=new PdfIndex(f.root,sha);assert.equal(index.state().done,120);assert.equal(index.state().complete,true);index.close();
});
test('cancelled PDF work resumes at the next durable page and cached questions do not rerun extraction',async t=>{
 const processed=[],controller=new AbortController();let fail=true;
 const f=fixture(t,async(_source,options)=>{await options.onOpen(4);for(let page=options.startPage;page<=4;page++){processed.push(page);await options.onPage({page,text:'PDF page '+page+' reference.',provider:'Text layer'});if(fail&&page===2){fail=false;controller.abort(Error('User stopped'));options.signal.throwIfAborted();}}return {};});
 const a=f.attachments.add(f.chat.id,'spec.pdf',specimen);await assert.rejects(f.attachments.prepare(f.chat.id,'Read reference',[a.id],{signal:controller.signal}),/User stopped/);assert.equal(f.attachments.draft(f.chat.id).length,1);
 const next=await f.attachments.prepare(f.chat.id,'Read reference',[a.id]);assert.deepEqual(processed,[1,2,3,4]);assert.match(next.text,/PDF page 4/);await f.attachments.prepare(f.chat.id,'A different question',[a.id]);assert.deepEqual(processed,[1,2,3,4]);
 f.chat.messages.push({role:'user',content:next.text,attachments:next.input.attachments});f.attachments.consume(f.chat.id);const reused=f.attachments.reuse(f.chat.id,a.id);assert.notEqual(reused.id,a.id);assert.equal(f.attachments.record(f.chat.id,reused.id).path,f.attachments.record(f.chat.id,a.id).path);await f.attachments.prepare(f.chat.id,'Another question',[reused.id]);assert.deepEqual(processed,[1,2,3,4]);
});
test('PDF import streams, reports progress, rejects mutations and retains no failed draft',async t=>{
 const f=fixture(t),source=path.join(f.root,'source.pdf');fs.writeFileSync(source,Buffer.concat([specimen,Buffer.alloc(3*PDF.range)]));let progress=0;const a=await f.attachments.addFile(f.chat.id,source,{onProgress:()=>progress++});assert.ok(progress>=3);assert.equal(a.bytes,fs.statSync(source).size);assert.equal(a.sha256,crypto.createHash('sha256').update(fs.readFileSync(source)).digest('hex'));assert.throws(()=>f.attachments.read(f.chat.id,a.id),/bounded/);
 const controller=new AbortController();await assert.rejects(f.attachments.addFile(f.chat.id,source,{signal:controller.signal,onProgress:()=>controller.abort(Error('Stop copy'))}),/Stop copy/);assert.equal(f.attachments.draft(f.chat.id).length,1);assert.equal(f.attachments.imports.size,0);assert.equal(fs.readdirSync(path.join(f.store.root,'chat-inputs',f.chat.id),{recursive:true}).filter(p=>p.endsWith('.partial')).length,0);
 await assert.rejects(f.attachments.addFile(f.chat.id,source,{onProgress:()=>fs.appendFileSync(source,'changed')}),/changed while importing/);assert.equal(f.attachments.draft(f.chat.id).length,1);
});
test('bounded range reads accept exactly 1 MiB and reject escapes, full reads and oversized ranges',async t=>{
 const f=fixture(t),file=path.join(f.root,'data.bin');fs.writeFileSync(file,Buffer.alloc(2*PDF.range,42));const handle=await fs.promises.open(file,'r');try{assert.equal((await range(handle,2*PDF.range,'bytes=0-'+(PDF.range-1))).data.length,PDF.range);for(const header of [null,'bytes=0-','bytes=-1-2','bytes=0-'+PDF.range,'bytes=0-9999999999','bytes=2-1','bytes=0-2,4-5'])assert.equal(await range(handle,2*PDF.range,header),null);}finally{await handle.close();}
});
test('2 GiB references are valid, larger inputs fail before copying, and disk exhaustion is explicit',async t=>{
 const f=fixture(t),{validateInput}=require('../src/chat/attachments.cjs'),ref={id:crypto.randomUUID(),name:'large.pdf',kind:'pdf',mime:'application/pdf',bytes:PDF.bytes,sha256:'f'.repeat(64)};validateInput({text:'Q',attachments:[ref]});assert.equal(LIMITS.pdf,2*1024**3);assert.throws(()=>validateInput({text:'Q',attachments:[{...ref,bytes:PDF.bytes+1}]}));
 const oversized=path.join(f.root,'too-large.bin'),fd=fs.openSync(oversized,'w');fs.ftruncateSync(fd,PDF.bytes+1);fs.closeSync(fd);await assert.rejects(copyPDF(oversized,path.join(f.root,'unused.pdf')),/2 GiB/);assert.equal(fs.existsSync(path.join(f.root,'unused.pdf.partial')),false);
 const source=path.join(f.root,'source.pdf');fs.writeFileSync(source,specimen);const original=fs.statfsSync;fs.statfsSync=()=>({bavail:0,bsize:4096});try{await assert.rejects(copyPDF(source,path.join(f.root,'disk-full.pdf')),/free disk/);}finally{fs.statfsSync=original;}
 assert.equal(estimate(PDF.bytes).parserAddressSpaceBytes,PDF.bytes);assert.equal(estimate(PDF.bytes).copyBufferBytes,PDF.range);
});
test('tampered PDF originals cannot reuse a previously completed text index',async t=>{
 const f=fixture(t,async(_source,o)=>{await o.onOpen(1);await o.onPage({page:1,text:'Original evidence',provider:'Text layer'});return {};});const a=f.attachments.add(f.chat.id,'spec.pdf',specimen);await f.attachments.prepare(f.chat.id,'Question',[a.id]);const file=f.attachments.record(f.chat.id,a.id).path,bytes=fs.readFileSync(file);bytes[30]^=1;fs.writeFileSync(file,bytes);await assert.rejects(f.attachments.prepare(f.chat.id,'Question',[a.id]),/integrity/);
});

test('mutation during extraction invalidates committed pages instead of poisoning the source hash cache',async t=>{
 let file;const f=fixture(t,async(_source,o)=>{await o.onOpen(1);await o.onPage({page:1,text:'Potentially stale evidence',provider:'Text layer'});const bytes=fs.readFileSync(file);bytes[30]^=1;fs.writeFileSync(file,bytes);return {};});const a=f.attachments.add(f.chat.id,'spec.pdf',specimen);file=f.attachments.record(f.chat.id,a.id).path;await assert.rejects(f.attachments.prepare(f.chat.id,'Question',[a.id]),/invalidated/);const index=new PdfIndex(path.join(f.store.root,'chat-inputs'),a.sha256);assert.equal(index.state().done,0);assert.equal(index.state().complete,false);index.close();
});

test('reimporting identical PDF bytes shares the verified immutable original',async t=>{
 const f=fixture(t),source=path.join(f.root,'source.pdf');fs.writeFileSync(source,specimen);const a=await f.attachments.addFile(f.chat.id,source),b=await f.attachments.addFile(f.chat.id,source);assert.notEqual(a.id,b.id);assert.equal(f.attachments.record(f.chat.id,a.id).path,f.attachments.record(f.chat.id,b.id).path);assert.equal(fs.readdirSync(path.join(f.store.root,'chat-inputs',f.chat.id),{recursive:true}).filter(p=>p.endsWith('.pdf')).length,1);
});

test('restart removes only interrupted PDF copies and preserves committed originals',t=>{
 const f=fixture(t),a=f.attachments.add(f.chat.id,'spec.pdf',specimen),original=f.attachments.record(f.chat.id,a.id).path,partial=original+'.partial';fs.writeFileSync(partial,'Uncommitted copy');new ChatAttachments({store:f.store});assert.equal(fs.existsSync(partial),false);assert.deepEqual(fs.readFileSync(original),specimen);
});

test('a failed duplicate-import commit never removes the shared original or registers another input',async t=>{
 const f=fixture(t),source=path.join(f.root,'source.pdf');fs.writeFileSync(source,specimen);const a=await f.attachments.addFile(f.chat.id,source),original=f.attachments.record(f.chat.id,a.id).path;f.store.save=()=>{throw Error('Save failed');};await assert.rejects(f.attachments.addFile(f.chat.id,source),/Save failed/);assert.deepEqual(fs.readFileSync(original),specimen);assert.equal(f.chat.attachments.length,1);assert.deepEqual(f.chat.composeAttachments,[a.id]);
});
