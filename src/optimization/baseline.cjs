'use strict';
const crypto=require('node:crypto');
const {performance}=require('node:perf_hooks');
const {journal,hash}=require('../observability/journal.cjs');
const {median}=require('./suggestions.cjs');
const PROMPTS=Object.freeze([
  'Explain how to verify that a backup can be restored. Give a practical sequence of checks.',
  'Describe how a hash table handles collisions and when resizing helps. Include an example.',
  'Explain why seasons differ between the northern and southern hemispheres.',
  'Write a short scene about two engineers repairing a weather station during a storm.',
  'Compare merge sort and insertion sort for small and large inputs.',
  'Describe a careful method for finding the cause of an intermittent network connection.'
]);
const WORKLOAD=Object.freeze({schema:'inferint.baseline-workload/1',prompts:PROMPTS,maxTokens:128,temperature:0,seed:42,cachePrompt:false,repetitions:6,warmups:1});
const positive=n=>typeof n==='number'&&Number.isFinite(n)&&n>0;
const count=n=>Number.isSafeInteger(n)&&n>=0;
const CONFLICTS=new Set(['send','compact','task-run','task-resume','task-answer','prompt-continue','repository-revise','control-enable','control-preview','control-apply','config-stage','config-native-preview','config-native-apply','optimization-suggestion-stage','apply-settings','runner','session-save','session-restore','session-import','vision-analyze','vision-model-import','speech-prepare','speech-voices','speech-select','speech-speak','speech-preview','speech-speak-cowork','voice-start','voice-listen-start','voice-speak','cowork-ask','cowork-video-analyze','cowork-video-audio','cowork-live-start','memory-qwen-start','memory-qwen-gpu-runtime','memory-embedding-build','memory-embedding-probe']);
function problem(code){return Object.assign(Error(code.replaceAll('_',' ')),{code});}
function looping(text){const words=text.split(/\s+/),grams=[];for(let i=0;i+8<=words.length;i++)grams.push(words.slice(i,i+8).join(' '));return grams.length>40&&1-new Set(grams).size/grams.length>.5;}

// Bounded native transport. Only fixed local routes are used; responses never enter the ledger verbatim.
async function nativeRequest({base,key},route,body,signal,{fetchImpl=fetch,now=()=>performance.now()}={}) {
  if(!['/apply-template','/tokenize','/completion'].includes(route))throw problem('unsupported_baseline_route');
  const started=now(),response=await fetchImpl(base+route,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},body:JSON.stringify(body),signal});
  if(!response.ok){await response.body?.cancel();throw problem('baseline_http_error');}
  const reader=response.body?.getReader();if(!reader)throw problem('baseline_response_missing');
  const decoder=new TextDecoder();let bytes=0,buffer='',text='',first=null,final=null;
  const streaming=route==='/completion';
  if(streaming&&!(response.headers.get('content-type')||'').includes('text/event-stream')){await reader.cancel();throw problem('baseline_stream_required');}
  function consume(line){
    if(!line.trim())return;if(!line.startsWith('data:')){if(line.startsWith(':')||line.startsWith('event:'))return;throw problem('baseline_stream_invalid');}
    const payload=line.slice(5).trim();if(payload==='[DONE]')return;let value;try{value=JSON.parse(payload);}catch{throw problem('baseline_stream_invalid');}
    if(value.error||final)throw problem('baseline_stream_invalid');
    if(typeof value.content==='string'&&value.content){first??=now();text+=value.content;}
    if(value.stop===true)final=value;
  }
  try{
    while(true){signal.throwIfAborted();const part=await reader.read();if(part.done)break;bytes+=part.value.byteLength;if(bytes>2*1024**2)throw problem('baseline_response_too_large');buffer+=decoder.decode(part.value,{stream:true});if(streaming){let at;while((at=buffer.indexOf('\n'))>=0){consume(buffer.slice(0,at).replace(/\r$/,''));buffer=buffer.slice(at+1);}}}
    buffer+=decoder.decode();if(!streaming){try{return JSON.parse(buffer);}catch{throw problem('baseline_response_invalid');}}
    if(buffer.trim())consume(buffer.replace(/\r$/,''));if(!final||first==null||!text.trim())throw problem('baseline_stream_incomplete');
    return {...final,text,ttftMs:first-started,wallMs:now()-started};
  }finally{await reader.cancel().catch(()=>{});}
}

class Baseline {
  constructor({root,resolve,acquire=()=>()=>{},isBusy=()=>false,request=nativeRequest,now=Date.now,budgetMs=180000}){
    Object.assign(this,{root,resolve,acquire,isBusy,request,now,budgetMs});this.journal=journal(root);this.active=null;this.pending=null;
  }
  key({base,model}){return 'baseline-latest:'+hash({base,model});}
  status(target){
    this.validate(target);const report=this.journal.db(db=>{const row=db.prepare('SELECT record FROM cursors WHERE id=?').get(this.key(target));return row?JSON.parse(row.record):null;});
    if(report?.state==='running'&&this.active?.id!==report.id)report.state='interrupted';
    return {schema:'inferint.baseline-status/1',active:this.active?{...this.active}:null,report,healthy:this.journal.health().healthy};
  }
  validate(target){
    if(!target||typeof target.base!=='string'||typeof target.model!=='string'||!target.model||target.model.length>300||Object.keys(target).some(k=>!['base','model'].includes(k)))throw problem('invalid_baseline_target');
    let url;try{url=new URL(target.base);}catch{throw problem('invalid_baseline_target');}
    if(!['http:','https:'].includes(url.protocol)||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.username||url.password||url.search||url.hash||url.pathname!=='/')throw problem('baseline_requires_local_endpoint');
  }
  save(report){
    const value=this.journal.batch(({db,append})=>{const record=JSON.stringify(report);db.prepare('INSERT OR REPLACE INTO cursors VALUES (?,?)').run('baseline-report:'+report.id,record);db.prepare('INSERT OR REPLACE INTO cursors VALUES (?,?)').run(this.key(report),record);append('optimization.baseline.'+report.state,{runId:report.id,state:report.state,code:report.code,sampleCount:report.samples.length,workloadHash:report.workloadHash},{source:'baseline-worker',context:report.identity||{}});return report;});
    if(!value)throw problem('baseline_storage_unavailable');return value;
  }
  start(target){
    this.validate(target);if(this.active||this.isBusy())throw problem('baseline_requires_idle_model');if(!this.journal.health().healthy)throw problem('baseline_storage_unavailable');
    const release=this.acquire(target),controller=new AbortController(),id=crypto.randomUUID();this.controller=controller;this.active={id,...target,startedAt:this.now(),completedSamples:0};
    this.pending=this.run(target,controller).finally(()=>{release();this.active=null;this.controller=null;this.pending=null;});this.pending.catch(()=>{});
    return {accepted:true,id};
  }
  cancel(id){if(typeof id!=='string'||this.active?.id!==id)throw problem('baseline_run_not_active');this.controller.abort(problem('baseline_cancelled'));return {cancelled:true};}
  assertAction(name){if(this.active&&CONFLICTS.has(name))throw Error('Cancel the baseline benchmark or wait for it to finish before using the model or changing its settings');}
  async close(){this.controller?.abort(problem('baseline_cancelled'));await this.pending;}
  async run(target,controller){
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(this.budgetMs)]),report={schema:'inferint.baseline/1',id:this.active.id,...target,state:'running',startedAt:this.now(),workloadHash:hash(WORKLOAD),workload:{schema:WORKLOAD.schema,maxTokens:WORKLOAD.maxTokens,temperature:0,seed:42,repetitions:6,warmups:1,cachePolicy:'unique-prefix-cache-disabled'},samples:[],qualification:false};
    const check=()=>{signal.throwIfAborted();if(this.isBusy())throw problem('baseline_foreground_activity');if(!this.journal.health().healthy)throw problem('baseline_storage_unavailable');};
    const fingerprint=c=>hash({identity:c.identity,context:c.context,version:c.version,model:c.model});
    let monitor;try{
      this.save(report);check();const initial=await this.resolve(target,signal);check();
      if(initial.kind!=='llama.cpp'||!/^b11960(?:-|$)/.test(initial.version||'')||!Number.isSafeInteger(initial.context)||initial.context<WORKLOAD.maxTokens+1)throw problem('baseline_runner_unmapped');
      if(!initial.identity||!['modelFingerprint','engineFingerprint','hardwareFingerprint','baselineHash','environmentFingerprint'].every(k=>/^[a-f0-9]{64}$/.test(initial.identity[k]||'')))throw problem('baseline_identity_unavailable');
      report.identity=initial.identity;report.contextTokens=initial.context;const expected=fingerprint(initial);
      monitor=setInterval(()=>{try{check();}catch(error){controller.abort(error);}},100);monitor.unref?.();
      for(let index=-1;index<PROMPTS.length;index++){
        check();const current=await this.resolve(target,signal);check();if(fingerprint(current)!==expected)throw problem('baseline_environment_changed');
        const prompt='[Baseline '+report.id+' '+index+'] '+(index<0?'Describe a useful way to organize notes.':PROMPTS[index]);
        const template=await this.request(current,'/apply-template',{model:current.model,messages:[{role:'user',content:prompt}],add_generation_prompt:true},signal);check();
        if(typeof template.prompt!=='string')throw problem('baseline_template_unavailable');
        const encoded=await this.request(current,'/tokenize',{content:template.prompt,add_special:false,parse_special:true},signal);check();const tokens=encoded.tokens;
        if(!Array.isArray(tokens)||!tokens.length||tokens.some(n=>!count(n))||tokens.length+WORKLOAD.maxTokens>current.context)throw problem('baseline_prompt_does_not_fit');
        check();const result=await this.request(current,'/completion',{prompt:tokens,n_predict:WORKLOAD.maxTokens,stream:true,temperature:0,seed:42,cache_prompt:false},signal);check();
        if(result.truncated===true||result.tokens_evaluated!==tokens.length||!count(result.tokens_predicted)||result.tokens_predicted<2||result.tokens_predicted>WORKLOAD.maxTokens||!positive(result.timings?.predicted_per_second)||!positive(result.ttftMs)||!positive(result.wallMs)||result.wallMs<result.ttftMs||result.timings?.cache_n!==0||looping(result.text||''))throw problem('baseline_sample_unreliable');
        const after=await this.resolve(target,signal);check();if(fingerprint(after)!==expected)throw problem('baseline_environment_changed');
        if(index<0)continue;
        const sample={index,promptHash:hash(prompt),templateHash:hash(template.prompt),inputHash:hash(tokens),inputTokens:tokens.length,completionTokens:result.tokens_predicted,tokenCountSource:'server-native',inputCountSource:'server-tokenizer',serverDecodeTokensPerSecond:result.timings.predicted_per_second,ttftMs:result.ttftMs,wallMs:result.wallMs,clientTokensPerSecond:result.tokens_predicted/(result.wallMs/1000)};
        const evidence=this.journal.append('optimization.baseline.sample',{runId:report.id,...sample},{source:'baseline-worker',context:report.identity});if(!evidence)throw problem('baseline_storage_unavailable');
        report.samples.push({...sample,evidenceId:evidence.id});this.active.completedSamples=report.samples.length;this.save(report);
      }
      report.state='completed';report.summary={serverDecodeTokensPerSecond:median(report.samples.map(s=>s.serverDecodeTokensPerSecond)),ttftMs:median(report.samples.map(s=>s.ttftMs)),clientTokensPerSecond:median(report.samples.map(s=>s.clientTokensPerSecond))};
    }catch(error){report.state=controller.signal.aborted?'cancelled':'failed';report.code=signal.aborted?(controller.signal.aborted?controller.signal.reason?.code||'baseline_cancelled':'baseline_time_budget_exceeded'):/^baseline_[a-z_]+$/.test(error.code||'')?error.code:'baseline_request_failed';}
    finally{clearInterval(monitor);report.finishedAt=this.now();}
    this.save(report);return report;
  }
}
module.exports={Baseline,nativeRequest,WORKLOAD};
