'use strict';
const {journal,hash,safeId}=require('../observability/journal.cjs');
const GATES=['health','effective_config','chat','full_context','concurrent_full_context','memory_peak','workload_quality','reproducibility'];
const median=a=>{const b=[...a].sort((x,y)=>x-y),n=b.length;return n%2?b[(n-1)/2]:(b[n/2-1]+b[n/2])/2;};
const number=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
const identityKeys=['modelFingerprint','engineFingerprint','hardwareFingerprint','workloadHash','baselineHash','candidateHash'];
const fingerprint=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const PHASES=['control-before','candidate','control-after'];
const MAX_BASELINE_DRIFT=.05;
function requiredGateSet(extra=[]) {
  if(!Array.isArray(extra)||extra.some(g=>typeof g!=='string'||!/^[a-z][a-z0-9_]{0,79}$/.test(g)))throw Error('Invalid required validation gates');
  return [...new Set([...GATES,...extra])];
}
class Suggestions {
  constructor({store,resources,getControl=()=>null}) {Object.assign(this,{store,resources,getControl});this.journal=journal(store.root);this.busy=false;}
  save(record) {
    const result=this.journal.batch(({append,db})=>{
      record.updated=new Date().toISOString();db.prepare('INSERT OR REPLACE INTO suggestions VALUES (?,?,?,?)').run(record.id,record.updated,record.state,JSON.stringify(record));append('optimization.suggestion.'+record.state,{id:record.id,code:record.code,evidenceIds:record.evidenceIds || [],patch:record.patch || null},{confidence:record.state==='validated'?'validated':record.state==='staged'?'validated':'inferred',context:record.identity || {}});return record;});
    if(!result)throw Error('Durable suggestion evidence is unavailable');return result;
  }
  assessment(evaluation,evidenceId) {
    const {inventory:i,constraints:c}=evaluation;if(!evidenceId)return;
    const guidance={recurrent_state_unknown:'Collect recurrent-state allocations at representative session counts.',peak_allocation_unknown:'Measure allocator, graph and workspace peaks during loading, prefill and concurrent generation.',memory_topology_unknown:'Establish physical memory topology and overlapping driver residency.',uma_residency_unknown:'Account unified-memory (APU) residency overlap: driver carve-out and shared pool bytes are not additive with RAM; measure anonymous and driver residency before GPU-offload advice.'};
    for(const code of new Set(c.unknowns.map(r=>r.code))) {
      const id=hash({kind:'measurement',fingerprint:i.fingerprint,code});
      if(this.get(id))continue;
      this.save({schema:'inferint.suggestion/1',id,state:'measurement-needed',code,evidenceIds:[evidenceId],patch:null,base:i.base,model:i.model.id,
        identity:{modelFingerprint:i.model.fingerprint,engineFingerprint:i.engine.fingerprint,hardwareFingerprint:i.hardwareFingerprint},
        summary:guidance[code] || 'Measure '+code.replaceAll('_',' ')+' before qualifying configuration improvements.'});
    }
    if(![i.model.fingerprint,i.engine.fingerprint,i.hardwareFingerprint].every(fingerprint))return;
    const reports=this.journal.db(db=>db.prepare("SELECT record FROM events WHERE kind='engine.allocation.reported' ORDER BY seq DESC LIMIT 200").all().map(r=>JSON.parse(r.record))) || [];
    const matching=reports.filter(r=>r.context.modelFingerprint===i.model.fingerprint&&r.context.engineFingerprint===i.engine.fingerprint&&r.context.hardwareFingerprint===i.hardwareFingerprint&&r.context.baselineHash===hash(c.current)&&['rs','recurrent','state','ssm'].includes(r.detail.category)&&r.detail.bytes>0&&Date.now()-Date.parse(r.at)<86400000);
    if(matching.length){const largest=matching.reduce((a,b)=>a.detail.bytes>=b.detail.bytes?a:b),id=hash({kind:'reported-recurrent',fingerprint:i.fingerprint,bytes:largest.detail.bytes});
      if(!this.get(id))this.save({schema:'inferint.suggestion/1',id,state:'inferred',code:'recurrent_allocation_reported',evidenceIds:[evidenceId,largest.id],patch:null,base:i.base,model:i.model.id,
        identity:{modelFingerprint:i.model.fingerprint,engineFingerprint:i.engine.fingerprint,hardwareFingerprint:i.hardwareFingerprint},observedBytes:largest.detail.bytes,
        summary:'Engine logs report '+(largest.detail.bytes/1024**2).toFixed(2)+' MiB of recurrent allocation for this configuration. Validate slot scaling and workload peaks before using it as a safety bound.'});
    }
  }
  get(id) {safeId(id);return this.journal.db(db=>{const row=db.prepare('SELECT record FROM suggestions WHERE id=?').get(id);if(!row)return null;const r=JSON.parse(row.record);return {...r,modelSignal:require('./model-review.cjs').signalFor(db,r)};});}
  list({limit=30}={}) {if(!Number.isInteger(limit)||limit<1||limit>100)throw Error('Invalid suggestion limit');const rows=this.journal.db(db=>db.prepare('SELECT record FROM suggestions ORDER BY updated DESC LIMIT ?').all(limit).map(row=>{const r=JSON.parse(row.record);return {...r,modelSignal:require('./model-review.cjs').signalFor(db,r)};})) || [];return rows.map(r=>({...r,needsReevaluation:r.state==='staged'&&(r.protocol==='inferint.optimization-proposal/3'?r.expires<Date.now():!this.getControl()?.plans?.has(r.previewToken)||Date.now()-Date.parse(r.stagedAt)>300000)}));}
  review(evidenceIds,{requiredGates=[]}={}) {
    let required=requiredGateSet(requiredGates);
    const evidence=this.journal.evidence(evidenceIds),samples=evidence.filter(e=>e.kind==='experiment.sample'),gates=evidence.filter(e=>e.kind==='experiment.gate');
    if(!samples.length)throw Error('No controlled experiment measurements');const first=samples[0],identity=first.context;
    if(!identityKeys.every(k=>fingerprint(identity[k]))||!first.detail.experimentId)throw Error('Incomplete experiment identity');
    if(evidence.some(e=>!identityKeys.every(k=>e.context[k]===identity[k])||e.detail.experimentId!==first.detail.experimentId))throw Error('Evidence belongs to different experiments or identities');
    const now=Date.now();if(evidence.some(e=>typeof e.at!=='string'||!Number.isFinite(Date.parse(e.at))||now-Date.parse(e.at)>7*86400000||Date.parse(e.at)>now+1000))throw Error('Experiment evidence expired or has an invalid timestamp');
    const patch=first.detail.patch;if(!patch||Object.keys(patch).length!==1||!Object.keys(patch).every(k=>Object.hasOwn(require('./constraints.cjs').DEPENDENCIES,k)))throw Error('Only one declared configuration lever may change');
    const groups=PHASES.map(phase=>samples.filter(e=>e.detail.phase===phase));
    const protocol2=samples.some(e=>e.detail.schema==='inferint.experiment-sample/2');
    if(protocol2){
      required=requiredGateSet([...required,...require('./workloads.cjs').EXTRA_GATES]);
      const calibrationId=first.detail.calibrationId;
      if(typeof calibrationId!=='string'||samples.some(e=>e.detail.schema!=='inferint.experiment-sample/2'||e.detail.calibrationId!==calibrationId||e.detail.contractHash!==identity.workloadHash||e.detail.configurationHash!==(e.detail.phase==='candidate'?identity.candidateHash:identity.baselineHash)||!number(e.detail.prefillTps)||!fingerprint(e.detail.tokenHash)||!fingerprint(e.detail.responseHash))||gates.some(e=>e.detail.calibrationId!==calibrationId))throw Error('Invalid calibrated experiment contract');
      if(groups.every(g=>g.length===6)&&groups[1].some((e,n)=>[0,2].some(i=>e.detail.responseHash!==groups[i][n].detail.responseHash||e.detail.tokenHash!==groups[i][n].detail.tokenHash)))throw Error('Experiment output or input agreement failed');
    }
    const valid=e=>PHASES.includes(e.detail.phase)&&e.detail.success===true&&e.detail.tokenCountSource==='server-usage'&&Number.isSafeInteger(e.detail.completionTokens)&&e.detail.completionTokens>1&&number(e.detail.decodeMs)&&number(e.detail.ttftMs)&&!e.detail.loopDetected&&e.detail.patch&&hash(e.detail.patch)===hash(patch)&&e.detail.base===first.detail.base&&e.detail.model===first.detail.model;
    let state='inconclusive',code='insufficient_controlled_samples',gain=null,baselineDrift=null;
    if(samples.some(e=>!valid(e)))code='failed_or_unreliable_sample';
    else if(groups.every(g=>g.length>=6)&&Math.max(...groups[0].map(e=>e.seq))<Math.min(...groups[1].map(e=>e.seq))&&Math.max(...groups[1].map(e=>e.seq))<Math.min(...groups[2].map(e=>e.seq))) {
      const rates=groups.map(g=>g.map(e=>(e.detail.completionTokens-1)/(e.detail.decodeMs/1000))),medians=rates.map(median);
      const noise=Math.max(.05,...[0,2].map(i=>median(rates[i].map(n=>Math.abs(n-medians[i])))/medians[i]*2));gain=Math.min(medians[1]/medians[0]-1,medians[1]/medians[2]-1);
      const ttft=groups.map(g=>median(g.map(e=>e.detail.ttftMs))),prefill=protocol2?groups.map(g=>median(g.map(e=>e.detail.prefillTps))):null,regressed=ttft[1]>Math.min(ttft[0],ttft[2])*1.03||prefill&&prefill[1]<Math.max(prefill[0],prefill[2])*.97;
      baselineDrift={decode:Math.max(medians[0],medians[2])/Math.min(medians[0],medians[2])-1,ttft:Math.max(ttft[0],ttft[2])/Math.min(ttft[0],ttft[2])-1};
      const gateSet=new Set(gates.filter(e=>e.detail.passed===true&&e.detail.configurationHash===identity.candidateHash).map(e=>e.detail.gate));
      if(Object.values(baselineDrift).some(d=>d>MAX_BASELINE_DRIFT+1e-12))code='baseline_drift';else if(gain<=noise)code='gain_within_noise';else if(regressed)code='important_metric_regression';else if(gates.some(e=>required.includes(e.detail.gate)&&e.detail.passed!==true))code='validation_gate_failed';else if(!required.every(g=>gateSet.has(g)))code='validation_gates_missing';else {state='validated';code='controlled_gain_and_gates_passed';}
    }
    return this.save({schema:'inferint.suggestion/1',id:hash({experimentId:first.detail.experimentId,identity}),state,code,identity,patch,evidenceIds,base:first.detail.base,model:first.detail.model,
      gain,baselineDrift,requiredGates:required,...(protocol2?{protocol:'inferint.experiment-sample/2',calibrationId:first.detail.calibrationId}:{}),summary:state==='validated'?'Controlled improvement passed its neighboring controls and required gates.':'More controlled evidence is required before staging.'});
  }
  stage(id,options={}) {this.staging ||= new Set();if(this.staging.has(id))return Promise.reject(Error('Suggestion is already staging'));this.staging.add(id);return this.stageCandidate(id,options).finally(()=>this.staging.delete(id));}
  async stageCandidate(id,{signal,assertCurrent}={}) {
    signal?.throwIfAborted();
    assertCurrent?.();
    const portfolio=this.get(id);if(portfolio?.protocol==='inferint.optimization-proposal/3'){if(!this.portfolioStage)throw Error('optimization_portfolio_staging_unavailable');return this.portfolioStage(id,{signal,assertCurrent});}
    const r=this.get(id);if(!r||!['validated','staged'].includes(r.state))throw Error('Only a validated data-backed suggestion can be staged');if(!this.journal.health().healthy)throw Error('Diagnostic evidence has a storage gap');
    if(this.checkModelSignal)await this.checkModelSignal(r,{signal,assertCurrent});
    // Re-derive qualification from immutable local measurements, never from a client supplied state label.
    const reviewed=this.review(r.evidenceIds);if(reviewed.state!=='validated'&&reviewed.state!=='staged')throw Error('Suggestion is no longer validated');
    const control=this.getControl(),binding=control?.binding?.(r.base,r.model);
    if(!binding||!(await control.sync(binding))?.online)throw Error('Refresh the approved engine observation before staging');
    signal?.throwIfAborted();
    const live=await this.resources.evaluate({base:r.base,model:r.model,patch:r.patch,manual:false,fresh:true});
    signal?.throwIfAborted();
    const i=live.inventory,c=live.constraints;
    if(c.feasibility!=='feasible'||!c.manageable)throw Error('Fresh resource feasibility and management authority are required');
    if(r.protocol==='inferint.experiment-sample/2'&&(!i.calibration||i.calibration.id!==r.calibrationId||i.calibration.expires<Date.now()))throw Error('Calibration expired or changed; remeasure');
    if(r.identity.modelFingerprint!==i.model.fingerprint||r.identity.engineFingerprint!==i.engine.fingerprint||r.identity.hardwareFingerprint!==i.hardwareFingerprint||r.identity.baselineHash!==hash(c.current)||r.identity.candidateHash!==hash(c.proposed))throw Error('Validated configuration or environment changed; remeasure');
    const verifyGates=preflight=>{try{if(!Array.isArray(preflight?.requiredGates))throw Error('Required validation gates are unavailable');const checked=this.review(r.evidenceIds,{requiredGates:[...requiredGateSet(c.requiredGates),...preflight.requiredGates]});if(checked.state!=='validated')throw Error('Applicable validation gates did not pass: '+checked.code);return checked.requiredGates;}catch(error){if(r.previewToken)control.plans?.delete(r.previewToken);throw error;}};
    let requiredGates=verifyGates(c);
    if(!this.journal.health().healthy)throw Error('Diagnostic evidence has a storage gap');
    const existing=r.previewToken&&control.plans?.get(r.previewToken);
    const verifyPreview=plan=>{if(!plan.resourcePreflight||plan.resourcePreflight.feasibility!=='feasible'||!fingerprint(c.environmentFingerprint)||plan.resourcePreflight.environmentFingerprint!==c.environmentFingerprint||hash(plan.resourcePreflight.current)!==r.identity.baselineHash||hash(plan.resourcePreflight.proposed)!==r.identity.candidateHash){control.plans?.delete(plan.token);throw Error('Engine configuration changed during staging; remeasure');}return verifyGates(plan.resourcePreflight);};
    assertCurrent?.();
    if(existing&&Date.now()-existing.created<300000){requiredGates=verifyPreview(existing);return this.save({...r,state:'staged',requiredGates});}
    const plan=await control.preview({base:r.base,model:r.model,patch:r.patch});
    if(signal?.aborted){control.plans?.delete(plan.token);signal.throwIfAborted();}
    try{assertCurrent?.();}catch(error){control.plans?.delete(plan.token);throw error;}
    try{if(this.checkModelSignal)await this.checkModelSignal(r,{signal,assertCurrent});}catch(error){control.plans?.delete(plan.token);throw error;}
    try{requiredGates=verifyPreview(plan);return this.save({...r,state:'staged',requiredGates,previewToken:plan.token,stagedAt:new Date().toISOString(),summary:'Validated improvement staged for review; running configuration has not changed.'});}
    catch(error){control.plans?.delete(plan.token);throw error;}
  }
  async refresh({stageValidated=true,signal,assertCurrent}={}) {
    if(this.busy)return;this.busy=true;
    try {
      signal?.throwIfAborted();
      const pending=this.journal.db(db=>{const old=db.prepare("SELECT record FROM cursors WHERE id='experiments'").get(),after=old?JSON.parse(old.record).seq:0;return db.prepare("SELECT seq,record FROM events WHERE kind='experiment.closed' AND seq>? ORDER BY seq LIMIT 10").all(after);}) || [];
      for(const e of pending) {signal?.throwIfAborted();assertCurrent?.();const closed=JSON.parse(e.record);try {const r=this.review(closed.detail.evidenceIds);if(stageValidated&&r.state==='validated')await this.stage(r.id,{signal,assertCurrent});} catch {signal?.throwIfAborted();assertCurrent?.();this.journal.append('optimization.review.deferred',{code:'evidence_or_preflight_incomplete'});}
        this.journal.batch(({db})=>db.prepare('INSERT OR REPLACE INTO cursors VALUES (?,?)').run('experiments',JSON.stringify({seq:e.seq})));}
      if(!stageValidated)return;
      signal?.throwIfAborted();const ready=this.journal.db(db=>db.prepare("SELECT record FROM suggestions WHERE state='validated' ORDER BY updated LIMIT 10").all().map(r=>JSON.parse(r.record))) || [];
      for(const r of ready.filter(r=>!r.retryAfter||Date.now()>=r.retryAfter)) {
        signal?.throwIfAborted();assertCurrent?.();try {await this.stage(r.id,{signal,assertCurrent});}catch {signal?.throwIfAborted();assertCurrent?.();const latest=this.get(r.id);if(this.journal.health().healthy&&latest?.state==='validated')this.save({...latest,retryAfter:Date.now()+30000,stageReason:'fresh_preflight_pending'});}
      }
    } finally {this.busy=false;}
  }
}
module.exports={Suggestions,GATES,median};
