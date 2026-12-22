'use strict';
const crypto=require('node:crypto'),path=require('node:path'),fs=require('node:fs');
const core=require('../core.cjs'),S=require('../runner-settings.cjs');
const {hash,journal}=require('../observability/journal.cjs');
const {Calibration,eligible}=require('./calibration.cjs');
const {Experiments}=require('./experiments.cjs');
const {inspect}=require('./watchdog.cjs');
const clone=x=>JSON.parse(JSON.stringify(x));
const identityPath=file=>process.platform==='win32'?path.resolve(file).toLowerCase():path.resolve(file);
const samePath=(a,b)=>identityPath(a)===identityPath(b);
function processStartedAt(stamp){const m=/^\/Date\((\d+)(?:[+-]\d+)?\)\/$/.exec(stamp||''),value=m?Number(m[1]):Date.parse(stamp);if(!Number.isFinite(value))throw Error('optimization_process_start_unverified');return new Date(value).toISOString();}

// Only the app supervisor may restart these profiles. A discovered external endpoint
// is deliberately insufficient authority, even if its control adapter supports restart.
class OwnedActor{
 constructor({store,resources,control,settings,running,isBusy,keyFor,emit=()=>{}}){Object.assign(this,{store,resources,control,settings,running,isBusy,keyFor,emit});this.expected=new Map();}
 profileFor(t){const p=this.store.state.profiles.find(p=>p.base===t.base&&this.running.has(p.id));if(!p)throw Error('optimization_owned_profile_required');return p;}
 async resolve(t,{fresh=false,restoring=false}={}){
  const p=this.profileFor(t),entry=this.running.get(p.id),binding=this.control.binding(t.base,t.model);
  if(!binding||binding.kind!=='llama.cpp'||['unloaded','recovery-required'].includes(binding.status))throw Error('optimization_approved_cpp_controls_required');
  if((!restoring&&this.isBusy())||entry.child.exitCode!==null||entry.child.signalCode!==null)throw Error('optimization_requires_idle_model');
  const expected=this.expected.get(p.id);if(expected&&S.revision(S.capture(p,{kind:'llama.cpp'}))!==expected)throw Error('optimization_profile_changed');
  if(!await this.settings.endpointOwned(p))throw Error('optimization_process_ownership_changed');
  const observed=await this.control.sync(binding),captured=observed?.captured,recipe=captured?.recipe;
  if(!observed?.online||captured.loaded!==true||captured.busy!==0||recipe?.pid!==entry.child.pid||!samePath(recipe.command,p.command)||hash(recipe.args)!==hash(p.args))throw Error('optimization_process_identity_or_idle_unverified');
  const connection=this.store.state.connections.find(c=>c.base===t.base);if(!connection?.models.some(m=>m.id===t.model))throw Error('optimization_model_changed');
  const snapshot=await this.resources.collect({base:t.base,model:t.model,binding,captured,fresh});
  const identity=hash({profile:S.revision(S.capture(p,connection)),command:recipe.command,args:recipe.args,values:snapshot.current,environment:snapshot.fingerprint});
  return {base:t.base,model:t.model,key:this.keyFor(connection),kind:binding.kind,version:snapshot.engine.version,context:captured.context,profile:clone(p),recipe:clone(recipe),snapshot,identity,bindingState:{requested:clone(binding.requested||{}),overrides:clone(binding.overrides||{})}};
 }
 async reserve(run){
  if(this.control.locks.size||this.isBusy())throw Error('optimization_requires_idle_model');
  const c=await this.resolve(run,{fresh:true});if(c.identity!==run.baseline.identity)throw Error('optimization_target_changed');
  this.control.locks.add(run.base);this.expected.set(c.profile.id,S.revision(S.capture(c.profile,{kind:'llama.cpp'})));
  try{core.atomic(path.join(this.store.root,'optimization-runs',run.id+'.context.json'),{base:run.base,model:run.model,chats:this.store.state.chats.filter(c=>this.store.state.connections.find(x=>x.id===c.connectionId)?.base===run.base),created:new Date().toISOString(),cachePolicy:'Conversation history is authoritative; native KV is rebuilt after restart.'});}
  catch(e){this.control.locks.delete(run.base);this.expected.delete(c.profile.id);throw e;}
  return()=>{this.expected.delete(c.profile.id);this.control.locks.delete(run.base);this.emit();};
 }
 async rebind(run,desired){
  const connection=await core.inspect(run.base,this.keyFor(this.store.state.connections.find(c=>c.base===run.base))),binding=this.control.binding(run.base,run.model),authority=await this.control.drivers['llama.cpp'].authorize(connection,run.model);
  const entry=this.running.get(desired.id),r=authority.recipe;
  if(!entry||r.pid!==entry.child.pid||!samePath(r.command,desired.command)||hash(r.args)!==hash(desired.args)||!await this.settings.endpointOwned(desired))throw Error('optimization_process_ownership_changed');
  binding.authority=authority;binding.status='ready';this.store.save();this.expected.set(desired.id,S.revision(S.capture(desired,connection)));
  const o=await this.control.sync(binding);if(!o?.online||o.captured.busy!==0)throw Error('optimization_process_readback_failed');
 }
 async change(run,desired,patch={},restoring=false){
  const c=await this.resolve(run,{fresh:true,restoring});if(this.admit)await this.admit(c,run);else eligible(c.snapshot,c.recipe);if(c.snapshot.fingerprint!==run.baseline.snapshot.fingerprint)throw Error('optimization_environment_changed');
  inspect(await this.resources.platform.sample(),this.store.state.resourcePolicy||{});
  if(this.bound)await this.bound(c,patch,run,restoring);else if(Object.keys(patch).length&&this.resources.evaluateSnapshot(c.snapshot,patch,{}).feasibility!=='feasible')throw Error('optimization_candidate_resource_bound_missing');
  const connection=this.store.state.connections.find(c=>c.base===run.base),before=S.capture(c.profile,connection),token=crypto.randomUUID();
  const plan={profileId:c.profile.id,kind:'llama.cpp',runnerVersion:connection.props?.build_info??null,created:Date.now(),before,revision:S.revision(before),next:clone(desired),config:null,changes:Object.keys(patch).length?Object.entries(patch).map(([key,to])=>({id:key==='threads'?'runner.threads':'optimization.'+key,label:key,from:c.snapshot.current[key],to})):[{id:'optimization.profiling',label:'Optimization launch profile',from:null,to:null}],expectedModels:[run.model]};
  plan.assertCurrent=async stage=>{
   this.assertClaim?.();
   if(c.snapshot.artifact.observedPath&&fs.realpathSync(c.snapshot.artifact.observedPath)!==c.snapshot.artifact.path)throw Error('optimization_model_changed');
   const stat=fs.statSync(c.snapshot.artifact.path);if(stat.size!==c.snapshot.artifact.bytes||stat.mtimeMs!==c.snapshot.artifact.modifiedAt)throw Error('optimization_model_changed');
   if(await this.resources.calibration.dependencies(c.recipe)!==c.snapshot.engine.dependencyFingerprint)throw Error('optimization_engine_changed');
   if(stage.endsWith('launching'))inspect(await this.resources.platform.sample(),this.store.state.resourcePolicy||{});
   this.assertClaim?.();
  };
  // The original immutable run checkpoint, not the preceding trial, is the recovery authority.
  this.assertClaim?.();run.pendingProfile=clone(desired);core.atomic(path.join(this.store.root,'optimization-runs',run.id+'.json'),run);
  this.settings.transactions.plans.set(token,plan);
  try{await this.settings.transactions.apply(token);}
  catch(e){const p=this.store.state.profiles.find(p=>p.id===desired.id);if(p&&this.running.has(p.id))await this.rebind(run,p).catch(()=>{});throw e;}
  await this.rebind(run,desired);
  const after=await this.resolve(run,{fresh:true,restoring});if(hash(after.snapshot.current)!==hash({...c.snapshot.current,...patch}))throw Error('optimization_effective_config_changed');return after;
 }
 async profile(run){const p=clone(run.baseline.profile);p.args=S.writeFlag(p.args,['--log-verbosity','-lv'],4);return this.change(run,p);}
 async apply(run,patch){if(Object.keys(patch).length!==1||!Number.isInteger(patch.threads)||patch.threads<1||patch.threads>=run.baseline.snapshot.current.threads)throw Error('optimization_invalid_candidate');const p=clone(run.baseline.profile);p.args=S.writeFlag(p.args,['--threads','-t'],patch.threads);return this.change(run,p,patch);}
 async restore(run){
  const p=this.store.state.profiles.find(p=>p.id===run.baseline.profile.id);if(!p)throw Error('optimization_profile_missing');
  const desired=clone(run.baseline.profile);let current;const deadline=Date.now()+10000;
  do{try{current=await this.resolve(run,{fresh:true,restoring:true});break;}catch(e){if(e.message!=='optimization_process_identity_or_idle_unverified'||Date.now()>=deadline)throw e;await new Promise(r=>setTimeout(r,250));}}while(Date.now()<deadline);
  if(!current)throw Error('optimization_restore_idle_unverified');
  if(current.identity===run.baseline.identity){this.restoreBinding(run);return;}
  // Restoring is also a restart: fresh pressure checks apply, including after cancellation.
  await this.change(run,desired,{threads:run.baseline.snapshot.current.threads},true);
  this.restoreBinding(run);
 }
 restoreBinding(run){if(!run.baseline.bindingState)return;const b=this.control.binding(run.base,run.model);b.requested=clone(run.baseline.bindingState.requested);b.overrides=clone(run.baseline.bindingState.overrides);this.store.save();}
 async allocations(c){return journal(this.store.root).db(db=>db.prepare("SELECT record FROM events WHERE kind='engine.allocation.reported' AND at>=? ORDER BY seq DESC LIMIT 4000").all(processStartedAt(c.recipe.startedAt)).map(r=>JSON.parse(r.record)).filter(r=>r.source==='engine-output'&&r.context.pid===c.recipe.pid&&r.context.profileId===c.profile.id).map(r=>r.detail))||[];}
 async disable(run){const id=run.baseline.profile.id,p=this.store.state.profiles.find(p=>p.id===id),entry=this.running?.get(id);if(p)p.desiredRunning=false;if(entry?.profile)entry.profile.desiredRunning=false;const b=this.control.binding(run.base,run.model);if(b)b.status='recovery-required';this.store.save();this.emit();}
 interrupted(run){
  const p=this.store.state.profiles.find(p=>p.id===run.baseline?.profile?.id);if(!p)return;
  // Process ownership does not survive an app crash. Restore stored configuration,
  // disable autostart, and require a human to inspect/re-establish ownership.
  const expected=run.pendingProfile||run.baseline.profile;
  if(S.revision(S.capture(p,{kind:'llama.cpp'}))===S.revision(S.capture(expected,{kind:'llama.cpp'})))Object.assign(p,clone(run.baseline.profile));
  p.desiredRunning=false;const b=this.control.binding(run.base,run.model);if(b)b.status='recovery-required';this.store.save();
 }
 async acknowledge(run){this.interrupted(run);}
 async verified(run,c){
  if(run.program&&run.winner.context_tokens){const b=this.control.binding(run.base,run.model);b.overrides.max_tokens=run.program.demand.outputTokens;c.snapshot.current.max_tokens=run.program.demand.outputTokens;}
  const binding=this.control.binding(run.base,run.model);Object.assign(binding.requested,run.winner);binding.status='ready';this.store.save();
  this.resources.transition('committed',{binding,job:{before:{values:run.baseline.snapshot.current},verification:{values:c.snapshot.current},changes:run.winner,resourcePreflight:this.resources.evaluateSnapshot(c.snapshot,{},{}),id:run.id}});
  const file=path.join(this.resources.root,binding.id+'.json');let state={};try{state=JSON.parse(require('node:fs').readFileSync(file,'utf8'));}catch{}
  state.last_known_good={runId:run.id,configurationHash:hash(c.snapshot.current),environmentFingerprint:c.snapshot.fingerprint,workloadHash:run.workload.hash,calibrationId:c.snapshot.calibration.id,expires:c.snapshot.calibration.expires,scope:'synthetic text assistance; c1',verifiedAt:new Date().toISOString()};core.atomic(file,state);
 }
}
function createDesktop(ctx){
 const calibration=new Calibration({root:ctx.store.root});ctx.resources.calibration=calibration.provider;
 const actor=ctx.legacy?new OwnedActor(ctx):new (require('./portfolio-actor.cjs').Router)({...ctx,isBusy:ctx.foregroundBusy||ctx.isBusy},OwnedActor),optimizer=new Experiments({...ctx,actor,calibration});
 const portfolioStage=async(id,options={})=>{options.signal?.throwIfAborted();const suggestion=ctx.suggestions.get(id);if(!suggestion?.runId)throw Error('optimization_proposal_missing');if(optimizer.active&&optimizer.active.id!==suggestion.runId)throw Error('optimization_requires_idle_model');return require('./portfolio.cjs').stage.call(optimizer,optimizer.read(suggestion.runId),options);};
 ctx.suggestions.portfolioStage=portfolioStage;
 ctx.handle('optimization-draft-register',async p=>{
  if(optimizer.active||ctx.isBusy())throw Error('optimization_requires_idle_model');if(!['draft-simple','draft-mtp'].includes(p?.method)||!ctx.pickDraft)throw Error('optimization_draft_registration_unavailable');
  const target=optimizer.target(p),c=await actor.resolve(target,{fresh:true});if(!require('./portfolio-policy.cjs').CAPS[c.kind]?.speculation.includes(p.method))throw Error('optimization_draft_control_unavailable');const file=await ctx.pickDraft();if(!file)return {cancelled:true};
  const artifact=await ctx.resources.artifact(file),g=require('./constraints.cjs').geometry(artifact.fields),base=c.snapshot.model.geometry;
  if(!require('./portfolio-policy.cjs').compatibleDraft(c.snapshot.artifact,artifact,p.method))throw Error('optimization_static_draft_compatibility_failed');
  const draft={target:c.snapshot.artifact.path,method:p.method,file,bytes:artifact.bytes,fingerprint:artifact.fingerprint,modifiedAt:artifact.modifiedAt,verified:true,verification:'Static architecture and file identity; native quality and greedy agreement still required'};
  ctx.store.state.optimizationDrafts=(ctx.store.state.optimizationDrafts||[]).filter(d=>d.target!==draft.target||d.method!==draft.method).concat(draft);ctx.store.save();return {registered:true,method:p.method,bytes:draft.bytes,verification:draft.verification};
 });
 for(const [name,fn]of Object.entries({
  'optimization-status':p=>optimizer.status(p),
  'optimization-preview':p=>optimizer.preview(p),
  'optimization-start':p=>optimizer.start(p),
  'optimization-cancel':p=>optimizer.cancel(p.id),
  'optimization-apply':p=>optimizer.apply(p.id),
  'optimization-recovery-acknowledge':p=>optimizer.acknowledge(p.id)
 }))ctx.handle(name,fn);
 return optimizer;
}
module.exports={OwnedActor,createDesktop,processStartedAt};
