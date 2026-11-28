'use strict';
const {hash}=require('../observability/journal.cjs'),C=require('./constraints.cjs');
const GIB=1024**3;
const CATEGORIES=['context','batch','microbatch','threads','kv','offload','speculation'];
const SLOT_SIGNATURE_KEYS=['context_tokens','parallel','kv_format','kv_key_type','kv_value_type','model','tokenizer','rope_scaling','rope_scale'];
function compatibleDraft(base,draft,method){const b=C.geometry(base.fields||{}),f=draft.fields||{},arch=b.arch;if(!base.completeMetadata||!draft.completeMetadata||!b.available||f['general.architecture']!==arch||!(draft.bytes>0&&draft.bytes<base.bytes*2))return false;if(method==='draft-simple')return C.geometry(f).available===true;if(method!=='draft-mtp'||f[arch+'.block_count']!==b.layers+1)return false;for(const k of ['embedding_length','attention.head_count','attention.head_count_kv','attention.key_length','attention.value_length','full_attention_interval'])if(f[arch+'.'+k]!==base.fields[arch+'.'+k])return false;const original=base.fields[arch+'.attention.recurrent_layers'],extended=f[arch+'.attention.recurrent_layers'];return !original||Array.isArray(extended)&&extended.length===original.length+1&&original.every((v,i)=>extended[i]===v)&&extended.at(-1)===false;}
const CAPS={
 'llama.cpp':{context:true,batch:true,microbatch:true,threads:true,kv:true,offload:true,speculation:['ngram-simple','draft-simple','draft-mtp']},
 ollama:{context:true,batch:true,microbatch:false,threads:true,kv:false,offload:true,speculation:[]},
 lmstudio:{context:true,batch:true,microbatch:true,threads:false,kv:true,offload:true,speculation:[]}
};
function floor(demand,context){
 if(!Number.isSafeInteger(demand?.inputTokens)||demand.inputTokens<0||!Number.isSafeInteger(demand.outputTokens)||demand.outputTokens<1)throw Error('optimization_workload_demand_missing');
 const required=Math.max(2048,Math.ceil((demand.inputTokens+demand.outputTokens+Math.max(512,Math.ceil(demand.inputTokens*.25)))/256)*256);
 if(required>context)throw Error('optimization_current_context_too_small_for_workload');return required;
}
function plan(c,{categories=CATEGORIES,drafts=[]}={}){
 if(!Array.isArray(categories)||categories.some(x=>!CATEGORIES.includes(x)))throw Error('optimization_invalid_categories');
 const cap=CAPS[c.kind];if(!cap)throw Error('optimization_server_unmapped');const v=c.snapshot.current,minimum=c.demand.shrinkAllowed===false?c.context:floor(c.demand,c.context),candidates=[],blocked=[];if(v.speculative!=='none')throw Error('optimization_non_speculative_baseline_required');
 const add=(category,patch,accuracy='exact')=>{if(!categories.includes(category)||!Object.entries(patch).some(([k,x])=>JSON.stringify(v[k])!==JSON.stringify(x)))return;if(c.snapshot.savedSlots?.length&&Object.keys(patch).some(k=>SLOT_SIGNATURE_KEYS.includes(k))){blocked.push({category,code:'saved_native_state_requires_compatibility_review'});return;}candidates.push({category,patch,accuracy});};
 if(cap.context&&c.demand.shrinkAllowed!==false&&minimum<c.context){for(const n of [...new Set([Math.max(minimum,Math.ceil(c.context/2/256)*256),minimum])])if(n<c.context)add('context',{context_tokens:n});}
 else if(categories.includes('context'))blocked.push({category:'context',code:c.demand.shrinkAllowed===false?'multimodal_or_unknown_context_demand':'workload_headroom_preserved'});
 if(cap.batch&&Number.isSafeInteger(v.batch_size)){const low=Math.max(v.ubatch_size||32,Math.floor(v.batch_size/2/32)*32),high=Math.min(2048,v.batch_size*2);if(low<v.batch_size)add('batch',{batch_size:low});if(high>v.batch_size)add('batch',{batch_size:high});}
 if(cap.microbatch&&Number.isSafeInteger(v.ubatch_size)){for(const n of [Math.max(32,v.ubatch_size/2),Math.min(v.batch_size,v.ubatch_size*2)])if(Number.isInteger(n))add('microbatch',{ubatch_size:n});}
 if(cap.threads&&Number.isInteger(v.threads))for(const n of [...new Set([Math.max(1,Math.floor(v.threads*.75)),Math.max(1,Math.floor(v.threads*.5))])])add('threads',{threads:n});
 if(cap.kv&&v.flash_attention===true&&v.kv_format==='f16')add('kv',{kv_format:'q8_0'},'structured');
 else if(categories.includes('kv'))blocked.push({category:'kv',code:cap.kv?'flash_attention_and_f16_baseline_required':'daemon_wide_kv_precision_not_in_selected_model_authority'});
 if(cap.offload&&Number.isInteger(v.gpu_layers)){const step=Math.max(1,Math.ceil(c.snapshot.model.geometry.layers/8));if(v.gpu_layers>0)add('offload',{gpu_layers:Math.max(c.kind==='ollama'?1:0,v.gpu_layers-step)});if(v.gpu_layers<c.snapshot.model.geometry.layers+1)add('offload',{gpu_layers:Math.min(c.snapshot.model.geometry.layers+1,v.gpu_layers+step)});}
 if(cap.offload&&cap.kv&&v.kv_gpu_offload===true)add('offload',{kv_gpu_offload:false});
 if(categories.includes('speculation')){
  if(cap.speculation.includes('ngram-simple'))add('speculation',{speculative:'ngram-simple'});
  for(const method of ['draft-simple','draft-mtp']){const d=drafts.find(d=>d.method===method&&d.verified===true);if(cap.speculation.includes(method)&&d)add('speculation',{speculative:method});else if(cap.speculation.includes(method))blocked.push({category:'speculation',method,code:'compatible_local_draft_required'});}
  if(!cap.speculation.length)blocked.push({category:'speculation',code:'selected_server_exposes_no_verified_speculation_control'});
  if(c.kind==='lmstudio')blocked.push({category:'speculation',method:'draft-mtp',code:'sdk_bundled_mtp_does_not_expose_verified_sidecar_control'});
 }
 for(const category of categories)if(cap[category]===false)blocked.push({category,code:'native_control_unavailable'});
 const representativeTokens=Math.min(c.context-512,Math.max(768,Math.min(c.demand.inputTokens||2048,4096)));
 return {schema:'inferint.optimization-program/3',kind:c.kind,minimumContext:minimum,demand:c.demand,categories,representativeTokens:Math.min(representativeTokens,minimum-512),candidates,blocked,drafts,policy:'decode-then-latency-then-context-then-prefill/1',maxCandidates:candidates.length};
}
function eligible(c){const s=c.snapshot,v=s.current;if(!CAPS[c.kind]||s.observations.os.value?.platform!=='win32'||s.topology!=='dedicated'||s.pools.length!==2||!s.artifact.completeMetadata||!s.model.geometry?.available||s.model.geometry.arch!=='qwen35'||v.parallel!==1||c.context<2048||c.context>16384||!Number.isSafeInteger(v.batch_size)||v.batch_size<32||!Number.isSafeInteger(v.threads)||v.threads<1||v.flash_attention!==true||!['f16','q8_0'].includes(v.kv_format))throw Error('optimization_portfolio_provider_or_shape_unmapped');if(!Number.isSafeInteger(s.cpuLogicalThreads)||s.cpuLogicalThreads<1||v.threads>s.cpuLogicalThreads||v.threads_batch!=null&&(!Number.isSafeInteger(v.threads_batch)||v.threads_batch<1||v.threads_batch>s.cpuLogicalThreads)||c.kind!=='ollama'&&(!Number.isSafeInteger(v.ubatch_size)||v.ubatch_size<1||v.ubatch_size>v.batch_size||!Number.isSafeInteger(v.threads_batch)))throw Error('optimization_explicit_cpu_and_microbatch_budget_required');if(!s.engine.executableSha256||!s.engine.dependencyFingerprint)throw Error('optimization_runtime_closure_missing');}
// Fixed, intentionally conservative allocation envelope. No WDDM own-residency credit.
// Native allocation/SDK estimates and live coverage must independently validate it.
function envelope(c,patch={},draft=null){
 eligible(c);const v={...c.snapshot.current,...patch},s=c.snapshot,g=s.model.geometry;
 if(s.savedSlots?.length&&Object.keys(patch).some(k=>SLOT_SIGNATURE_KEYS.includes(k)&&patch[k]!==s.current[k]))throw Error('optimization_saved_native_state_requires_compatibility_review');
 if(Object.keys(patch).length>1||v.context_tokens>c.context||v.context_tokens<2048||v.batch_size>2048||v.ubatch_size>v.batch_size||v.ubatch_size>1024||v.threads>s.cpuLogicalThreads||v.gpu_layers<(c.kind==='ollama'?1:0)||v.gpu_layers>g.layers+1||!['f16','q8_0'].includes(v.kv_format))throw Error('optimization_candidate_outside_bounded_search');
 const bpt=C.bytesPerToken(g,v.kv_format);if(!Number.isSafeInteger(bpt))throw Error('optimization_kv_geometry_unknown');
 const kv=Math.ceil(bpt*v.context_tokens*1.25),workspace=Math.max(2*GIB,Math.ceil((g.embedding||s.model.fields?.[g.arch+'.embedding_length']||4096)*g.layers*(v.ubatch_size||v.batch_size)*4*8));
 const extraRam=draft?Math.ceil(draft.bytes*3+GIB):0,extraGpu=draft?Math.ceil(draft.bytes*1.25+GIB):0,checkpoints=c.nativeConfig?.contextCheckpoints||0;if(!Number.isSafeInteger(checkpoints)||checkpoints<0||checkpoints>32)throw Error('optimization_checkpoint_budget_unmapped');
 const allocations=[{id:'portfolio-fixed-envelope',poolId:'ram',bytes:Math.ceil(s.artifact.bytes*3+workspace+12*GIB+extraRam+checkpoints*(kv+workspace/4))},{id:'portfolio-fixed-envelope',poolId:s.gpuPoolId,bytes:Math.ceil(s.artifact.bytes*1.25+workspace+2*GIB+extraGpu)}];
 // KV is accounted by the shared solver in the actual selected physical pool.
 const snapshot={...s,current:v,allocations,allocationBoundsComplete:false,recurrentStateAccounted:false,calibration:null,policy:c.policy||{},workload:{minContextTokens:c.minimumContext||2048,minParallel:1}};
 const assessment=C.evaluate({...snapshot,policy:c.policy||{},proposed:{}},{});
 return {schema:'inferint.portfolio-envelope/1',confidence:'estimated',configurationHash:hash(v),environmentFingerprint:s.fingerprint,kvBytes:kv,workspaceBytes:workspace,allocations,snapshot,assessment,admissible:assessment.violations.length===0&&assessment.unknowns.every(x=>['peak_allocation_unknown','recurrent_state_unknown'].includes(x.code)),scope:'pinned dense Qwen3.5; c1; context <= baseline; batch <=2048; microbatch <=1024; same runtime/artifact'};
}
function calibration(bound,{observations,nativeCoverage,capacity,workloadHash,now=Date.now()}){
 if(!bound.admissible||!Array.isArray(observations)||observations.length<3||!nativeCoverage||!capacity?.passed||capacity.concurrency!==1||capacity.contextTokens!==bound.snapshot.current.context_tokens||capacity.checks?.length!==6||capacity.checks.some(c=>!c.passed))throw Error('optimization_calibration_coverage_incomplete');
 const allocations=bound.allocations.map(a=>{const used=observations.map(o=>{const p=o.pools.find(p=>p.id===a.poolId);if(!p)throw Error('optimization_calibration_pool_visibility_missing');return p.totalBytes-p.availableBytes;});return {...a,bytes:Math.max(a.bytes,Math.max(...used))};});
 return {schema:'inferint.portfolio-calibration/1',id:require('node:crypto').randomUUID(),configurationHash:bound.configurationHash,environmentFingerprint:bound.environmentFingerprint,workloadHash,created:now,expires:now+86400000,allocations,concurrency:1,contextTokens:capacity.contextTokens,nativeCoverage:hash(nativeCoverage),coveragePassed:true,observationCount:observations.length,confidence:'estimated',scope:bound.scope};
}
function qualify(bound,proof,workloadHash,now=Date.now()){
 if(!bound.admissible||!proof||proof.schema!=='inferint.portfolio-calibration/1'||!proof.coveragePassed||proof.observationCount<3||proof.expires<now||proof.configurationHash!==bound.configurationHash||proof.environmentFingerprint!==bound.environmentFingerprint||proof.workloadHash!==workloadHash)throw Error('optimization_exact_shape_calibration_missing');
 const allocations=bound.allocations.map(a=>{const found=proof.allocations.find(p=>p.id===a.id&&p.poolId===a.poolId);if(!found)throw Error('optimization_calibration_pool_visibility_missing');return {...a,bytes:Math.max(a.bytes,found.bytes)};});
 return {...bound,calibrationId:proof.id,assessment:C.evaluate({...bound.snapshot,allocations,allocationBoundsComplete:true,recurrentStateAccounted:true,proposed:{},policy:bound.snapshot.policy||{}},{})};
}
const median=a=>{const b=[...a].sort((x,y)=>x-y);return b.length%2?b[(b.length-1)/2]:(b[b.length/2-1]+b[b.length/2])/2;};
function compare(groups,{patch={},current={},accuracy='exact'}={}){
 if(groups.length!==3||groups.some(g=>g.length!==6||g.some(s=>!s.success||s.tokenCountSource!=='server-usage'||!Number.isSafeInteger(s.completionTokens)||s.completionTokens<32||['decodeMs','ttftMs','prefillTps','wallMs'].some(k=>!Number.isFinite(s[k])||s[k]<=0))))return {status:'inconclusive',reason:'unreliable_native_measurements'};
 const stats=groups.map(g=>({decode:median(g.map(s=>(s.completionTokens-1)*1000/s.decodeMs)),ttft:median(g.map(s=>s.ttftMs)),prefill:median(g.map(s=>s.prefillTps)),wall:median(g.map(s=>s.wallMs))}));
 const [a,b,z]=stats,drift=Math.max(...['decode','ttft','prefill','wall'].map(k=>Math.max(a[k],z[k])/Math.min(a[k],z[k])-1));if(drift>.05)return {status:'inconclusive',reason:'control_drift',stats,drift};
 if(groups[1].some((s,n)=>[0,2].some(i=>s.inputHash!==groups[i][n].inputHash||s.inputTokens!==groups[i][n].inputTokens||accuracy==='exact'&&s.responseHash!==groups[i][n].responseHash)))return {status:'rejected',reason:'input_or_output_disagreement',stats};
 const decodeGain=Math.min(b.decode/a.decode-1,b.decode/z.decode-1),ttftGain=Math.min(1-b.ttft/a.ttft,1-b.ttft/z.ttft),prefillGain=Math.min(b.prefill/a.prefill-1,b.prefill/z.prefill-1),contextGain=patch.context_tokens?1-patch.context_tokens/current.context_tokens:0;
 if(decodeGain<-.03||ttftGain<-.03||prefillGain<-.03||b.wall>Math.min(a.wall,z.wall)*1.03)return {status:'rejected',reason:'important_metric_regression',stats,decodeGain,ttftGain,prefillGain,contextGain};
 const noise=Math.max(.05,...[0,2].map(i=>{const r=groups[i].map(s=>(s.completionTokens-1)*1000/s.decodeMs),m=median(r);return median(r.map(x=>Math.abs(x-m)))/m*2;}));
 const objective=decodeGain>noise?'decode':ttftGain>.08?'ttft':contextGain>=.25?'context':prefillGain>.08?'prefill':null;
 return {status:objective?'candidate':'no_proven_gain',objective,rank:objective?(['prefill','context','ttft','decode'].indexOf(objective)+1)*100+(objective==='decode'?decodeGain:objective==='ttft'?ttftGain:objective==='context'?contextGain:prefillGain):0,stats,decodeGain,ttftGain,prefillGain,contextGain,noise};
}
module.exports={plan,floor,eligible,envelope,calibration,qualify,compare,compatibleDraft,CATEGORIES,CAPS,median};
