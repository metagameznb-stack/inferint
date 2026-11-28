'use strict';
const structure=require('./structure.cjs');
const same=(a,b)=>a.spaceId===b.spaceId&&a.sourceId===b.sourceId;
const overlaps=(a,b)=>same(a,b)&&Math.max(0,Math.min(a.end,b.end)-Math.max(a.start,b.start))>Math.min(a.end-a.start,b.end-b.start)*0.7;
class StructuredRetrieval {
 constructor(memory){this.memory=memory;this.catalogs=new Map();}
 invalidate(spaceId){this.catalogs.delete(spaceId);}
 clear(){this.catalogs.clear();}
 catalog(spaceId){
  const revision=this.memory.space(spaceId).revision,cached=this.catalogs.get(spaceId);if(cached?.revision===revision)return cached.sources;
  const sources=[];for(const row of this.memory.db.prepare('SELECT id FROM memory_sources WHERE space_id=? ORDER BY rowid').all(spaceId)){
   const source=this.memory.source(spaceId,row.id);if(!source.supersededBy)sources.push({source,layout:structure.analyze(source.text)});
  }
  this.catalogs.set(spaceId,{revision,sources});return sources;
 }
 hit(spaceId,entry,block,metadata={}){
  let end=block.end;if(block.heading){const at=entry.layout.blocks.indexOf(block);for(const next of entry.layout.blocks.slice(at+1)){if(next.heading&&next.level<=block.level)break;if(next.end-block.start>structure.MAX_EXCERPT)break;if(next.end-block.start>structure.MAX_CHUNK&&end>block.end)break;end=next.end;}}
  if(end-block.start>structure.MAX_EXCERPT)return null;
  const source=this.memory.source(spaceId,entry.source.id);if(source.sha256!==entry.source.sha256)throw Error('Memory source changed; search again');
  return this.memory.evidence(spaceId,source,null,{start:block.start,end,text:source.text.slice(block.start,end)},metadata);
 }
 identifiers(context,query){
  const ids=structure.identifiers(query),hits=[];if(!ids.length)return hits;
  for(const spaceId of context.spaceIds)for(const entry of this.catalog(spaceId))for(const id of ids){const blocks=entry.layout.anchors.get(id)||[];
   // Duplicate anchors in one source are ambiguous, e.g. repeated numbered lists or a table of contents.
   if(blocks.length!==1)continue;const hit=this.hit(spaceId,entry,blocks[0],{identifierMatches:[id]});if(hit)hits.push(hit);
  }
  return hits.slice(0,16);
 }
 expand(hit){
  const entry=this.catalog(hit.spaceId).find(e=>e.source.id===hit.sourceId);if(!entry)throw Error('Source was superseded; search again');
  const span=structure.expandedSpan(entry.layout,hit.start,hit.end);if(span.start===hit.start&&span.end===hit.end)return hit;
  const source=this.memory.source(hit.spaceId,hit.sourceId);return {...hit,start:span.start,end:span.end,text:source.text.slice(span.start,span.end),citationUrl:'inferint-memory://source/'+hit.spaceId+'/'+hit.sourceId+'?offset='+span.start,nextOffset:span.end<source.text.length?span.end:null,matchedSpan:{start:hit.start,end:hit.end},expandedContext:true};
 }
 resolve(spaceId,sourceId,ref){
  const matches=[];for(const entry of this.catalog(spaceId)){
   const blocks=ref.kind==='fragment'?entry.layout.headings.filter(b=>b.fragment===ref.id):entry.layout.anchors.get(ref.id)||[];
   for(const block of blocks)matches.push({entry,block});
  }
  const local=matches.filter(m=>m.entry.source.id===sourceId),eligible=local.length?local:matches;return eligible.length===1?eligible[0]:null;
 }
 related(hit){
  const entry=this.catalog(hit.spaceId).find(e=>e.source.id===hit.sourceId);if(!entry)return [];
  const blocks=entry.layout.blocks.filter(b=>b.start<hit.end&&b.end>hit.start),requests=[];
  for(const block of blocks){for(const ref of block.refs)requests.push({...ref,relation:'explicit-reference'});}
  for(const id of hit.identifierMatches||[]){const parent=structure.parentId(id);if(parent)requests.push({id:parent,kind:'identifier',relation:'parent-definition'});}
  // A nearby heading adds source context without copying all intervening paragraphs.
  const heading=entry.layout.headings.filter(b=>b.start<hit.start).at(-1);if(heading)requests.push({direct:{entry,block:heading},relation:'section-heading'});
  const results=[];for(const request of requests.slice(0,8)){
   const target=request.direct||this.resolve(hit.spaceId,hit.sourceId,request);if(!target)continue;
   const candidate=this.hit(hit.spaceId,target.entry,target.block,{methods:['context'],retrievalRole:request.relation,referencedFrom:{sourceId:hit.sourceId,start:hit.start}});if(candidate&&!overlaps(candidate,hit)&&!results.some(old=>overlaps(old,candidate)))results.push(candidate);
   if(results.length===2)break;
  }
  return results;
 }
 select(context,query,candidates){
  const requested=new Set(structure.identifiers(query)),ordered=candidates.map((hit,index)=>({hit,index,exact:(hit.identifierMatches||[]).filter(id=>requested.has(id)).length})).sort((a,b)=>b.exact-a.exact||a.index-b.index),primary=[];
  for(const {hit}of ordered){if(!context.spaceIds.includes(hit.spaceId))throw Error('Memory Space is not selected for this conversation');const expanded=this.expand(hit);if(!primary.some(old=>overlaps(old,expanded)))primary.push(expanded);if(primary.length===8)break;}
  const supplemental=[];outer:for(const hit of primary.slice(0,3))for(const related of this.related(hit))if(!primary.some(old=>overlaps(old,related))&&!supplemental.some(old=>overlaps(old,related))){supplemental.push(related);if(supplemental.length===2)break outer;}
  const kept=primary.slice(0,8-Math.min(2,supplemental.length));return [...kept,...supplemental.slice(0,2)].slice(0,8);
 }
}
module.exports={StructuredRetrieval};
