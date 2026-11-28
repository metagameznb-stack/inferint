'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const structure=require('../src/memory/structure.cjs'),{RuntimeStore}=require('../src/runtime/store.cjs');
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-structure-')),key=crypto.randomBytes(32).toString('hex');let runtime=new RuntimeStore({root,assetKey:key});runtime.configure({feature:'memory',provider:'memory.local',enabled:true,expectedRevision:runtime.revision('memory')});const space=runtime.memory.create({name:'General text'}),chatId=crypto.randomUUID();runtime.memory.select({chatId,spaceIds:[space.id]});t.after(()=>{runtime.close();fs.rmSync(root,{recursive:true,force:true});});return {root,space,chatId,get memory(){return runtime.memory;},get runtime(){return runtime;},restart(){runtime.close();runtime=new RuntimeStore({root,assetKey:key});}};}
const add=(f,title,text,space=f.space,sourceId)=>f.memory.importText({spaceId:space.id,title,text,expectedRevision:f.memory.space(space.id).revision,provenance:{kind:'note'},...(sourceId?{sourceId}:{})});
const search=(f,query)=>f.memory.tool({name:'cap_memory_search',args:{query},chatId:f.chatId,revision:f.memory.context(f.chatId).revision});
function citations(f,result){assert.ok(result.evidence.length<=8);for(const e of result.evidence){const s=f.memory.source(e.spaceId,e.sourceId);assert.equal(e.text,s.text.slice(e.start,e.end));assert.equal(e.sha256,s.sha256);assert.equal(new URL(e.citationUrl).searchParams.get('offset'),String(e.start));}}

test('paragraph and definition boundaries remain intact across an ordinary chunk boundary',()=>{
 const body='1.1 Retention\n'+('Keep records. '.repeat(90))+'\n\n1.2 Exceptions\n'+('Unless approved. '.repeat(65))+'\n\n1.3 Review\nReview yearly.';
 const layout=structure.analyze(body),chunks=structure.split(body,layout);assert.ok(chunks.length>1);for(const block of layout.blocks)if(block.end-block.start<=structure.MAX_CHUNK)assert.ok(chunks.some(c=>c.start<=block.start&&c.end>=block.end));assert.equal(chunks.map(c=>c.text).join(''),body);
});
test('long prose and fenced code retain complete source coverage and Unicode boundaries within budgets',()=>{
 for(const body of [('日本語 🐕 paragraph without breaks. ').repeat(400),'# Example\n\n```txt\n'+('value_1 = 🐕\n').repeat(500)+'```\n\nAfter code.']){
  const covered=new Uint8Array(body.length),chunks=structure.split(body);assert.ok(chunks.length>1);for(const c of chunks){assert.equal(c.text,body.slice(c.start,c.end));assert.ok(c.text.length<=structure.MAX_CHUNK);assert.equal(/^[\uDC00-\uDFFF]/.test(c.text),false);assert.equal(/[\uD800-\uDBFF]$/.test(c.text),false);covered.fill(1,c.start,c.end);}assert.ok(covered.every(Boolean));
 }
});
test('headings and references inside fenced examples do not become document links',()=>{
 const layout=structure.analyze('# Real heading\n\n```md\n# Fake heading\nSee section 9.9.\n```\n\nA normal sentence.');assert.equal(layout.headings.length,1);assert.equal(layout.blocks.find(b=>b.code).refs.length,0);assert.equal(layout.anchors.has('a'),false);
});
test('dense structured text has bounded metadata while the remaining source stays fully searchable',()=>{
 const body=Array.from({length:6000},(_,i)=>'ITEM-'+(i+1)+': A complete entry.').join('\n\n'),layout=structure.analyze(body),chunks=structure.split(body,layout),coverage=new Uint8Array(body.length);assert.ok(layout.blocks.length<=structure.MAX_BLOCKS+1);assert.ok(layout.blocks.some(b=>b.opaque));for(const c of chunks)coverage.fill(1,c.start,c.end);assert.ok(coverage.every(Boolean));assert.equal(chunks.at(-1).end,body.length);
});
test('exact section numbers select definitions rather than mentions or identifier prefixes',t=>{
 const f=fixture(t);add(f,'Mentions','A discussion mentions 4.2 repeatedly without defining it. '.repeat(70));const target=add(f,'Policy','4.2 Retention\nKeep audit records for seven years.\n\n4.20 Other retention\nKeep scratch notes for one day.');const result=search(f,'What does section 4.2 require?');assert.equal(result.evidence[0].sourceId,target.sourceId);assert.ok(result.evidence[0].identifierMatches.includes('4.2'));assert.match(result.evidence[0].text,/seven years/);assert.doesNotMatch(result.evidence[0].text,/one day/);citations(f,result);
});
test('ticket IDs and configuration keys are handled without domain-specific labels',t=>{
 const f=fixture(t);add(f,'Mention','See REQ-420 for a different issue.');const target=add(f,'Operations','REQ-42: Retry only temporary failures.\n\nretry_timeout = 30 seconds before reconnecting.');for(const query of ['What is REQ-42?','Explain retry_timeout']){const answer=search(f,query);assert.equal(answer.evidence[0].sourceId,target.sourceId);assert.ok(answer.evidence[0].identifierMatches.length);citations(f,answer);}assert.deepEqual(structure.identifiers('REQ-42 does not mean REQ-420'),['req-42','req-420']);
});
test('explicit section references bring bounded cited context across sources in the same space',t=>{
 const f=fixture(t);add(f,'Recovery note','REC-18: Restart the gateway following the approved process. See section 7.2.');const linked=add(f,'Runbook','7.2 Gateway recovery\nDisconnect power for thirty seconds before reconnecting.');const result=search(f,'REC-18');const context=result.evidence.find(e=>e.sourceId===linked.sourceId);assert.ok(context);assert.match(context.text,/thirty seconds/);assert.equal(context.retrievalRole,'explicit-reference');citations(f,result);
});
test('Markdown fragment links include the linked heading and its text',t=>{
 const f=fixture(t);add(f,'Manual','# Deploy\n\nDEP-8: Before rollout read [Recovery](#recovery).\n\n'+('Unrelated overview. '.repeat(200))+'\n\n# Recovery\n\nRestore the last verified release before restarting services.');const result=search(f,'DEP-8');const linked=result.evidence.find(e=>e.retrievalRole==='explicit-reference');assert.ok(linked);assert.match(linked.text,/last verified release/);citations(f,result);
});
test('references are one hop, bounded, and ambiguous destinations are left unresolved',t=>{
 const f=fixture(t);add(f,'Start','INC-20: Investigate this alarm. See section 5.1.');add(f,'Version A','5.1 First definition\nDestination A.');add(f,'Version B','5.1 Second definition\nDestination B.');let result=search(f,'INC-20');assert.equal(result.evidence.some(e=>e.retrievalRole==='explicit-reference'),false);
 const s=add(f,'Chain','INC-21: See section 6.1.\n\n'+('padding. '.repeat(500))+'\n\n6.1 First hop\nSee section 6.2.\n\n'+('padding. '.repeat(500))+'\n\n6.2 Second hop\nDo not automatically chase this.');result=search(f,'INC-21');assert.ok(result.evidence.some(e=>e.retrievalRole==='explicit-reference'&&/First hop/.test(e.text)));assert.equal(result.evidence.some(e=>e.retrievalRole==='explicit-reference'&&/Second hop/.test(e.text)),false);citations(f,result);
});
test('a source reference cannot open another selected space or an unselected source',t=>{
 const f=fixture(t);add(f,'Start','OPS-33: See section 8.7 for the secret.');const other=f.memory.create({name:'Other space'}),secret=add(f,'Private','8.7 Hidden procedure\nSECRET_CROSS_SPACE',other);for(const selected of [[f.space.id],[f.space.id,other.id]]){f.memory.select({chatId:f.chatId,spaceIds:selected});const result=search(f,'OPS-33');assert.equal(result.evidence.some(e=>e.sourceId===secret.sourceId&&e.retrievalRole==='explicit-reference'),false);}f.memory.select({chatId:f.chatId,spaceIds:[f.space.id]});assert.equal(JSON.stringify(search(f,'section 8.7')).includes('SECRET_CROSS_SPACE'),false);
});
test('supersession, forgetting and restart rebuild derived layouts without stale excerpts',t=>{
 const f=fixture(t),source=add(f,'Release policy','2.1 Release\nOld release instructions.');assert.match(search(f,'section 2.1').evidence[0].text,/Old/);const revised=add(f,'Release policy','2.1 Release\nNew verified instructions.',f.space,source.sourceId);assert.doesNotMatch(JSON.stringify(search(f,'section 2.1')),/Old release/);f.restart();assert.match(search(f,'section 2.1').evidence[0].text,/New verified/);f.memory.forget({spaceId:f.space.id,sourceId:revised.sourceId,expectedRevision:f.memory.space(f.space.id).revision});assert.equal(search(f,'section 2.1').evidence.length,0);
});
test('old fixed-window chunks can gain complete paragraph context without rewriting stored vectors or sources',t=>{
 const f=fixture(t),body='2.4 An explanation '+('with details. '.repeat(180))+'\n\n2.5 Next subject\nKeep separate.',s=add(f,'Existing manual',body),entry=f.memory.structured.catalog(f.space.id).find(e=>e.source.id===s.sourceId),source=f.memory.source(f.space.id,s.sourceId),hit=f.memory.evidence(f.space.id,source,'legacy-chunk',{start:400,end:1600,text:body.slice(400,1600)},{generationId:'legacy-generation'});const expanded=f.memory.structured.expand(hit);assert.equal(expanded.start,0);assert.match(expanded.text,/with details/);assert.equal(expanded.generationId,'legacy-generation');assert.deepEqual(expanded.matchedSpan,{start:400,end:1600});assert.ok(expanded.end<=entry.layout.blocks[0].end);citations(f,{evidence:[expanded]});
});
