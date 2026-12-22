'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {atomic}=require('../core.cjs'),{hash}=require('../observability/journal.cjs'),C=require('./constraints.cjs'),S=require('../runner-settings.cjs');
const GIB=1024**3,DAY=86400000,THREAD_FLAGS=['--threads','-t','--threads-batch','-tb'],LOG_FLAGS=['--log-verbosity','-lv'];
function without(args,flags){const a=[];for(let i=0;i<args.length;i++){if(flags.some(f=>args[i]===f||args[i].startsWith(f+'='))){if(!args[i].includes('='))i++;}else a.push(args[i]);}return a;}
function domain(snapshot,recipe){return hash({environment:snapshot.fingerprint,values:Object.fromEntries(Object.entries(snapshot.current).filter(([k])=>!['threads','threads_batch'].includes(k))),command:recipe.command,args:without(recipe.args,[...THREAD_FLAGS,...LOG_FLAGS])});}
function eligible(s,recipe){
 const v=s.current,a=recipe?.args||[],g=s.model.geometry;
 if(s.engine.id!=='llama.cpp'||!/^b11960(?:-|$)/.test(s.engine.version||'')||!s.engine.executableSha256||!s.engine.dependencyFingerprint||!['win32','linux'].includes(s.observations.os.value?.platform))throw Error('optimization_calibration_provider_unmapped');
 if(s.topology!=='dedicated'||s.pools.length!==2||!s.gpuPoolId||!s.artifact.completeMetadata||!g?.available||g.arch!=='qwen35')throw Error('optimization_dense_single_gpu_required');
 if(v.parallel!==1||Number(S.readFlag(a,['--parallel','-np']).value)!==1||!Number.isInteger(v.context_tokens)||v.context_tokens<2048||v.context_tokens>16384||v.kv_format!=='f16'||v.kv_gpu_offload!==true||v.flash_attention!==true||!Number.isInteger(v.threads)||!Number.isInteger(v.threads_batch)||!Number.isInteger(v.batch_size)||!Number.isInteger(v.ubatch_size))throw Error('optimization_explicit_single_user_settings_required');
 if(v.threads<1||v.threads_batch<1||v.threads>s.cpuLogicalThreads||v.threads_batch>s.cpuLogicalThreads)throw Error('optimization_explicit_cpu_thread_budget_required');
 if(!(v.gpu_layer_mode==='all'||v.gpu_layer_mode==='custom'&&v.gpu_layers>=g.layers+1))throw Error('optimization_full_gpu_placement_required');
 const cache=Number(S.readFlag(a,['--cache-ram','-cram']).value);if(S.readFlag(a,['--cache-ram','-cram']).value===null||!Number.isInteger(cache)||cache<0||cache>8192)throw Error('optimization_explicit_finite_prompt_cache_required');
 if(S.readFlag(a,['--reasoning']).value!=='off')throw Error('optimization_explicit_reasoning_off_required');
 if(S.readFlag(a,['--ctx-checkpoints','--swa-checkpoints','-ctxcp']).value!=='0')throw Error('optimization_explicit_checkpoint_budget_required');
 if(a.some(x=>/^--(?:rpc|lora|control-vector|model-draft|spec-draft-model|tensor-split|split-mode|device|override-kv)(?:=|$)/.test(x))||!['none',null].includes(S.readFlag(a,['--spec-type']).value))throw Error('optimization_unsupported_memory_or_model_options');
 return {cacheBytes:cache*1024**2,scope:domain(s,recipe)};
}
class Calibration{
 constructor({root,now=Date.now}){this.root=path.join(root,'optimization-calibration');fs.mkdirSync(this.root,{recursive:true});this.now=now;this.closures=new Map();this.provider=this.resolve.bind(this);this.provider.dependencies=this.dependencies.bind(this);}
 async dependencies(recipe){
  if(!recipe?.command)return null;const dir=path.dirname(recipe.command),files=[recipe.command,...fs.readdirSync(dir).filter(n=>/\.dll$/i.test(n)||(process.platform==="linux"&&/\.so(?:\.\d+)*$/.test(n))).map(n=>path.join(dir,n))];
  for(const file of recipe.runtimeFiles||[]){if(!path.isAbsolute(file))throw Error('optimization_absolute_dependency_required');files.push(file);}
  for(const flags of [['--mmproj','-mm'],['--chat-template-file']]){const p=S.readFlag(recipe.args||[],flags).value;if(p){if(!path.isAbsolute(p))throw Error('optimization_absolute_dependency_required');files.push(p);}}
  const sorted=[...new Set(files)].sort(),signature=hash(sorted.map(file=>{const s=fs.statSync(file);if(!s.isFile()||fs.lstatSync(file).isSymbolicLink())throw Error('optimization_dependency_unavailable');return [file,s.size,s.mtimeMs,s.ctimeMs,s.ino];}));
  if(this.closures.has(signature))return this.closures.get(signature);
  const records=[];for(const file of sorted){const before=fs.statSync(file),h=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))h.update(chunk);const after=fs.statSync(file);if(before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ctimeMs!==after.ctimeMs)throw Error('optimization_dependency_changed');records.push([file,h.digest('hex')]);}
  const fingerprint=hash(records);if(this.closures.size>8)this.closures.clear();this.closures.set(signature,fingerprint);return fingerprint;
 }
 file(s,recipe){return path.join(this.root,domain(s,recipe)+'.json');}
 record({snapshot:s,recipe,reports,observations,coverage}){
  const spec=eligible(s,recipe);if(!Array.isArray(reports)||!reports.length||!Array.isArray(observations)||observations.length<3||!coverage?.loading||!coverage?.halfContext||!coverage?.fullContext||!coverage?.decode||coverage.contextTokens!==s.current.context_tokens||coverage.concurrency!==1)throw Error('optimization_calibration_coverage_incomplete');
  const categories=new Set(reports.map(r=>r.category));for(const name of ['model','kv','compute','output'])if(!categories.has(name))throw Error('optimization_allocation_terms_incomplete');if(s.model.geometry.partial&&!reports.some(r=>['rs','recurrent','state','ssm'].includes(r.category)))throw Error('optimization_recurrent_allocation_missing');
  const terms=new Map();for(const r of reports){if(!Number.isSafeInteger(r.bytes)||r.bytes<0||!['model','kv','compute','output','rs','recurrent','state','ssm','graph'].includes(r.category))throw Error('optimization_allocation_terms_unmapped');const pool=/^CUDA0$/i.test(r.poolId)?s.gpuPoolId:/^(?:CPU(?:_Mapped)?|CUDA_Host)$/i.test(r.poolId)?'ram':null;if(!pool)throw Error('optimization_allocation_pool_unmapped');terms.set(pool+':'+r.category+':'+r.bytes,{...r,pool});}
  const bpt=C.bytesPerToken(s.model.geometry,'f16'),kv=Math.ceil(bpt*s.current.context_tokens*1.10);if(!Number.isSafeInteger(kv))throw Error('optimization_kv_bound_unavailable');
  const allocations=[];
  for(const pool of s.pools){
   const observed=observations.map(o=>o.pools.find(p=>p.id===pool.id));if(observed.some(p=>!p||p.totalBytes!==pool.totalBytes))throw Error('optimization_calibration_pool_changed');
   const peakUsed=Math.max(...observed.map(p=>p.totalBytes-p.availableBytes)),reported=[...terms.values()].filter(t=>t.pool===pool.id);
   // Account native terms, then charge the whole observed physical pool, never WDDM process credit.
   // RAM includes two weight copies for load staging; compute/recurrent buffers include overlap.
   const model=Math.max(s.artifact.bytes*(pool.kind==='ram'?2:1),reported.filter(t=>t.category==='model').reduce((n,t)=>n+t.bytes,0));
   const auxiliary=reported.filter(t=>!['model','kv'].includes(t.category)).reduce((n,t)=>n+t.bytes*(t.category==='output'?1:2),0);
   const analyticKv=pool.id===s.gpuPoolId?kv:0,residual=Math.max(0,peakUsed-model-auxiliary-analyticKv),uncertainty=Math.max(pool.kind==='vram'?GIB:2*GIB,Math.ceil((model+auxiliary)*.25));
   allocations.push({id:'calibrated-fixed-runtime',poolId:pool.id,bytes:model+auxiliary+residual+uncertainty+(pool.kind==='ram'?spec.cacheBytes+32*1024**2*(s.current.threads+s.current.threads_batch):0)});
  }
  const record={schema:'inferint.fixed-envelope-calibration/1',id:crypto.randomUUID(),fingerprint:s.fingerprint,scope:spec.scope,created:this.now(),expires:this.now()+DAY,current:s.current,command:recipe.command,args:recipe.args,allocations,coverage,nativeTerms:[...terms.values()].map(t=>({poolId:t.pool,category:t.category,bytes:t.bytes})),method:'pinned-dense-fixed-shape-native-terms-and-whole-pool-envelope/1',confidence:'estimated',ownResidentCredit:false,limitations:'Fixed text-only c1 envelope and non-growing CPU-thread changes only. Not UMA, multi-GPU, MoE, quantization, placement or arbitrary workspace growth.'};
  atomic(this.file(s,recipe),record);return record;
 }
 async resolve(s){
  const recipe=s.recipe;if(!recipe)return null;let record;try{eligible(s,recipe);record=JSON.parse(fs.readFileSync(this.file(s,recipe),'utf8'));}catch{return null;}
  if(record.schema!=='inferint.fixed-envelope-calibration/1'||record.expires<this.now()||record.fingerprint!==s.fingerprint||record.scope!==domain(s,recipe)||s.current.threads>record.current.threads||s.current.threads_batch>record.current.threads_batch)return null;
  return {fingerprint:s.fingerprint,current:s.current,allocations:record.allocations,allocationBoundsComplete:true,recurrentStateAccounted:true,calibration:{id:record.id,scope:record.scope,expires:record.expires,method:record.method,confidence:record.confidence,maxThreads:record.current.threads,maxThreadsBatch:record.current.threads_batch}};
 }
}
module.exports={Calibration,eligible,domain,without,THREAD_FLAGS,LOG_FLAGS};
