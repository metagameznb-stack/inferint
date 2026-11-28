'use strict';
const {nativeRequest}=require('./baseline.cjs'),{hash}=require('../observability/journal.cjs');
const positive=x=>Number.isFinite(x)&&x>0;
function looping(text){const words=text.split(/\s+/),g=[];for(let i=0;i+8<=words.length;i++)g.push(words.slice(i,i+8).join(' '));return g.length>40&&1-new Set(g).size/g.length>.5;}
class Benchmark{
 constructor({request=nativeRequest,resolve,check=()=>{},onSample=()=>{}}){Object.assign(this,{request,resolve,check,onSample});}
 messages(contract,text){return [{role:'system',content:contract.systemPrompt},{role:'user',content:text}];}
 async encode(connection,messages,signal){const t=await this.request(connection,'/apply-template',{messages,add_generation_prompt:true},signal);if(typeof t.prompt!=='string')throw Error('optimization_template_missing');const e=await this.request(connection,'/tokenize',{content:t.prompt,add_special:false,parse_special:true},signal);if(!Array.isArray(e.tokens)||!e.tokens.length||e.tokens.some(x=>!Number.isSafeInteger(x)||x<0))throw Error('optimization_tokenizer_missing');return {tokens:e.tokens,templateHash:hash(t.prompt),tokenHash:hash(e.tokens)};}
 async complete(messages,maxTokens,signal){this.check();const c=await this.resolve(signal),encoded=await this.encode(c,messages,signal);if(encoded.tokens.length+maxTokens>=c.context)throw Error('optimization_request_does_not_fit');this.check();const r=await this.request(c,'/completion',{prompt:encoded.tokens,n_predict:maxTokens,temperature:0,seed:42,cache_prompt:false,stream:true},signal);this.check();if(r.truncated===true||r.tokens_evaluated!==encoded.tokens.length||r.timings?.cache_n!==0||r.timings?.prompt_n!==encoded.tokens.length||!Number.isInteger(r.tokens_predicted)||r.tokens_predicted<1||r.tokens_predicted>maxTokens||!r.text?.trim()||!positive(r.ttftMs)||!positive(r.wallMs)||!positive(r.timings?.prompt_per_second)||!positive(r.timings?.predicted_per_second)||looping(r.text))throw Error('optimization_unreliable_sample');return {encoded,response:r};}
 async phase(contract,nonce,signal){const samples=[];for(let n=-1;n<contract.repetitions;n++){
  const text='[Optimization '+nonce+' '+n+'] '+(n<0?'Explain how to verify a backup. Write at least 500 words.':contract.prompts[n%contract.prompts.length]);
  const {encoded,response:r}=await this.complete(this.messages(contract,text),contract.maxTokens,signal);if(r.tokens_predicted<32)throw Error('optimization_short_benchmark_reply');
  const s={success:true,tokenCountSource:'server-usage',completionTokens:r.tokens_predicted,inputTokens:encoded.tokens.length,decodeMs:r.timings.predicted_ms,ttftMs:r.ttftMs,wallMs:r.wallMs,prefillTps:r.timings.prompt_per_second,tokenHash:encoded.tokenHash,templateHash:encoded.templateHash,responseHash:hash(r.text),loopDetected:false};if(!positive(s.decodeMs))throw Error('optimization_native_timings_missing');if(n>=0){samples.push(s);await this.onSample(s,n);}
 }return samples;}
 async quality(contract,signal){
 const cases=[['Reply only with the sum of 17 and 26 as digits.','43'],['Reply only with the exact identifier OPTIMIZE_CHECK_7391.','OPTIMIZE_CHECK_7391'],['Reply only with this JSON, without Markdown: {"ok":true,"value":7}',null]];
 if(contract.workload==='coding')cases.push(['Return only a Python function named add(a, b) which returns a + b. No explanation.',undefined]);
 for(const [prompt,expected]of cases){const {response:r}=await this.complete(this.messages(contract,prompt),128,signal),text=r.text.trim();if(expected===null){let v;try{v=JSON.parse(text);}catch{throw Error('optimization_quality_json_failed');}if(JSON.stringify(v)!=='{"ok":true,"value":7}')throw Error('optimization_quality_json_failed');}else if(expected===undefined){if(!/def add\(a,\s*b\):\s*\n?\s*return a\s*\+\s*b/.test(text))throw Error('optimization_quality_code_failed');}else if(text!==expected)throw Error('optimization_quality_exact_failed');}
 return {passed:true,checks:cases.length,scope:contract.workload+' synthetic text assistance; no tool or repository execution'};
 }
 async capacity(contract,signal){const results=[];
 for(const fraction of contract.capacityFractions)for(const depth of contract.capacityDepths){
  const secret=hash(contract.hash+':'+fraction+':'+depth).slice(0,12).toUpperCase(),c=await this.resolve(signal);let count=Math.floor(contract.contextTokens*fraction/32),messages,encoded;
  for(let n=0;n<8;n++){this.check();const lines=Array.from({length:count},(_,i)=>'Reference '+i+': '+hash('optimization-reference-'+i).slice(0,20)+'. Ordinary reference data.');lines.splice(Math.floor(count*depth),0,'The verification code is '+secret+'.');messages=this.messages(contract,lines.join('\n')+'\nReply only with the verification code.');encoded=await this.encode(c,messages,signal);const target=Math.floor((contract.contextTokens-contract.maxTokens-32)*fraction);if(encoded.tokens.length<=target&&encoded.tokens.length>=target*.95)break;count=Math.max(8,Math.floor(count*target/encoded.tokens.length)-2);}
  const target=Math.floor((contract.contextTokens-contract.maxTokens-32)*fraction);if(encoded.tokens.length<target*.9)throw Error('optimization_capacity_target_not_reached');const {encoded:accepted,response:r}=await this.complete(messages,contract.maxTokens,signal);if(accepted.tokenHash!==encoded.tokenHash||r.text.trim()!==secret)throw Error('optimization_full_context_quality_failed');results.push({fraction,depth,inputTokens:encoded.tokens.length,passed:true});
 }return {passed:true,concurrency:1,contextTokens:contract.contextTokens,checks:results};
 }
}
module.exports={Benchmark,looping};
