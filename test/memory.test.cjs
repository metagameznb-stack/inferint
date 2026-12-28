'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {RuntimeStore}=require('../src/runtime/store.cjs'),{LIMITS}=require('../src/memory/service.cjs');
const KEY='d'.repeat(64);
function fixture(t,policy){const root=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-memory-'));let runtime=new RuntimeStore({root,assetKey:KEY,policy});t.after(()=>{runtime.close();fs.rmSync(root,{recursive:true,force:true});});
  const enable=()=>{const row=runtime.status().features.find(f=>f.id==='memory');runtime.configure({feature:'memory',provider:'memory.local',enabled:true,expectedRevision:row.revision});};enable();
  return {root,get runtime(){return runtime;},get memory(){return runtime.memory;},restart(key=KEY){runtime.close();runtime=new RuntimeStore({root,assetKey:key,policy});},enable};}
function add(f,space,body,title='A source',extra={}){return f.memory.importText({spaceId:space.id,title,text:body,expectedRevision:f.memory.space(space.id).revision,provenance:{kind:'note'},...extra});}
function search(f,chatId,query){const scope=f.memory.context(chatId);return f.memory.tool({name:'cap_memory_search',args:{query},chatId,revision:scope.revision});}

test('memory is local-only, explicitly enabled, and supports encrypted cited retrieval after restart',t=>{
  const f=fixture(t,{schema:'inferint.environment-policy/1',localOnly:true}),s=f.memory.create({name:'PRIVATE_SPACE_ALPHA',description:'project decisions'}),chatId=crypto.randomUUID();
  const saved=add(f,s,'PRIVATE_SOURCE_ALPHA: ticket ABC-42 uses port 8077.');f.memory.select({chatId,spaceIds:[s.id]});const result=search(f,chatId,'ABC-42');assert.equal(result.insufficient,false);assert.match(result.evidence[0].text,/8077/);assert.equal(result.evidence[0].sha256,saved.sha256);assert.match(result.evidence[0].citationUrl,/inferint-memory:\/\/source\//);
  f.restart();assert.match(search(f,chatId,'ABC-42').evidence[0].text,/8077/);for(const file of fs.readdirSync(f.root).filter(n=>n.startsWith('runtime.sqlite'))){const bytes=fs.readFileSync(path.join(f.root,file));assert.equal(bytes.includes(Buffer.from('PRIVATE_SOURCE_ALPHA')),false);assert.equal(bytes.includes(Buffer.from('PRIVATE_SPACE_ALPHA')),false);assert.equal(bytes.includes(Buffer.from('project decisions')),false);}
});
test('conversation selection prevents cross-topic hits, reads, forged audiences and empty-scope fallback',t=>{
  const f=fixture(t),a=f.memory.create({name:'A'}),b=f.memory.create({name:'B'}),first=add(f,a,'Unique identifier PUBLIC_42'),secret=add(f,b,'Unique identifier SECRET_99'),chatId=crypto.randomUUID();f.memory.select({chatId,spaceIds:[a.id]});
  assert.equal(search(f,chatId,'SECRET_99').insufficient,true);const scope=f.memory.context(chatId);assert.throws(()=>f.memory.tool({name:'cap_memory_read',args:{spaceId:b.id,sourceId:secret.sourceId},chatId,revision:scope.revision}),/not selected/);
  assert.throws(()=>f.memory.tool({name:'cap_memory_read',args:{spaceId:a.id,sourceId:secret.sourceId},chatId,revision:scope.revision}),/does not belong/);
  assert.throws(()=>f.memory.tool({name:'cap_memory_search',args:{query:'SECRET',audienceId:'public'},chatId,revision:scope.revision}),/Invalid runtime/);
  assert.throws(()=>search(f,crypto.randomUUID(),'PUBLIC_42'),/Select a Memory Space/);assert.equal(search(f,chatId,'PUBLIC_42').evidence[0].sourceId,first.sourceId);
});
test('revision import supersedes old evidence without erasing the original, and deduplicates identical text',t=>{
  const f=fixture(t),s=f.memory.create({name:'Revisions'}),chatId=crypto.randomUUID(),old=add(f,s,'ALPHA_OLD was the selected setting');f.memory.select({chatId,spaceIds:[s.id]});const before=f.memory.context(chatId),current=add(f,s,'BETA_NEW is the corrected setting','Corrected',{sourceId:old.sourceId});
  assert.equal(current.revision,2);assert.equal(search(f,chatId,'ALPHA_OLD').insufficient,true);assert.equal(search(f,chatId,'BETA_NEW').evidence[0].sourceId,current.sourceId);assert.match(f.memory.view({spaceId:s.id,sourceId:old.sourceId}).text,/ALPHA_OLD/);assert.equal(f.memory.source(s.id,old.sourceId).supersededBy,current.sourceId);
  assert.throws(()=>f.memory.validate({chatId:before.chatId,revision:before.revision}),/changed/);assert.equal(add(f,s,'BETA_NEW is the corrected setting').duplicate,true);
});
test('forget revokes fresh retrieval, invalidates cached indexes and old evidence revisions, and gives a retention receipt',t=>{
  const f=fixture(t),s=f.memory.create({name:'Forget'}),chatId=crypto.randomUUID(),a=add(f,s,'REMOVEME_ONLY secret'),b=add(f,s,'RETAINME_ONLY evidence');f.memory.select({chatId,spaceIds:[s.id]});assert.equal(search(f,chatId,'REMOVEME_ONLY').insufficient,false);const before=f.memory.context(chatId);
  const receipt=f.memory.forget({spaceId:s.id,sourceId:a.sourceId,expectedRevision:f.memory.space(s.id).revision});assert.equal(receipt.freshRetrievalRevoked,true);assert.match(receipt.retainedCopies,/backups/);assert.throws(()=>f.memory.validate({chatId:before.chatId,revision:before.revision}),/changed/);assert.equal(search(f,chatId,'REMOVEME_ONLY').insufficient,true);assert.equal(search(f,chatId,'RETAINME_ONLY').evidence[0].sourceId,b.sourceId);
  f.memory.forget({spaceId:s.id,expectedRevision:f.memory.space(s.id).revision});assert.deepEqual(f.memory.selected(chatId),[]);assert.equal(f.runtime.db.prepare('SELECT count(*) AS n FROM memory_chunks').get().n,0);
});
test('deactivation blocks model reads and new imports while inspection, export and forgetting remain available',t=>{
  const f=fixture(t),s=f.memory.create({name:'Disabled'}),chatId=crypto.randomUUID(),a=add(f,s,'Disabled retention evidence');f.memory.select({chatId,spaceIds:[s.id]});const row=f.runtime.preference('memory');f.runtime.configure({feature:'memory',provider:'memory.local',enabled:false,expectedRevision:f.runtime.revision('memory')});
  assert.throws(()=>search(f,chatId,'retention'),/disabled/);assert.throws(()=>add(f,s,'New content'),/disabled/);assert.match(f.memory.view({spaceId:s.id,sourceId:a.sourceId}).text,/retention/);assert.equal(f.memory.details({spaceId:s.id}).sources.length,1);assert.ok(f.memory.export({spaceId:s.id}).id);f.memory.select({chatId,spaceIds:[]});assert.deepEqual(f.memory.selected(chatId),[]);
});
test('unavailable or incompatible encryption keys never fall back to plaintext',t=>{
  const f=fixture(t),s=f.memory.create({name:'Locked'});add(f,s,'Locked plaintext must stay hidden');f.restart('e'.repeat(64));assert.equal(f.memory.summary().available,false);assert.throws(()=>f.memory.details({spaceId:s.id}),/key unavailable/);assert.throws(()=>f.memory.create({name:'Unsafe'}),/key unavailable/);
});
test('import transactions roll back completely and can be retried after a simulated persistence failure',t=>{
  const f=fixture(t),s=f.memory.create({name:'Atomic'}),seal=f.memory.seal.bind(f.memory);let count=0;f.memory.seal=(value,context)=>{if(context.startsWith('chunk:')&&++count===2)throw Error('injected storage failure');return seal(value,context);};
  assert.throws(()=>add(f,s,'Atomic source content. '.repeat(180)),/injected/);assert.equal(f.memory.counts(s.id).sources,0);assert.equal(f.runtime.db.prepare('SELECT count(*) AS n FROM memory_chunks').get().n,0);assert.equal(f.memory.space(s.id).revision,1);f.memory.seal=seal;assert.ok(add(f,s,'Atomic source content. '.repeat(180)).chunks>1);
});
test('bounded text imports reject unsupported sizes, NULs, bad provenance and stale revisions',t=>{
  const f=fixture(t),s=f.memory.create({name:'Limits'});assert.throws(()=>add(f,s,'x'.repeat(LIMITS.sourceBytes+1)),/Invalid source|budget/);assert.throws(()=>add(f,s,'bad\0text'),/Invalid source/);assert.throws(()=>add(f,s,'good','Provenance',{provenance:{kind:'note',text:'extra'}}));add(f,s,'first');assert.throws(()=>f.memory.importText({spaceId:s.id,title:'stale',text:'body',expectedRevision:1,provenance:{kind:'note'}}),/changed/);assert.equal(f.memory.counts(s.id).sources,1);
});
test('page import is an independent explicit encrypted copy and refuses search previews',t=>{
  const f=fixture(t),{WebRepository}=require('../src/web/repository.cjs'),repo=new WebRepository(f.runtime);f.runtime.web={repo,close(){}};const job={id:crypto.randomUUID(),sources:[]},source=repo.addSource(job,{status:'ok',sourceType:'user_shared',title:'Saved web page',url:'https://example.org/page',text:'WEB_MEMORY_PERSISTENT article content',contentHash:'x',coverage:'Loaded text only'},{retain:false}),s=f.memory.create({name:'Research'});
  assert.equal(f.memory.counts(s.id).sources,0);const saved=f.memory.importWeb({spaceId:s.id,jobId:job.id,sourceId:source.id,expectedRevision:1});repo.remove(job);assert.match(f.memory.view({spaceId:s.id,sourceId:saved.sourceId}).text,/WEB_MEMORY/);
  const preview=repo.addSource(job,{status:'ok',sourceType:'search_preview',title:'Preview',text:'Search preview'});assert.throws(()=>f.memory.importWeb({spaceId:s.id,jobId:job.id,sourceId:preview.id,expectedRevision:2}),/Only available page/);
});
test('source views page exact text offsets and exported sources contain no authority or keys',t=>{
  const f=fixture(t),s=f.memory.create({name:'Export'}),body='0123456789 '.repeat(2200),a=add(f,s,body);let actual='',offset=0;do{const part=f.memory.view({spaceId:s.id,sourceId:a.sourceId,offset});actual+=part.text;offset=part.nextOffset;}while(offset!==null);assert.equal(actual,body.trim());
  const manifest=f.memory.export({spaceId:s.id}),parts=[];for(let sequence=0;;sequence++){const p=f.runtime.assets.read({id:manifest.id,ownerId:'memory-export',audienceId:'local-owner',sequence});parts.push(Buffer.from(p.data,'base64'));if(p.last)break;}const output=JSON.parse(Buffer.concat(parts));assert.equal(output.sources[0].text,body.trim());assert.deepEqual(Object.keys(output.space).sort(),['description','name']);assert.equal(JSON.stringify(output).includes(KEY),false);assert.equal(JSON.stringify(output).includes('local-owner'),false);
});
test('schema five is backed up and checked before memory migration preserves installation and data',t=>{
  const f=fixture(t),s=f.memory.create({name:'Migration'});add(f,s,'Existing source');const installation=f.runtime.db.prepare("SELECT value FROM meta WHERE key='installation'").get().value;f.runtime.db.exec('PRAGMA user_version=5');f.restart();assert.equal(f.runtime.db.prepare('PRAGMA user_version').get().user_version,9);assert.equal(f.runtime.db.prepare("SELECT value FROM meta WHERE key='installation'").get().value,installation);
  const backup=fs.readdirSync(f.root).find(n=>n.startsWith('runtime.pre-memory-v5-'));assert.ok(backup);const {DatabaseSync}=require('node:sqlite'),db=new DatabaseSync(path.join(f.root,backup),{readOnly:true});try{assert.equal(db.prepare('PRAGMA user_version').get().user_version,5);assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');}finally{db.close();}
});
test('catalog row substitution cannot rebind encrypted sources or chunks across spaces',t=>{
  const f=fixture(t),a=f.memory.create({name:'A'}),b=f.memory.create({name:'B'}),source=add(f,a,'AUTHENTICATED_SOURCE binding'),chatId=crypto.randomUUID();f.memory.select({chatId,spaceIds:[b.id]});
  f.runtime.db.prepare('UPDATE memory_sources SET space_id=? WHERE id=?').run(b.id,source.sourceId);assert.throws(()=>search(f,chatId,'AUTHENTICATED_SOURCE'),/identity failed/);
  f.runtime.db.prepare('UPDATE memory_sources SET space_id=? WHERE id=?').run(a.id,source.sourceId);const second=add(f,b,'OTHER_SOURCE binding');f.runtime.db.prepare('UPDATE memory_chunks SET source_id=? WHERE source_id=?').run(second.sourceId,source.sourceId);assert.throws(()=>search(f,chatId,'AUTHENTICATED_SOURCE'),/identity failed/);
});
test('memory search floors single-word overlap (review 2026-12-28 claim 1)',t=>{
  const f=fixture(t),s=f.memory.create({name:'PICNIC_SPACE'}),chatId=crypto.randomUUID();
  add(f,s,'The project picnic is Friday.','Picnic');
  add(f,s,'The project database password is in vault 12.','Credentials');
  f.memory.select({chatId,spaceIds:[s.id]});
  const hit=search(f,chatId,'Project database password');
  assert.equal(hit.insufficient,false);
  assert.ok(hit.evidence.every(e=>!/picnic/i.test(e.text)),'picnic source shares one query word — related, not useful');
  assert.ok(hit.evidence.some(e=>/vault 12/.test(e.text)),'the answer-carrying source is returned');
});
