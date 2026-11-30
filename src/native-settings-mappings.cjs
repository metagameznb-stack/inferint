"use strict";
// Shipped adapters own native syntax. Catalogs supply names/types, never authority.
const S = require('./runner-settings.cjs');
const forbidden = new Set(['__proto__','prototype','constructor']);
const guarded = new Set(['model','messages','prompt','input','stream','stream_options','tools','tool_choice','max_tokens','max_completion_tokens','max_new_tokens','max_output_tokens','n_predict','num_predict','num_ctx','n_ctx','context_length','context_size','n','best_of','id_slot','cache_prompt','options']);
function safeKey(key) { if (forbidden.has(key) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) throw Error('Invalid native field: '+key); }
function requestFields(native, kind) {
  const result = {};
  for (const [key,value] of Object.entries(native)) {
    safeKey(key); if (guarded.has(key)&&!(kind==='ollama'&&['num_predict','num_ctx'].includes(key))) throw Error('Request field is managed by Inferint: '+key);
    Object.defineProperty(result,key,{value,enumerable:true,writable:true,configurable:true});
  }
  if (kind === 'ollama') {
    const catalog = require('../schemas/generated/ollama.json');
    for (const key of Object.keys(result)) if (!catalog.settings.some(d=>d.key===key)) throw Error('Ollama option has no reviewed native mapping: '+key);
    if (result.num_predict !== undefined && (!Number.isSafeInteger(result.num_predict)||result.num_predict<1)) throw Error('num_predict must be a positive bounded reply budget');
    if (result.num_ctx !== undefined && (!Number.isSafeInteger(result.num_ctx)||result.num_ctx<512)) throw Error('num_ctx must be at least 512');
    if (result.stop !== undefined && !(typeof result.stop==='string'||Array.isArray(result.stop)&&result.stop.every(x=>typeof x==='string'))) throw Error('stop must be a string or array of strings');
  }
  for (const key of ['temperature','top_p','min_p','top_k']) if (result[key]!==undefined && (typeof result[key]!=='number'||!Number.isFinite(result[key])||result[key]<0||(['top_p','min_p'].includes(key)&&result[key]>1))) throw Error('Invalid native sampling value: '+key);
  return result;
}
function removeFlags(args,names) {
  const out=[]; for(let i=0;i<args.length;i++) {const name=names.find(n=>args[i]===n||args[i].startsWith(n+'='));if(!name){out.push(args[i]);continue;}if(args[i]===name&&i+1<args.length&&!/^-(?!\d)/.test(args[i+1]))i++;}return out;
}
function flags(args,key,value,names=[key]) {
  let out=removeFlags(args,names);
  // true is a valueless switch; null/false remove it. A string "false" is a value.
  if(value===null||value===false)return out;
  if(value===true)return [...out,key];
  const values=Array.isArray(value)?value:[value];
  for(const v of values){if(!['string','number'].includes(typeof v)||!Number.isFinite(typeof v==='number'?v:0)||String(v).includes('\0'))throw Error('CLI values must be strings/numbers or repeated scalar values: '+key);out.push(key,String(v));}return out;
}
function profile(kind, before, native, catalog) {
  const next=structuredClone(before.profile),config=before.config?structuredClone(before.config):null,changes=[];
  for(const [key,value] of Object.entries(native.startup||{})) {
    if(!catalog.settings.some(d=>d.scope==='startup'&&d.key===key))throw Error('Startup setting has no reviewed adapter mapping: '+key);
    // Endpoint, identity, credentials and source configuration cannot move under an apply.
    if(/^(?:--)?(?:host|port|config|model|alias|api[-_]key|password|token|native|mmproj)$/.test(key))throw Error('Edit the stopped launch profile to change identity/endpoint settings: '+key);
    if(key.startsWith('--')) {
      if(!/^--[a-zA-Z0-9][a-zA-Z0-9-]*$/.test(key))throw Error('Invalid native flag');
      const mapped=require('./runner-adapters.cjs').profile(kind)?.settings.find(d=>d.flags?.includes(key));
      if(mapped&&value!==null){if(mapped.type==='integer'&&(!Number.isSafeInteger(value)||value<mapped.min||value>mapped.max)||mapped.type==='enum'&&!mapped.options.includes(value))throw Error('Native value violates the managed editor policy: '+key);}
      if(mapped&&value===null)throw Error('Removing a resource setting needs an explicit replacement value: '+key);
      const aliases=mapped?.flags||[key];
      if(config)config.args=flags(config.args,key,value,aliases);else next.args=flags(next.args,key,value,aliases);
      if(mapped) {delete next.settingsOverrides?.[mapped.id];changes.push({id:mapped.id,label:key,to:value});}
      else changes.push({id:({'--n-gpu-layers':'gpu_layers','--gpu-layers':'gpu_layers','--batch-size':'batch_size','--ubatch-size':'ubatch_size','--threads-batch':'threads_batch','--context-length':'context_tokens','--max-model-len':'context_tokens','--tensor-parallel-size':'tensor_parallel'})[key]||'native.startup.'+key,label:key,to:value});
    } else {
      safeKey(key); if(kind!=='strata'||!config||key==='args')throw Error('No configuration-file mapping for '+key);
      if(value===null)delete config[key];else config[key]=value;
      const mapped=require('./runner-adapters.cjs').profile(kind)?.settings.find(d=>d.configKey===key);
      if(mapped){if(mapped.type==='integer'&&(!Number.isSafeInteger(value)||value<mapped.min||value>mapped.max))throw Error('Native value violates the managed editor policy: '+key);delete next.settingsOverrides?.[mapped.id];}
      changes.push({id:mapped?.id||'native.startup.'+key,label:key,to:value});
    }
  }
  if(Object.keys(native.environment||{}).length) {
    const environment={...(next.environment||{})};
    for(const [key,value]of Object.entries(native.environment)) {
      if(!/^[A-Z][A-Z0-9_]*$/.test(key)||forbidden.has(key)||!catalog.settings.some(d=>d.scope==='environment'&&d.key===key)&&!(kind==='ollama'&&require('./optimization/managed-environment.cjs').validate({[key]:value},next.base)))throw Error('Environment setting has no reviewed adapter mapping: '+key);
      if(typeof value!=='string'||value.length>2048||/[\r\n\0]/.test(value))throw Error('Invalid native environment value: '+key);
      if(/^(?:PATH|PATHEXT|COMSPEC|NODE_OPTIONS|PYTHONPATH|LD_PRELOAD|OLLAMA_HOST|OLLAMA_MODELS)$/.test(key))throw Error('Edit the stopped launch profile to change '+key);
      environment[key]=value;const resourceKey=({OLLAMA_CONTEXT_LENGTH:'context_tokens',OLLAMA_NUM_PARALLEL:'parallel',OLLAMA_KV_CACHE_TYPE:'kv_format',HALOGEN_CTX:'context_tokens'})[key];changes.push({id:resourceKey||'native.environment.'+key,label:key,to:resourceKey==='context_tokens'||resourceKey==='parallel'?Number(value):value});
    }
    next.environment=environment;
  }
  if(next.args.length>200||next.args.some(a=>a.length>50000))throw Error('Native arguments exceed the managed profile budget');
  return {next,config,changes:changes.map(c=>({...c,native:true}))};
}
const openai={request:n=>requestFields(n,'openai'),profile};
module.exports={
  'llama.cpp':openai,strata:openai,lmstudio:{request:openai.request},
  halogen:openai,vllm:openai,sglang:openai,
  ollama:{transport:'ollama',modelProtocol:'ollama-copy',request:n=>requestFields(n,'ollama'),profile,model:n=>{
    const definitions=require('../schemas/generated/ollama-model.json').settings;
    for(const [key,value]of Object.entries(n)){safeKey(key);if(!definitions.some(d=>d.key===key))throw Error('Ollama model parameter has no reviewed mapping: '+key);}
    requestFields(Object.fromEntries(Object.entries(n).filter(([k])=>require('../schemas/generated/ollama.json').settings.some(d=>d.key===k))),'ollama');
    return structuredClone(n);
  }}
};
