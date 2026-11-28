'use strict';
const crypto=require('node:crypto');
const {digest}=require('./embedding-provider.cjs');
const {exact}=require('../runtime/store.cjs');
const uuid=value=>{if(typeof value!=='string'||!/^[a-f0-9-]{36}$/.test(value))throw Error('Invalid embedding reference');return value;};
const MAX_VECTORS=10000,MAX_BYTES=64*1024**2;
class SemanticMemory {
  constructor(memory){this.memory=memory;this.runtime=memory.runtime;this.db=memory.db;this.jobs=new Map();this.requests=new Map();this.cache=new Map();this.corpusMemo=new Map();this.waiters=[];this.busy=false;this.disposed=false;
    this.db.exec(`CREATE TABLE IF NOT EXISTS memory_embedding_profiles(id TEXT PRIMARY KEY,body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS memory_generations(id TEXT PRIMARY KEY,space_id TEXT NOT NULL REFERENCES memory_spaces(id),profile_id TEXT NOT NULL REFERENCES memory_embedding_profiles(id),state TEXT NOT NULL,body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS memory_embedding_units(generation_id TEXT NOT NULL REFERENCES memory_generations(id) ON DELETE CASCADE,chunk_id TEXT NOT NULL REFERENCES memory_chunks(id) ON DELETE CASCADE,done INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(generation_id,chunk_id));
      CREATE TABLE IF NOT EXISTS memory_vectors(id TEXT PRIMARY KEY,generation_id TEXT NOT NULL REFERENCES memory_generations(id) ON DELETE CASCADE,source_id TEXT NOT NULL REFERENCES memory_sources(id) ON DELETE CASCADE,bytes INTEGER NOT NULL,body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS memory_vector_generation ON memory_vectors(generation_id);`);
    for(const row of this.db.prepare("SELECT id FROM memory_generations WHERE state='running'").all()){const gen=this.generation(row.id);gen.state='paused';gen.reason='Runtime restarted; resume indexing explicitly';this.save(gen);}
  }
  provider(profile){return new (require('./embedding-provider.cjs').LlamaEmbeddingProvider)(profile);}
  profile(profileId){const row=this.db.prepare('SELECT body FROM memory_embedding_profiles WHERE id=?').get(uuid(profileId));if(!row)throw Error('Embedding profile not found');return this.memory.open(row.body,'embedding-profile:'+profileId);}
  profileSummary(p){return {id:p.id,model:p.model,endpoint:p.endpoint,pooling:p.pooling,maxTokens:p.maxTokens,dimension:p.dimension,queryPrefix:p.queryPrefix,documentPrefix:p.documentPrefix,modelSha256:p.modelArtifact.sha256,runtimeSha256:p.runtime.sha256,tokenizerSha256:p.tokenizerSha256,profileHash:p.profileHash,created:p.created};}
  async probe(input){this.memory.authority();if(this.probing)throw Error('An embedding profile probe is already running');if(this.db.prepare('SELECT count(*) AS n FROM memory_embedding_profiles').get().n>=8)throw Error('Embedding profile limit reached; remove an unused profile');
    this.probing=true;try{const p=await require('./embedding-provider.cjs').LlamaEmbeddingProvider.probe(input);this.memory.authority();this.db.prepare('INSERT INTO memory_embedding_profiles VALUES(?,?)').run(p.id,this.memory.seal(p,'embedding-profile:'+p.id));return this.profileSummary(p);}finally{this.probing=false;}
  }
  generation(generationId){const row=this.db.prepare('SELECT * FROM memory_generations WHERE id=?').get(uuid(generationId));if(!row)throw Error('Embedding generation not found');const gen=this.memory.open(row.body,'generation:'+row.id);if(gen.id!==row.id||gen.spaceId!==row.space_id||gen.profileId!==row.profile_id||gen.state!==row.state)throw Error('Embedding generation identity failed authentication');return gen;}
  save(gen){this.db.prepare('INSERT INTO memory_generations VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state,body=excluded.body').run(gen.id,gen.spaceId,gen.profileId,gen.state,this.memory.seal(gen,'generation:'+gen.id));}
  corpus(spaceId){const revision=this.memory.space(spaceId).revision,cached=this.corpusMemo.get(spaceId);if(cached?.revision===revision)return cached.value;const value=digest(this.db.prepare('SELECT id FROM memory_sources WHERE space_id=? ORDER BY id').all(spaceId).map(row=>this.memory.source(spaceId,row.id)).filter(s=>!s.supersededBy).map(s=>[s.id,s.sha256]));this.corpusMemo.set(spaceId,{revision,value});return value;}
  stats(gen){const total=this.db.prepare('SELECT count(*) AS total,coalesce(sum(done),0) AS done FROM memory_embedding_units WHERE generation_id=?').get(gen.id);return {id:gen.id,spaceId:gen.spaceId,profileId:gen.profileId,state:gen.state,created:gen.created,reason:gen.reason||null,corpus:gen.corpus,...total,vectors:this.db.prepare('SELECT count(*) AS n FROM memory_vectors WHERE generation_id=?').get(gen.id).n};}
  status(spaceId){const space=this.memory.space(spaceId);return {retrieval:space.retrieval||{mode:'lexical',generationId:null},profiles:this.db.prepare('SELECT id FROM memory_embedding_profiles').all().map(r=>this.profileSummary(this.profile(r.id))),generations:this.db.prepare('SELECT id FROM memory_generations WHERE space_id=? ORDER BY rowid DESC').all(spaceId).map(r=>{const gen=this.generation(r.id);return {...this.stats(gen),current:gen.corpus===this.corpus(spaceId)};})};}
  check(gen){this.memory.authority();this.memory.space(gen.spaceId);if(gen.authority!==this.runtime.revision('memory'))throw Error('Embedding authority changed; resume indexing explicitly');if(gen.corpus!==this.corpus(gen.spaceId))throw Error('Sources changed; create a new embedding generation');}
  lease(work,signal,priority=1){
    if(this.disposed)return Promise.reject(Error('Embedding runtime closed'));if(this.waiters.length>=8)return Promise.reject(Error('Embedding queue is full'));
    return new Promise((resolve,reject)=>{const row={work,signal,priority,resolve,reject};const abort=()=>{this.waiters=this.waiters.filter(r=>r!==row);reject(signal.reason||Error('Embedding work cancelled'));};row.cleanup=()=>signal?.removeEventListener('abort',abort);if(signal?.aborted)return abort();signal?.addEventListener('abort',abort,{once:true});this.waiters.push(row);this.pump();});
  }
  pump(){if(this.busy||!this.waiters.length)return;this.waiters.sort((a,b)=>a.priority-b.priority);const row=this.waiters.shift();row.cleanup();if(row.signal?.aborted){row.reject(row.signal.reason);return this.pump();}this.busy=true;Promise.resolve().then(()=>row.work()).then(row.resolve,row.reject).finally(()=>{this.busy=false;this.pump();});}
  start(input){
    exact(input,['spaceId','profileId','expectedRevision','generationId']);this.memory.authority();const space=this.memory.space(input.spaceId);if(space.revision!==input.expectedRevision)throw Error('Memory Space changed; review the index build again');let gen;
    if(input.generationId){gen=this.generation(input.generationId);if(gen.spaceId!==space.id||gen.profileId!==input.profileId||!['paused','failed'].includes(gen.state))throw Error('This generation cannot be resumed');gen.authority=this.runtime.revision('memory');this.check(gen);}
    else{
      this.profile(input.profileId);if(this.db.prepare('SELECT count(*) AS n FROM memory_generations WHERE space_id=?').get(space.id).n>=3)throw Error('Three index generations are retained; remove an inactive generation before building another');
      gen={id:crypto.randomUUID(),spaceId:space.id,profileId:input.profileId,corpus:this.corpus(space.id),authority:this.runtime.revision('memory'),state:'paused',created:new Date().toISOString()};
      this.runtime.transaction(()=>{this.save(gen);const insert=this.db.prepare('INSERT INTO memory_embedding_units VALUES(?,?,0)');let units=0;for(const row of this.db.prepare('SELECT c.id,c.source_id FROM memory_chunks c JOIN memory_sources s ON s.id=c.source_id WHERE s.space_id=?').all(space.id))if(!this.memory.source(space.id,row.source_id).supersededBy){insert.run(gen.id,row.id);units++;}if(!units)throw Error('Import source text before building an index');});
    }
    if(this.jobs.has(gen.id))throw Error('This index build is already running');gen.state='running';gen.reason=null;this.save(gen);const controller=new AbortController(),job={controller};this.jobs.set(gen.id,job);job.done=this.build(gen,controller.signal).finally(()=>this.jobs.delete(gen.id));return this.stats(gen);
  }
  async build(gen,signal){
    try{const profile=this.profile(gen.profileId),provider=this.provider(profile);this.check(gen);
      for(const row of this.db.prepare('SELECT chunk_id FROM memory_embedding_units WHERE generation_id=? AND done=0 ORDER BY chunk_id').all(gen.id)){
        signal.throwIfAborted();this.check(gen);const raw=this.db.prepare('SELECT id,source_id,body FROM memory_chunks WHERE id=?').get(row.chunk_id);if(!raw)throw Error('Index input was removed');const source=this.memory.source(gen.spaceId,raw.source_id),chunk=this.memory.chunk(raw,source);
        let start=chunk.start,end=chunk.end;if(start>0&&/[\uDC00-\uDFFF]/.test(source.text[start]))start--;if(end<source.text.length&&/[\uD800-\uDBFF]/.test(source.text[end-1]))end++;const span={...chunk,start,end,text:source.text.slice(start,end)};
        const parts=await this.lease(()=>provider.segments(span,signal),signal,1);signal.throwIfAborted();this.check(gen);
        this.runtime.transaction(()=>{
          const bytes=parts.length*profile.dimension*4,total=this.db.prepare('SELECT coalesce(sum(bytes),0) AS n FROM memory_vectors').get().n,count=this.db.prepare('SELECT count(*) AS n FROM memory_vectors WHERE generation_id=?').get(gen.id).n;
          if(total+bytes>MAX_BYTES||count+parts.length>MAX_VECTORS)throw Error('Embedding vector storage budget reached');
          for(const part of parts){const vectorId=crypto.randomUUID(),body={id:vectorId,generationId:gen.id,profileHash:profile.profileHash,sourceId:source.id,sourceHash:source.sha256,chunkId:raw.id,start:part.start,end:part.end,textHash:digest(part.text),tokenCount:part.tokenCount,data:Buffer.from(part.vector.buffer,part.vector.byteOffset,part.vector.byteLength).toString('base64')};this.db.prepare('INSERT INTO memory_vectors VALUES(?,?,?,?,?)').run(vectorId,gen.id,source.id,profile.dimension*4,this.memory.seal(body,'vector:'+vectorId));}
          this.db.prepare('UPDATE memory_embedding_units SET done=1 WHERE generation_id=? AND chunk_id=?').run(gen.id,row.chunk_id);this.save(gen);
        });
      }
      signal.throwIfAborted();this.check(gen);gen.state='ready';gen.reason=null;this.save(gen);this.runtime.event(null,'memory.index_ready',{spaceId:gen.spaceId,generationId:gen.id});
    }catch(error){if(!this.disposed){try{gen.state=signal.aborted?'paused':'failed';gen.reason=String(error.message).slice(0,250);this.save(gen);}catch{}}}
  }
  pause(input){exact(input,['spaceId','generationId']);const gen=this.generation(input.generationId);if(gen.spaceId!==input.spaceId)throw Error('Generation belongs to another Memory Space');this.jobs.get(gen.id)?.controller.abort(Error('Index build paused by user'));return {pausing:this.jobs.has(gen.id)};}
  setRetrieval(input){
    exact(input,['spaceId','expectedRevision','mode','generationId']);this.memory.authority();const space=this.memory.space(input.spaceId);if(space.revision!==input.expectedRevision)throw Error('Memory Space changed; review retrieval settings again');if(!['lexical','hybrid'].includes(input.mode))throw Error('Invalid memory retrieval mode');let generationId=null;
    if(input.mode==='hybrid'){const gen=this.generation(input.generationId);if(gen.spaceId!==space.id||gen.state!=='ready'||gen.corpus!==this.corpus(space.id))throw Error('Choose a complete generation for the current sources');generationId=gen.id;}
    const {id,revision,...body}=space;body.retrieval={mode:input.mode,generationId};this.runtime.transaction(()=>{this.db.prepare('UPDATE memory_spaces SET body=?,revision=revision+1 WHERE id=?').run(this.memory.seal(body,'space:'+id),id);this.runtime.event(null,'memory.retrieval_changed',{spaceId:id,mode:input.mode,generationId});});return this.memory.space(id);
  }
  remove(input){exact(input,['spaceId','generationId','profileId']);this.runtime.queue.requireKey();
    if(input.profileId){if(input.generationId||input.spaceId)throw Error('Invalid profile removal');this.profile(input.profileId);if(this.db.prepare('SELECT 1 FROM memory_generations WHERE profile_id=?').get(input.profileId))throw Error('Remove this profile’s retained generations first');this.db.prepare('DELETE FROM memory_embedding_profiles WHERE id=?').run(input.profileId);return {removed:true};}
    const gen=this.generation(input.generationId),space=this.memory.space(input.spaceId);if(gen.spaceId!==space.id||this.jobs.has(gen.id)||space.retrieval?.generationId===gen.id)throw Error('Cannot remove an active or running generation');this.cache.delete(gen.id);this.db.prepare('DELETE FROM memory_generations WHERE id=?').run(gen.id);return {removed:true};
  }
  changed(spaceId){this.corpusMemo.delete(spaceId);for(const [id,job]of this.jobs)try{if(this.generation(id).spaceId===spaceId)job.controller.abort(Error('Sources changed; build a new generation'));}catch{}this.cache.clear();}
  forgetSpace(spaceId){this.changed(spaceId);this.db.prepare('DELETE FROM memory_generations WHERE space_id=?').run(spaceId);}
  vectors(gen,profile){
    if(this.cache.has(gen.id))return this.cache.get(gen.id);const result=[];
    for(const row of this.db.prepare('SELECT * FROM memory_vectors WHERE generation_id=?').all(gen.id)){const body=this.memory.open(row.body,'vector:'+row.id),bytes=Buffer.from(body.data,'base64');if(body.id!==row.id||body.generationId!==gen.id||body.profileHash!==profile.profileHash||body.sourceId!==row.source_id||bytes.length!==profile.dimension*4||row.bytes!==bytes.length)throw Error('Embedding vector identity failed authentication');const vector=new Float32Array(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));if([...vector].some(n=>!Number.isFinite(n))||Math.abs(Math.hypot(...vector)-1)>0.0001)throw Error('Stored embedding vector validation failed');result.push({...body,vector});}
    if(result.length>MAX_VECTORS)throw Error('Vector generation exceeds its limit');this.cache.set(gen.id,result);return result;
  }
  async search(context,query,lexical,mode,signal){
    const byKey=new Map(),methods=[];const add=(hit,rank,method)=>{const key=hit.spaceId+':'+hit.sourceId+':'+hit.start+':'+hit.end;let item=byKey.get(key);if(!item){item={...hit,fusionScore:0,methods:[]};byKey.set(key,item);}item.fusionScore+=1/(60+rank);if(!item.methods.includes(method))item.methods.push(method);};
    for(const spaceId of context.spaceIds){const space=this.memory.space(spaceId),configured=mode==='lexical'?'lexical':space.retrieval?.mode||'lexical';const local=lexical.filter(hit=>hit.spaceId===spaceId);local.forEach((hit,index)=>add(hit,index+1,'lexical'));methods.push({spaceId,method:configured});if(configured!=='hybrid')continue;
      const gen=this.generation(space.retrieval.generationId);if(gen.state!=='ready'||gen.corpus!==this.corpus(spaceId))throw Error('Semantic index is stale or incomplete; build a new generation or explicitly choose keyword search');const profile=this.profile(gen.profileId),vector=await this.lease(()=>this.provider(profile).query(query,signal),signal,0);signal.throwIfAborted();this.memory.validate({chatId:context.chatId,revision:context.revision});
      const hits=this.vectors(gen,profile).map(part=>{let cosine=0;for(let i=0;i<vector.length;i++)cosine+=vector[i]*part.vector[i];return {part,cosine};}).sort((a,b)=>b.cosine-a.cosine).slice(0,40);
      hits.forEach(({part,cosine},i)=>{const source=this.memory.source(spaceId,part.sourceId),body=source.text.slice(part.start,part.end);if(source.supersededBy||source.sha256!==part.sourceHash||digest(body)!==part.textHash)throw Error('Embedding source revision failed authentication');add(this.memory.evidence(spaceId,source,part.chunkId,{start:part.start,end:part.end,text:body},{cosine,generationId:gen.id,profileHash:profile.profileHash}),i+1,'vector');});
    }
    const ranked=[...byKey.values()].sort((a,b)=>b.fusionScore-a.fusionScore),evidence=this.memory.structured.select(context,query,ranked);
    return {evidence,methods};
  }
  pauseBackground(input){exact(input,['profileId']);this.memory.authority();this.profile(input.profileId);let paused=0;for(const [id,job]of this.jobs)if(this.generation(id).profileId===input.profileId){job.controller.abort(Error('GPU indexing paused while chat is active; resume after the reply'));paused++;}return {paused};}
  pauseAll(){for(const job of this.jobs.values())job.controller.abort(Error('Embedding capability stopped'));for(const request of this.requests.values())request.abort(Error('Memory request cancelled'));this.cache.clear();}
  dispose(){this.disposed=true;this.pauseAll();}
}
module.exports={SemanticMemory,MAX_VECTORS,MAX_BYTES};
