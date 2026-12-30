'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {RuntimeStore}=require('../src/runtime/store.cjs'),{load,prepare,PIN}=require('./prepare-mtg-memory.cjs');
const questions=require('./benchmark-input.cjs')('topic-memory-mtg/development.json').questions,ROOT=path.resolve(__dirname,'..');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
(async()=>{
 const corpus=await load(),bytes=await fs.readFile(path.join(ROOT,PIN.cacheFile)),changed=Buffer.from(bytes);changed[10]^=1;assert.throws(()=>prepare(changed),/SHA-256/);
 const root=path.join(ROOT,'.cache/topic-memory-mtg/import-checks',crypto.randomUUID()),assetKey=crypto.randomBytes(32).toString('hex');let runtime=new RuntimeStore({root,assetKey});
 try{
  runtime.configure({feature:'memory',provider:'memory.local',enabled:true,expectedRevision:runtime.revision('memory')});const memory=runtime.memory,space=memory.create({name:'MTG Comprehensive Rules — 2026-11-06',description:'Pinned official rules; local benchmark corpus'}),sources=new Map();
  for(const part of corpus.parts){const saved=memory.importText({spaceId:space.id,title:part.title,text:part.text,expectedRevision:memory.space(space.id).revision,provenance:{kind:'file',name:'MagicCompRules-20261106.txt#'+part.key,contentHash:PIN.sha256}});assert.equal(saved.sha256,part.sha256);sources.set(part.key,saved.sourceId);}
  for(const rule of corpus.rules){const source=memory.source(space.id,sources.get(rule.part));assert.equal(source.text.slice(rule.sourceStart,rule.sourceEnd),corpus.body.slice(rule.start,rule.end));}
  const other=memory.create({name:'Unselected benchmark distractor'}),sentinel='UNSELECTED_MTG_SENTINEL_7B1A',hidden=memory.importText({spaceId:other.id,title:'Distractor',text:sentinel+' priority commander tokens',expectedRevision:other.revision,provenance:{kind:'note'}}),chatId=crypto.randomUUID();memory.select({chatId,spaceIds:[space.id]});
  const search=query=>memory.tool({name:'cap_memory_search',args:{query,mode:'lexical'},chatId,revision:memory.context(chatId).revision}),development=[];
  for(const q of questions){
   const answer=search(q.query),coveredRules=[];
   for(const hit of answer.evidence){const source=memory.source(space.id,hit.sourceId);assert.equal(hit.text,source.text.slice(hit.start,hit.end));assert.equal(hit.sha256,source.sha256);assert.equal(hit.spaceId,space.id);assert.match(hit.citationUrl,/^inferint-memory:\/\/source\//);}
   for(const ruleId of q.supportingRules){const rule=corpus.rules.find(r=>r.id===ruleId);assert.ok(rule,'Unknown development support rule: '+ruleId);if(answer.evidence.some(e=>e.sourceId===sources.get(rule.part)&&e.start<=rule.sourceStart&&e.end>=rule.sourceEnd))coveredRules.push(ruleId);}
   development.push({id:q.id,topic:q.topic,supportingRules:q.supportingRules,coveredRules,evidenceCount:answer.evidence.length,answerabilityGraded:false});
  }
  let citationReads=0;for(const q of questions.filter(q=>q.supportingRules.length)){const rule=corpus.rules.find(r=>r.id===q.supportingRules[0]),sourceId=sources.get(rule.part),answer=memory.tool({name:'cap_memory_read',args:{spaceId:space.id,sourceId,offset:rule.sourceStart},chatId,revision:memory.context(chatId).revision});assert.equal(answer.evidence[0].text.slice(0,rule.sourceEnd-rule.sourceStart),corpus.body.slice(rule.start,rule.end));citationReads++;}
  assert.equal(search(sentinel).evidence.length,0);assert.throws(()=>memory.tool({name:'cap_memory_read',args:{spaceId:other.id,sourceId:hidden.sourceId,offset:0},chatId,revision:memory.context(chatId).revision}),/not selected/);
  const sourceCount=memory.counts(space.id).sources,chunkCount=runtime.db.prepare('SELECT count(*) AS n FROM memory_chunks WHERE source_id IN (SELECT id FROM memory_sources WHERE space_id=?)').get(space.id).n;
  runtime.close();runtime=new RuntimeStore({root,assetKey});for(const part of corpus.parts)assert.equal(hash(runtime.memory.source(space.id,sources.get(part.key)).text),part.sha256);
  const result={passed:true,scope:'Full corpus import, persistence, rule anchors, direct tool citation reads, scoped lexical development checks; no embedding inference or answer generation',corpusId:PIN.id,effectiveDate:PIN.effectiveDate,rawSha256:PIN.sha256,rawBytes:PIN.bytes,sources:sourceCount,chunks:chunkCount,numberedRulesRoundTripped:corpus.rules.length,allSourceHashesSurviveRestart:true,changedEditionRejected:true,directToolCitationReads:citationReads,unselectedSpaceExcluded:true,developmentQuestions:development,heldOutEvaluationQuestionsRun:0,qualityAcceptancePassed:false};
  const output=path.join(ROOT,'docs/benchmarks/topic-memory-mtg/import-check.json');await fs.writeFile(output,JSON.stringify(result,null,2));console.log(JSON.stringify({...result,developmentQuestions:development.length}));
 }finally{runtime.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
