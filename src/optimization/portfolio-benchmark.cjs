'use strict';
const {Benchmark,looping}=require('./benchmark.cjs'),{hash}=require('../observability/journal.cjs');
const good=x=>Number.isFinite(x)&&x>0;
class PortfolioBenchmark{
 constructor({resolve,check=()=>{},onSample=()=>{}}){Object.assign(this,{resolve,check,onSample});}
 messages(contract,text){return [{role:'system',content:contract.systemPrompt},{role:'user',content:text}];}
 async encode(c,messages,signal){return c.transport.encode(messages,signal);}
 async complete(messages,maxTokens,signal){this.check();const c=await this.resolve(signal),encoded=await this.encode(c,messages,signal),upper=encoded.tokens?.length??encoded.upperTokens;if(!Number.isSafeInteger(upper)||upper+maxTokens>=c.context)throw Error('optimization_request_does_not_fit');const r=await c.transport.complete(messages,encoded,maxTokens,signal);this.check();if(r.truncated||!Number.isSafeInteger(r.inputTokens)||r.inputTokens<1||r.inputTokens+maxTokens>=c.context||!Number.isSafeInteger(r.completionTokens)||r.completionTokens<1||r.completionTokens>maxTokens||!r.text?.trim()||looping(r.text)||['decodeMs','ttftMs','prefillTps','wallMs'].some(k=>!good(r[k]))||r.countSource!=='server-usage')throw Error('optimization_native_metrics_incomplete');if(encoded.tokens&&r.inputTokens!==encoded.tokens.length)throw Error('optimization_tokenizer_usage_mismatch');return {encoded,response:{...r,tokens_predicted:r.completionTokens}};}
 async phase(contract,nonce,signal){const samples=[];for(let n=-1;n<contract.repetitions;n++){
  const c=await this.resolve(signal),goal=contract.representativeTokens||768;let lines=Math.max(4,Math.floor(goal/30)),messages,encoded;
  for(let i=0;i<10;i++){const prefix=Array.from({length:lines},(_,j)=>'Data '+hash(nonce+':'+n+':'+j).slice(0,20)+'.').join('\n'),prompt='[Workload '+nonce+' '+n+']\n'+prefix+'\n'+contract.prompts[Math.max(0,n)%contract.prompts.length];messages=this.messages(contract,prompt);encoded=await this.encode(c,messages,signal);const count=encoded.tokens?.length??encoded.upperTokens;if(count<=goal&&count>=goal*.85)break;lines=Math.max(1,Math.floor(lines*goal/count)-1);}
  const {response:r}=await this.complete(messages,contract.maxTokens,signal);if(r.completionTokens<32)throw Error('optimization_short_benchmark_reply');
  const s={success:true,tokenCountSource:r.countSource,inputTokens:r.inputTokens,completionTokens:r.completionTokens,decodeMs:r.decodeMs,ttftMs:r.ttftMs,prefillTps:r.prefillTps,wallMs:r.wallMs,inputHash:hash(messages),responseHash:hash(r.text),loopDetected:false,cache:r.cache,metricSources:r.metricSources,draft:r.draft||null};
  if(n>=0){samples.push(s);await this.onSample(s,n);}
 }return samples;}
 async quality(contract,signal){return Benchmark.prototype.quality.call(this,contract,signal);}
 async capacity(contract,signal){const checks=[];for(const fraction of contract.capacityFractions)for(const depth of contract.capacityDepths){
  const c=await this.resolve(signal),secret=hash(contract.hash+fraction+depth).slice(0,12).toUpperCase(),target=Math.floor((c.context-contract.maxTokens-64)*fraction);let lines=Math.floor(target/32),messages,encoded,count;
  for(let n=0;n<12;n++){const data=Array.from({length:lines},(_,j)=>'Entry '+j+': '+hash('portfolio-'+j).slice(0,20)+'.');data.splice(Math.floor(lines*depth),0,'Verification code: '+secret+'.');messages=this.messages(contract,data.join('\n')+'\nReturn only the verification code.');encoded=await this.encode(c,messages,signal);count=encoded.tokens?.length??encoded.upperTokens;if(count<=target&&count>=target*.9)break;lines=Math.max(4,Math.floor(lines*target/count)-1);}
  if(!encoded.tokens)throw Error('optimization_native_tokenizer_required_for_full_context');if(count>target||count<target*.85)throw Error('optimization_context_probe_not_sized');const {response:r}=await this.complete(messages,contract.maxTokens,signal);if(r.text.trim()!==secret)throw Error('optimization_full_context_quality_failed');checks.push({fraction,depth,inputTokens:r.inputTokens,sizing:'native-tokenizer',passed:true});
 }return {passed:true,contextTokens:(await this.resolve(signal)).context,concurrency:1,checks};}
}
module.exports={PortfolioBenchmark};
