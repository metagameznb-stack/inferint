'use strict';
const {hash}=require('../observability/journal.cjs');
const {AnswerGrounding}=require('../chat/grounding.cjs');
const ARCH={qwen35:'Qwen3.5',qwen3:'Qwen3',qwen2:'Qwen2',llama:'Llama',mamba:'Mamba',gptoss:'GPT OSS'};
const ENGINE={'llama.cpp':'llama.cpp',ollama:'Ollama',lmstudio:'LM Studio',strata:'Strata'};
function redact(text){return String(text).replace(/Bearer\s+[^\s"'<>]+/gi,'Bearer [REDACTED]').replace(/((?:api[ _-]?key|password|passwd|secret|access[ _-]?token|authorization)\s*[:=]\s*)["']?[^\s"'<>]+/gi,'$1[REDACTED]');}
function publicReference(value){const u=new URL(value);return (u.origin+u.pathname).slice(0,1200);}
function queries(engine,architecture) {
  const topic=(ENGINE[engine] || 'local inference engine')+' '+(ARCH[architecture] || '')+' KV cache recurrent state context concurrency memory';
  return {support:topic+' documentation',challenge:topic+' limitations checkpoint allocation failures'};
}
class ReviewSources {
  constructor({store,getMemory=()=>null,getWeb=()=>null,getFeatures=()=>({}),getWebSettings=()=>null,getScopeEpoch=()=>0}) {Object.assign(this,{store,getMemory,getWeb,getFeatures,getWebSettings,getScopeEpoch});}
  contexts() {return this.store.state.chats.map(c=>({id:c.id,title:String(c.title || 'Conversation').slice(0,120)}));}
  async scope(policy) {
    const features=this.getFeatures(),chat=policy.sourceChatId?this.store.state.chats.find(c=>c.id===policy.sourceChatId):null,memory=this.getMemory();let memoryRevision=null;
    if(chat&&memory?.available())memoryRevision=(await memory.controls.client.call('memoryContext',{chatId:chat.id})).revision;
    return {policyHash:hash({modelReview:policy.modelReview,useWeb:policy.useWeb,sourceChatId:policy.sourceChatId || null}),sourceEpoch:this.getScopeEpoch(),memoryAvailable:!!memory?.available(),webAvailable:!!this.getWeb()?.available(),chatId:chat?.id || null,
      chatHash:chat?hash(chat.messages.filter(m=>['user','assistant'].includes(m.role)&&(!m.status||m.status==='complete')&&!m.groundingDraft).map(m=>[m.id,m.role,hash(m.content || '')])):null,
      memoryRevision,memoryProviderRevision:features.memory?.revision || null,webProviderRevision:features.web?.revision || null};
  }
  async load({policy,engine,architecture,signal,check=()=>{}}) {
    const sources=[],coverage=[],scope=await this.scope(policy),q=queries(engine,architecture),chat=scope.chatId?this.store.state.chats.find(c=>c.id===scope.chatId):null;
    const attempt=async(kind,purpose,fn)=>{check();try{const value=await fn(AbortSignal.any([signal,AbortSignal.timeout(8000)]));check();coverage.push({kind,purpose,status:value.status || (value.insufficient?'no_matches':'returned')});return value;}catch(error){signal.throwIfAborted();check();coverage.push({kind,purpose,status:'unavailable',code:'source_read_failed'});return null;}};
    if(chat){
      const history=new AnswerGrounding(chat,q.support),memory=this.getMemory();
      for(const purpose of ['support','challenge']) {
        const found=history.historySearch({query:q[purpose],purpose});coverage.push({kind:'history',purpose,status:found.insufficient?'no_matches':'returned'});
        for(const e of found.evidence.slice(0,3))sources.push({kind:'history',purpose,quality:e.speaker==='assistant'?'unverified-assistant':'attributed-statement',reference:{chatId:chat.id,messageId:e.messageId,sha256:e.sha256,speaker:e.speaker,start:e.start,end:Math.min(e.end,e.start+600)},text:'Earlier '+e.speaker+' statement; not independent technical verification.\n'+redact(e.text.slice(0,600))});
        if(memory?.available()) {const result=await attempt('memory',purpose,async s=>memory.call('cap_memory_search',{query:q[purpose],mode:'configured'},{signal:s,context:{chatId:chat.id,callId:require('node:crypto').randomUUID()}}));
          for(const e of result?.evidence?.slice(0,3) || [])sources.push({kind:'memory',purpose,quality:'retrieved-excerpt',reference:{spaceId:e.spaceId,sourceId:e.sourceId,sourceRevision:e.sourceRevision,sha256:e.sha256,start:e.start,end:e.end},text:'Retrieved memory excerpt, revision '+e.sourceRevision+'; not a measured benchmark.\n'+redact(e.text.slice(0,800))});
        }else coverage.push({kind:'memory',purpose,status:'unavailable',code:'memory_disabled'});
      }
    }else {coverage.push({kind:'history',status:'unavailable',code:policy.sourceChatId?'selected_conversation_missing':'no_conversation_selected'},{kind:'memory',status:'unavailable',code:'no_conversation_selected'});}
    const web=this.getWeb(),settings=this.getWebSettings();
    if(policy.useWeb&&web?.available()&&settings&&settings.searchMode!=='assisted') {
      let jobId;for(const purpose of ['support','challenge']) {const result=await attempt('web',purpose,s=>web.call('cap_web_research',{query:q[purpose],pages:1,mode:'quick',sites:engine==='lmstudio'?['lmstudio.ai']:engine==='ollama'?['docs.ollama.com','github.com']:['github.com','huggingface.co'],...(jobId?{jobId}:{})},{signal:s,context:{callId:require('node:crypto').randomUUID()}}));
        if(result?.jobId)jobId=result.jobId;
        let readPages=0;for(const e of result?.sources || [])if(e.sourceId&&e.text&&['ok','partial'].includes(e.status)&&e.sourceType!=='search_preview'){const url=publicReference(e.url),fetchedAt=e.cache?.originalFetchedAt || e.fetchedAt;sources.push({kind:'web',purpose,quality:e.cache?.cached?'cached-page':'read-page',reference:{jobId:e.jobId,sourceId:e.sourceId,contentHash:e.contentHash,fetchedAt,origin:new URL(e.url).origin,url},text:'Original public page: '+url+'\nFetched: '+fetchedAt+'\n'+redact(e.text.slice(0,1200))});readPages++;}if(!readPages)coverage.push({kind:'web',purpose,status:'unavailable',code:'no_read_page_evidence'});
        if(result?.status==='needs_input')break;
      }
    }else coverage.push({kind:'web',status:'unavailable',code:!policy.useWeb?'web_not_requested':settings?.searchMode==='assisted'?'web_assistance_required':'web_disabled'});
    signal.throwIfAborted();check();const after=await this.scope(policy);if(hash(after)!==hash(scope))throw Error('Source scope changed during corroboration');
    const unique=new Map();for(const source of sources){const key=hash({kind:source.kind,reference:source.kind==='web'?{origin:source.reference.origin,contentHash:source.reference.contentHash}:source.reference}),prior=unique.get(key);if(prior&&prior.purpose!==source.purpose)prior.purpose='support-and-challenge';else if(!prior)unique.set(key,source);}
    coverage.push({kind:'private-source-search',status:'bounded',historyPerPurpose:3,memoryPerPurpose:3});return {sources:[...unique.values()],coverage,scope};
  }
  async read(source,policy,{signal}={}) {
    const r=source.reference;
    if(source.kind==='history') {if(policy.sourceChatId!==r.chatId)throw Error('Source conversation is no longer selected');const chat=this.store.state.chats.find(c=>c.id===r.chatId),m=chat?.messages.find(m=>m.id===r.messageId);if(!m||require('node:crypto').createHash('sha256').update(m.content).digest('hex')!==r.sha256)throw Error('Conversation source changed or was removed');return {kind:'history',reference:r,text:redact(m.content.slice(r.start,r.end)),quality:source.quality};}
    if(source.kind==='memory') {const memory=this.getMemory();if(!policy.sourceChatId||!memory?.available())throw Error('Selected memory is unavailable');const result=await memory.call('cap_memory_read',{spaceId:r.spaceId,sourceId:r.sourceId,offset:r.start},{signal,context:{chatId:policy.sourceChatId,callId:require('node:crypto').randomUUID()}}),e=result.evidence?.[0];if(!e||e.sha256!==r.sha256||e.sourceRevision!==r.sourceRevision)throw Error('Memory source changed or was removed');return {kind:'memory',reference:r,text:redact(e.text.slice(0,Math.min(800,r.end-r.start))),quality:source.quality};}
    if(source.kind==='web') {const web=this.getWeb();if(!policy.useWeb||!web?.available())throw Error('Web source access is disabled');const result=await web.call('cap_web_read',{jobId:r.jobId,sourceId:r.sourceId,offset:0,maxCharacters:1200},{signal,context:{callId:require('node:crypto').randomUUID()}});if(result.contentHash!==r.contentHash||!result.text||result.sourceType==='search_preview')throw Error('Original web page evidence is unavailable');return {kind:'web',reference:r,text:redact(result.text.slice(0,1200)),quality:source.quality};}
    throw Error('Unsupported corroboration source');
  }
}
module.exports={ReviewSources,queries,redact};
