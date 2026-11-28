'use strict';
const fs=require('node:fs'),path=require('node:path');
const S=require('../runner-settings.cjs'),{hash}=require('../observability/journal.cjs'),P=require('./portfolio-policy.cjs'),T=require('./portfolio-transports.cjs');
const clone=x=>JSON.parse(JSON.stringify(x));
const FLAGS={context_tokens:['--ctx-size','-c'],batch_size:['--batch-size','-b'],ubatch_size:['--ubatch-size','-ub'],threads:['--threads','-t'],gpu_layers:['--gpu-layers','--n-gpu-layers','-ngl']};
function cppClass(OwnedActor){return class PortfolioCpp extends OwnedActor{
 constructor(ctx){super(ctx);this.getDemand=ctx.getDemand;}
 async demand(c){return this.getDemand?this.getDemand(c):{inputTokens:256,outputTokens:256,shrinkAllowed:true,fingerprint:hash('synthetic-no-conversations')};}
 async resolve(t,o){const c=await super.resolve(t,o),s=c.snapshot,v=s.current;
  v.gpu_layers=v.gpu_layer_mode==='all'?s.model.geometry.layers+1:Math.min(v.gpu_layers,s.model.geometry.layers+1);
  v.speculative=S.readFlag(c.recipe.args,['--spec-type']).value||'none';c.budgetContext=t.baseline?.context||c.context;c.transport=T.cpp(c);c.demand=await this.demand(c);c.policy=this.store.state.resourcePolicy||{};
  c.identity=hash({identity:c.identity,values:v,demand:c.demand.fingerprint});return c;
 }
 async admit(c){P.eligible(c);if(!/^b11960(?:-|$)/.test(c.version)||S.readFlag(c.recipe.args,['--reasoning']).value!=='off'||S.readFlag(c.recipe.args,['--ctx-checkpoints','--swa-checkpoints','-ctxcp']).value!=='0'||S.readFlag(c.recipe.args,['--cache-ram','-cram']).value!=='0')throw Error('optimization_portfolio_explicit_cache_and_reasoning_required');if(c.recipe.args.some(a=>/^--(?:rpc|lora|mmproj|control-vector|tensor-split|split-mode|override-kv)(?:=|$)/.test(a)))throw Error('optimization_unsupported_memory_or_model_options');}
 async drafts(c){
  const result=[],configured=[...(this.store.state.optimizationDrafts||[])];
  // Only local, explicitly registered drafts or a colocated matching MTP asset.
  const target=c.snapshot.artifact.path,mtp=target.replace(/\.gguf$/i,'-mtp.gguf');if(fs.existsSync(mtp))configured.push({target,method:'draft-mtp',file:mtp});
  for(const d of configured.filter(d=>d.target===target&&['draft-simple','draft-mtp'].includes(d.method))){
   if(!path.isAbsolute(d.file)||!fs.existsSync(d.file))continue;const artifact=await this.resources.artifact(d.file);
   const verified=P.compatibleDraft(c.snapshot.artifact,artifact,d.method);
   if(verified)result.push({method:d.method,file:d.file,bytes:artifact.bytes,fingerprint:artifact.fingerprint,modifiedAt:artifact.modifiedAt,verified:true});
  }return result;
 }
 async plan(c,p){await this.admit(c);if(S.readFlag(c.recipe.args,['--model-draft','--spec-draft-model','-md']).value!==null)throw Error('optimization_non_speculative_baseline_required');const drafts=await this.drafts(c);return P.plan(c,{categories:p.categories,drafts});}
 async bound(c,patch,run,restoring){
  const basis={...c,context:run.baseline.context,minimumContext:restoring?2048:run.program.minimumContext},draft=run.program.drafts.find(d=>d.method===(patch.speculative||c.snapshot.current.speculative));
  const bound=P.envelope(basis,patch,draft);if(!bound.admissible)throw Error('optimization_candidate_resource_bound_missing');
  for(const d of run.program.drafts){const a=await this.resources.artifact(d.file);if(a.fingerprint!==d.fingerprint)throw Error('optimization_draft_changed');}return bound;
 }
 async apply(run,patch,{permanent=false}={}){
  if(Object.keys(patch).length!==1||!run.program.candidates.some(p=>hash(p.patch)===hash(patch)))throw Error('optimization_invalid_candidate');
  const p=clone(run.baseline.profile);for(const [key,value]of Object.entries(patch)){
   if(FLAGS[key])p.args=S.writeFlag(p.args,FLAGS[key],value);
   else if(key==='kv_format'){p.args=S.writeFlag(p.args,['--cache-type-k','-ctk'],value);p.args=S.writeFlag(p.args,['--cache-type-v','-ctv'],value);}
   else if(key==='kv_gpu_offload'){p.args=p.args.filter(a=>!['--kv-offload','-kvo','--no-kv-offload','-nkvo'].includes(a));p.args.push(value?'--kv-offload':'--no-kv-offload');}
   else if(key==='speculative'){p.args=S.writeFlag(p.args,['--spec-type'],value);const d=run.program.drafts.find(d=>d.method===value);if(value!=='ngram-simple'&&!d)throw Error('optimization_compatible_draft_missing');if(d){p.args=S.writeFlag(p.args,['--model-draft','--spec-draft-model','-md'],d.file);p.args=S.writeFlag(p.args,['--spec-draft-ngl'],'all');p.args=S.writeFlag(p.args,['--spec-draft-n-max'],3);}}
   else throw Error('optimization_invalid_candidate');
  }if(!permanent)p.args=S.writeFlag(p.args,['--log-verbosity','-lv'],4);return this.change(run,p,patch);
 }
 async restore(run){const c=await this.resolve(run,{fresh:true,restoring:true});if(c.identity!==run.baseline.identity){const patch=Object.fromEntries(Object.entries(run.baseline.snapshot.current).filter(([k,v])=>hash(v)!==hash(c.snapshot.current[k]??null)));await this.change(run,clone(run.baseline.profile),patch,true);}this.restoreBinding(run);}
 async bounds(c,run){return this.bound(c,{},run,false);}
 async coverage(c){const reports=await this.allocations(c),categories=new Set(reports.map(r=>r.category));if(!['model','kv','compute','output','rs'].every(x=>categories.has(x)))throw Error('optimization_native_allocation_coverage_missing');let draft=null;if(c.snapshot.current.speculative!=='none'){const rows=require('../observability/journal.cjs').journal(this.store.root).db(db=>db.prepare("SELECT record FROM events WHERE kind='engine.speculation.reported' AND json_extract(record,'$.context.pid')=? AND at>=? ORDER BY seq DESC LIMIT 1000").all(c.recipe.pid,require('./desktop.cjs').processStartedAt(c.recipe.startedAt)));draft=rows.map(r=>JSON.parse(r.record)).filter(r=>r.source==='engine-output'&&r.context.profileId===c.profile.id).map(r=>r.detail).find(r=>r.generated>0);if(!draft)throw Error('optimization_native_speculation_not_observed');}return {source:'pinned-engine-allocation-reports',categories:[...categories],pid:c.recipe.pid,draft};}
 async profile(run){return super.profile(run);}
};}
module.exports={cppClass};
