'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {atomic}=require('../core.cjs'),{journal,hash}=require('../observability/journal.cjs');
const {Benchmark}=require('./benchmark.cjs'),{Watchdog}=require('./watchdog.cjs'),{workload,candidates,EXTRA_GATES}=require('./workloads.cjs'),{compare}=require('./experiment-policy.cjs'),{eligible}=require('./calibration.cjs');
const TERMINAL=new Set(['completed','cancelled','failed','recovery-required','applied','rolled-back']);
const clone=v=>JSON.parse(JSON.stringify(v)),errorCode=e=>/^optimization_[a-z_]+$/.test(e?.message||'')?e.message:'optimization_operation_failed';
const rate=s=>(s.completionTokens-1)/(s.decodeMs/1000),mean=values=>{const s=[...values].sort((a,b)=>a-b);return s.length%2?s[(s.length-1)/2]:(s[s.length/2-1]+s[s.length/2])/2;};
function comparison(groups){const mapped=groups.map(g=>g.map(s=>({...s,valid:s.success,decodeTps:rate(s)}))),result=compare(...mapped);if(result.status==='candidate'&&groups[1].some((s,n)=>s.responseHash!==groups[0][n].responseHash||s.tokenHash!==groups[0][n].tokenHash||s.responseHash!==groups[2][n].responseHash||s.tokenHash!==groups[2][n].tokenHash))return {...result,status:'rejected',reason:'output_or_input_disagreement'};return result;}
class Experiments{
 constructor({store,resources,calibration,suggestions,actor,isBusy=()=>false,onUpdate=()=>{},now=Date.now,budgetMs=900000,benchmarkFactory=o=>new Benchmark(o),portfolioBenchmarkFactory=null,watchdogFactory=o=>new Watchdog(o)}){
  Object.assign(this,{store,resources,calibration,suggestions,actor,isBusy,onUpdate,now,budgetMs,benchmarkFactory,portfolioBenchmarkFactory,watchdogFactory});this.journal=journal(store.root);this.root=path.join(store.root,'optimization-runs');fs.mkdirSync(this.root,{recursive:true});this.owner=crypto.randomUUID();this.previews=new Map();this.active=null;this.pending=null;this.actor.assertClaim=()=>this.assertClaim();this.reconcile();
 }
 target(p){if(!p||typeof p.base!=='string'||typeof p.model!=='string'||!p.model||p.model.length>300)throw Error('optimization_invalid_target');const u=new URL(p.base);if(!['http:','https:'].includes(u.protocol)||!['127.0.0.1','localhost','[::1]'].includes(u.hostname)||u.pathname!=='/'||u.search||u.hash||u.username||u.password)throw Error('optimization_local_target_required');return {base:p.base.replace(/\/$/,''),model:p.model};}
 file(id){if(!/^[a-f0-9-]{36}$/.test(id))throw Error('optimization_invalid_run');return path.join(this.root,id+'.json');}
 read(id){return JSON.parse(fs.readFileSync(this.file(id),'utf8'));}
 claim(){return this.journal.db(db=>{const row=db.prepare('SELECT record FROM cursors WHERE id=?').get('optimization-experiment-claim');return row?JSON.parse(row.record):null;});}
 assertClaim(){const c=this.claim();if(!c||c.owner!==this.owner||c.token!==this.active?.token||c.leaseUntil<this.now())throw Error('optimization_claim_lost');if(!this.journal.health().healthy)throw Error('optimization_storage_gap');}
 save(run){run.updated=this.now();atomic(this.file(run.id),run);this.journal.append('optimization.experiment.phase',{runId:run.id,phase:run.phase,code:run.code,completedSamples:run.completedSamples||0},{source:'optimization-coordinator'});this.onUpdate();}
 observe(run,sample){run.resourceSummary||={samples:0,minAvailableBytes:{},maxGpuTemperatureC:null};const summary=run.resourceSummary;summary.samples++;for(const p of sample.pools){summary.minAvailableBytes[p.id]=Math.min(summary.minAvailableBytes[p.id]??Infinity,p.availableBytes);if(Number.isFinite(p.temperatureC))summary.maxGpuTemperatureC=Math.max(summary.maxGpuTemperatureC??0,p.temperatureC);}this.journal.append('optimization.resource.observed',{runId:run.id,observedAtMs:sample.at,pools:sample.pools.map(({id,kind,totalBytes,availableBytes,temperatureC})=>({id,kind,totalBytes,availableBytes,temperatureC}))},{source:'optimization-watchdog'});}
 phase(run,phase){run.phase=phase;run.updated=this.now();this.save(run);}
 reconcile(){const c=this.claim();let live=false;try{if(c?.leaseUntil>=this.now()){process.kill(c.pid,0);live=true;}}catch{}for(const name of fs.readdirSync(this.root).filter(n=>/^[a-f0-9-]{36}\.json$/.test(n))){const r=JSON.parse(fs.readFileSync(path.join(this.root,name),'utf8'));if(live&&c?.id===r.id)continue;if(TERMINAL.has(r.phase)&&c?.id!==r.id)continue;r.phase='recovery-required';r.code='optimization_interrupted_no_automatic_resume';this.actor.interrupted?.(r);this.save(r);}}
 public(run){if(!run)return null;const {id,base,model,mode,phase,code,started,updated,completedSamples,results,suggestionId,stagingError,calibrationId,applyAvailable,applyVerification,resourceSummary}=run;return {id,base,model,mode,phase,code,started,updated,completedSamples,program:run.program?{kind:run.program.kind,categories:run.program.categories,minimumContext:run.program.minimumContext,representativeTokens:run.program.representativeTokens,demand:run.program.demand,blocked:run.program.blocked}:undefined,results:results?.map(r=>({patch:r.patch,category:r.category,accuracy:r.accuracy,state:r.state,comparison:r.comparison,code:r.code})),suggestionId,stagingError,calibrationId,applyVerification,resourceSummary,applyAvailable:!!applyAvailable};}
 status(p){const t=this.target(p),reports=fs.readdirSync(this.root).filter(n=>/^[a-f0-9-]{36}\.json$/.test(n)).map(n=>JSON.parse(fs.readFileSync(path.join(this.root,n),'utf8'))).filter(r=>r.base===t.base&&r.model===t.model).sort((a,b)=>b.started-a.started);return {schema:'inferint.optimization-status/1',draftMethods:this.actor.plan?(require('./portfolio-policy.cjs').CAPS[this.actor.store?.state.connections?.find(c=>c.base===t.base)?.kind]?.speculation||[]).filter(m=>m.startsWith('draft-')):[],active:this.active?{id:this.active.id,base:this.active.base,model:this.active.model}:null,report:this.public(reports[0]),healthy:this.journal.health().healthy};}
 async preview(p){if(this.actor.plan)return require('./portfolio.cjs').preview.call(this,p);const t=this.target(p);if(this.active||this.isBusy())throw Error('optimization_requires_idle_model');const c=await this.actor.resolve(t,{fresh:true});eligible(c.snapshot,c.recipe);const contract=workload(p.mode||'chat',c.context),patches=candidates(c.snapshot.current);if(!patches.length)throw Error('optimization_no_bounded_candidates');const current=this.resources.evaluateSnapshot(c.snapshot,{},{});if(current.violations.length)throw Error('optimization_current_resource_constraints');const token=crypto.randomUUID(),review={token,...t,mode:contract.workload,created:this.now(),identity:c.identity,profileId:c.profile.id,candidates:patches,workload:contract,baseline:clone(c)};delete review.baseline.key;this.previews.set(token,review);if(this.previews.size>16)this.previews.delete(this.previews.keys().next().value);return {token,...t,mode:review.mode,contextTokens:c.context,concurrency:1,candidates:patches,budgetMs:this.budgetMs,calibrationRequired:!c.snapshot.calibration,scope:'Windows/NVIDIA llama.cpp b11960, dense Qwen3.5, text-only assistance; CPU-thread decreases only',notice:'Temporarily restarts this owned server, checkpoints conversations, checks memory and restores the exact starting profile. Cancelling waits for restoration. No settings are applied permanently by this test.'};}
 async start(p){const preview=this.previews.get(p?.token);if(!preview||this.now()-preview.created>300000)throw Error('optimization_preview_expired');if(this.active||this.isBusy())throw Error('optimization_requires_idle_model');const current=await this.actor.resolve(preview,{fresh:true});if(current.identity!==preview.identity)throw Error('optimization_target_changed');const token=crypto.randomUUID(),id=crypto.randomUUID();let conflict=false;
  const claimed=this.journal.batch(({db})=>{const old=db.prepare('SELECT record FROM cursors WHERE id=?').get('optimization-experiment-claim');if(old){conflict=true;return false;}db.prepare('INSERT OR REPLACE INTO cursors VALUES (?,?)').run('optimization-experiment-claim',JSON.stringify({id,token,owner:this.owner,pid:process.pid,leaseUntil:this.now()+30000}));return true;});if(conflict)throw Error('optimization_claim_requires_recovery');if(!claimed)throw Error('optimization_storage_gap');
  this.previews.delete(p.token);const run={schema:'inferint.optimization-run/1',id,token,...this.target(preview),mode:preview.mode,phase:'queued',started:this.now(),updated:this.now(),baseline:preview.baseline,program:preview.program||null,workload:preview.workload,candidates:preview.candidates,results:[],completedSamples:0};this.active={id,token,base:run.base,model:run.model,profileId:preview.profileId};this.controller=new AbortController();this.save(run);
  this.pending=this.run(run).finally(()=>{this.active=null;this.controller=null;this.pending=null;this.onUpdate();});this.pending.catch(()=>{});return {accepted:true,id};
 }
 renew(){const ok=this.journal.batch(({db})=>{const row=db.prepare('SELECT record FROM cursors WHERE id=?').get('optimization-experiment-claim'),c=row&&JSON.parse(row.record);if(!c||c.owner!==this.owner||c.token!==this.active?.token)return false;c.leaseUntil=this.now()+30000;db.prepare('INSERT OR REPLACE INTO cursors VALUES (?,?)').run('optimization-experiment-claim',JSON.stringify(c));return true;});if(!ok)throw Error('optimization_claim_lost');}
 releaseClaim(){this.journal.batch(({db})=>{const row=db.prepare('SELECT record FROM cursors WHERE id=?').get('optimization-experiment-claim'),c=row&&JSON.parse(row.record);if(c?.owner===this.owner&&c.token===this.active?.token)db.prepare('DELETE FROM cursors WHERE id=?').run('optimization-experiment-claim');});}
 cancel(id){if(this.active?.id!==id)throw Error('optimization_run_not_active');this.controller.abort(Error('optimization_cancelled'));return {accepted:true};}
 assertAction(name){if(this.active&&(!name.endsWith('-status')&&!name.startsWith('diagnostics-')&&!['optimization-cancel','bootstrap'].includes(name)))throw Error('Wait for optimization to restore the server, or cancel the experiment first.');}
 async run(run){
  if(run.program)return require('./portfolio.cjs').execute.call(this,run);
  const controller=this.controller,signal=AbortSignal.any([controller.signal,AbortSignal.timeout(this.budgetMs)]);let release,watch,heartbeat,restored=true;
  const check=()=>{signal.throwIfAborted();this.assertClaim();watch?.assert();if(this.isBusy())throw Error('optimization_foreground_activity');};
  const resolve=async s=>{check();const c=await this.actor.resolve(run,{fresh:false});check();if(c.snapshot.fingerprint!==run.baseline.snapshot.fingerprint)throw Error('optimization_environment_changed');return c;};
  const worker=this.benchmarkFactory({resolve,check,onSample:()=>{run.completedSamples++;this.save(run);}});
  const restore=async()=>{this.assertClaim();await this.actor.restore(run);restored=true;const c=await this.actor.resolve(run,{fresh:true,restoring:true});if(c.identity!==run.baseline.identity)throw Error('optimization_baseline_restore_mismatch');};
  try{
   release=await this.actor.reserve(run);heartbeat=setInterval(()=>{try{this.renew();}catch(e){controller.abort(e);}},5000);heartbeat.unref?.();
   watch=this.watchdogFactory({sample:()=>this.resources.platform.sample(),settings:this.store.state.resourcePolicy||{},onTrip:e=>controller.abort(e),onSample:s=>this.observe(run,s)});await watch.start();
   this.phase(run,'calibrating');restored=false;await this.actor.profile(run,{logging:true,signal});const profiled=await resolve(signal);
   await worker.phase(run.workload,run.id+'-calibration',signal);await worker.capacity(run.workload,signal);check();
   const reports=await this.actor.allocations(profiled);this.calibration.record({snapshot:profiled.snapshot,recipe:profiled.recipe,reports,observations:watch.observations,coverage:{loading:true,halfContext:true,fullContext:true,decode:true,contextTokens:run.workload.contextTokens,concurrency:1}});
   await restore();check();const calibrated=await this.actor.resolve(run,{fresh:true});if(!calibrated.snapshot.calibration||this.resources.evaluateSnapshot(calibrated.snapshot,{},{}).feasibility!=='feasible')throw Error('optimization_calibration_bound_incomplete_or_insufficient');run.calibrationId=calibrated.snapshot.calibration.id;
   await worker.quality(run.workload,signal);
   for(let index=0;index<run.candidates.length;index++){
    const patch=run.candidates[index],result={patch,state:'testing'};run.results.push(result);let accepted=null;
    for(let repeat=0;repeat<2;repeat++){
     const groups=[];for(const phase of ['control-before','candidate','control-after']){
      this.phase(run,phase);check();if(phase==='candidate'){restored=false;await this.actor.apply(run,patch);}else if(!restored)await restore();
      const c=await resolve(signal),assessment=this.resources.evaluateSnapshot(c.snapshot,{},{});if(assessment.feasibility!=='feasible'||!c.snapshot.calibration)throw Error('optimization_candidate_resource_bound_missing');
      groups.push(await worker.phase(run.workload,run.id+'-trial-'+index,signal));check();
      if(phase==='candidate'){await worker.quality(run.workload,signal);await worker.capacity(run.workload,signal);}
     }
     result.comparison=comparison(groups);if(result.comparison.status!=='candidate'){result.state='inconclusive';break;}accepted=groups;
    }
    if(result.state==='testing'&&accepted){result.state='measured';result.groups=accepted;}
    this.save(run);
   }
   this.phase(run,'restoring');if(!restored)await restore();watch.assert();
   if(workload(run.mode,run.workload.contextTokens).hash!==run.workload.hash)throw Error('optimization_workload_changed');
   const best=run.results.filter(r=>r.state==='measured').sort((a,b)=>b.comparison.gain-a.comparison.gain)[0];
   if(best){const c=await this.actor.resolve(run,{fresh:true}),proposed={...c.snapshot.current,...best.patch},identity={modelFingerprint:c.snapshot.model.fingerprint,engineFingerprint:c.snapshot.engine.fingerprint,hardwareFingerprint:c.snapshot.hardwareFingerprint,workloadHash:run.workload.hash,baselineHash:hash(c.snapshot.current),candidateHash:hash(proposed)},experimentId=run.id+':winner',evidence=[];
    for(const [i,phase]of ['control-before','candidate','control-after'].entries())for(const sample of best.groups[i]){const e=this.journal.append('experiment.sample',{...sample,schema:'inferint.experiment-sample/2',experimentId,phase,patch:best.patch,base:run.base,model:run.model,configurationHash:i===1?identity.candidateHash:identity.baselineHash,calibrationId:run.calibrationId,contractHash:run.workload.hash},{context:identity,source:'optimization-benchmark-worker'});if(!e)throw Error('optimization_storage_gap');evidence.push(e.id);}
    for(const gate of [...require('./suggestions.cjs').GATES,...EXTRA_GATES]){const e=this.journal.append('experiment.gate',{experimentId,gate,passed:true,configurationHash:identity.candidateHash,scope:'text-assistance-single-user-c1',calibrationId:run.calibrationId},{context:identity,source:'optimization-gate-worker'});if(!e)throw Error('optimization_storage_gap');evidence.push(e.id);}
    const reviewed=this.suggestions.review(evidence);run.suggestionId=reviewed.id;run.winner=best.patch;
    // Staging's existing corroboration may use the restored model; release the timing reservation first.
    await watch.stop();watch=null;release();release=null;this.phase(run,'staging');
    try{await this.suggestions.stage(reviewed.id,{signal,assertCurrent:()=>this.assertClaim()});run.applyAvailable=true;}catch(e){run.stagingError=errorCode(e);}
   }
   this.phase(run,'completed');
  }catch(error){run.code=signal.aborted?(controller.signal.aborted?errorCode(controller.signal.reason):'optimization_time_budget_exceeded'):errorCode(error);run.phase=controller.signal.aborted?'cancelled':'failed';}
  finally{
   await watch?.stop().catch(()=>{});
   if(!restored){try{this.phase(run,'restoring');await restore();run.phase=controller.signal.aborted?'cancelled':'failed';}catch(e){run.phase='recovery-required';run.code='optimization_restoration_failed';await this.actor.disable?.(run);}}
   clearInterval(heartbeat);release?.();this.save(run);if(run.phase!=='recovery-required')this.releaseClaim();
  }
 }
 async apply(id){
  if(this.read(id).program)return require('./portfolio.cjs').apply.call(this,id);
  if(this.active||this.isBusy())throw Error('optimization_requires_idle_model');const run=this.read(id);
  if(run.phase!=='completed'||!run.applyAvailable||!run.suggestionId||!run.winner)throw Error('optimization_no_staged_improvement');
  const c=await this.actor.resolve(run,{fresh:true});if(c.identity!==run.baseline.identity||c.snapshot.calibration?.id!==run.calibrationId)throw Error('optimization_target_or_calibration_changed');if(workload(run.mode,c.context).hash!==run.workload.hash)throw Error('optimization_workload_changed');
  await this.suggestions.stage(run.suggestionId); // Re-derive immutable evidence and fresh staging preflight.
  const token=crypto.randomUUID(),ok=this.journal.batch(({db})=>{if(db.prepare('SELECT record FROM cursors WHERE id=?').get('optimization-experiment-claim'))return false;db.prepare('INSERT INTO cursors VALUES (?,?)').run('optimization-experiment-claim',JSON.stringify({id,token,owner:this.owner,pid:process.pid,leaseUntil:this.now()+30000}));return true;});
  if(!ok)throw Error('optimization_claim_requires_recovery');
  run.token=token;run.applyAvailable=false;this.active={id,token,base:run.base,model:run.model};this.controller=new AbortController();this.phase(run,'apply-queued');
  this.pending=this.applyRun(run).finally(()=>{this.active=null;this.controller=null;this.pending=null;this.onUpdate();});this.pending.catch(()=>{});return {accepted:true,id};
 }
 async applyRun(run){
  const controller=this.controller,signal=AbortSignal.any([controller.signal,AbortSignal.timeout(this.budgetMs)]);let release,watch,heartbeat,touched=false,committed=false;
  const check=()=>{signal.throwIfAborted();this.assertClaim();watch?.assert();if(this.isBusy())throw Error('optimization_foreground_activity');};
  try{
   release=await this.actor.reserve(run);heartbeat=setInterval(()=>{try{this.renew();}catch(e){controller.abort(e);}},5000);heartbeat.unref?.();
   watch=this.watchdogFactory({sample:()=>this.resources.platform.sample(),settings:this.store.state.resourcePolicy||{},onTrip:e=>controller.abort(e),onSample:s=>this.observe(run,s)});await watch.start();check();
   this.phase(run,'applying');touched=true;await this.actor.apply(run,run.winner);check();
   const resolve=async()=>{check();const c=await this.actor.resolve(run,{fresh:false});if(c.snapshot.fingerprint!==run.baseline.snapshot.fingerprint||c.snapshot.calibration?.id!==run.calibrationId||hash(c.snapshot.current)!==hash({...run.baseline.snapshot.current,...run.winner})||this.resources.evaluateSnapshot(c.snapshot,{},{}).feasibility!=='feasible')throw Error('optimization_apply_verification_failed');return c;};
   this.phase(run,'verifying');const worker=this.benchmarkFactory({resolve,check,onSample:()=>{run.completedSamples++;this.save(run);}}),best=run.results.find(r=>hash(r.patch)===hash(run.winner));
   const index=run.candidates.findIndex(p=>hash(p)===hash(run.winner)),samples=await worker.phase(run.workload,run.id+'-trial-'+index,signal);
   await worker.quality(run.workload,signal);await worker.capacity(run.workload,signal);check();
   const result=comparison([best.groups[0],samples,best.groups[2]]);
   if(result.status!=='candidate'||mean(samples.map(rate))<mean(best.groups[1].map(rate))*.97||mean(samples.map(s=>s.ttftMs))>mean(best.groups[1].map(s=>s.ttftMs))*1.03)throw Error('optimization_apply_gain_not_reproduced');
   const c=await resolve();this.assertClaim();await this.actor.verified(run,c);committed=true;run.applyVerification=result;run.phase='applied';
   const suggestion=this.suggestions.get(run.suggestionId);if(suggestion?.previewToken)this.suggestions.getControl?.()?.plans?.delete(suggestion.previewToken);
  }catch(e){run.code=errorCode(signal.aborted?signal.reason:e);run.phase='failed';}
  finally{
   await watch?.stop().catch(()=>{});
   if(touched&&!committed){try{this.assertClaim();this.phase(run,'restoring');await this.actor.restore(run);const c=await this.actor.resolve(run,{fresh:true,restoring:true});if(c.identity!==run.baseline.identity)throw Error('optimization_baseline_restore_mismatch');run.phase='rolled-back';}catch{run.phase='recovery-required';run.code='optimization_restoration_failed';await this.actor.disable?.(run);}}
   clearInterval(heartbeat);release?.();this.save(run);if(run.phase!=='recovery-required')this.releaseClaim();
  }
 }
 async acknowledge(id){if(this.active)throw Error('optimization_requires_idle_model');const r=this.read(id);if(r.phase!=='recovery-required')throw Error('optimization_no_recovery_pending');await this.actor.acknowledge(r);r.phase='failed';r.code='optimization_manual_recovery_required';this.save(r);this.journal.batch(({db})=>{const c=this.claim();if(c?.id===id)db.prepare('DELETE FROM cursors WHERE id=?').run('optimization-experiment-claim');});return this.public(r);}
 async close(){this.controller?.abort(Error('optimization_cancelled'));await this.pending;}
}
module.exports={Experiments,comparison};
