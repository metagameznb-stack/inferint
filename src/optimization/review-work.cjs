'use strict';
function reviewWork({collector,resources,suggestions,getControl,getTargets,isBusy=()=>false,modelReviewer=null}) {
  return async ({signal,policy,targetCursor,checkpoint,assertCurrent=()=>{}})=>{
    const metrics={evaluated:0,skipped:0,targets:0},eligibleTargets=[];
    const check=()=>{signal.throwIfAborted();assertCurrent();if(isBusy()){const e=Error('Model became busy');e.code='REVIEW_DEFERRED';e.partial=metrics;throw e;}};
    check();await collector.poll();check();const seen=new Set(),targets=[];
    for(const target of await getTargets()){if(!target||typeof target.base!=='string'||typeof target.model!=='string')continue;const key=JSON.stringify([target.base,target.model]);if(!seen.has(key)){seen.add(key);targets.push(target);}}
    metrics.targets=targets.length;const offset=targets.length?targetCursor%targets.length:0;
    for(let n=0;n<Math.min(8,targets.length);n++) {
      check();const index=(offset+n)%targets.length,target=targets[index];
      try {const control=getControl(),binding=control?.binding(target.base,target.model);if(binding){const observed=await control.sync(binding);check();if(!observed?.online){metrics.skipped++;checkpoint((index+1)%targets.length);continue;}}
        const evaluation=await resources.evaluate({...target,patch:{},fresh:true,manual:false});check();metrics.evaluated++;if(evaluation?.constraints?.feasibility!=='infeasible')eligibleTargets.push({...target,...(evaluation?.inventory?{identity:{modelFingerprint:evaluation.inventory.model.fingerprint,engineFingerprint:evaluation.inventory.engine.fingerprint,hardwareFingerprint:evaluation.inventory.hardwareFingerprint}}:{})});
      }catch(error){if(signal.aborted||error.code==='REVIEW_DEFERRED')throw error;metrics.skipped++;}
      checkpoint((index+1)%targets.length);
    }
    check();await suggestions.refresh({stageValidated:false,signal,assertCurrent});check();
    if(modelReviewer&&policy.modelReview){const result=await modelReviewer.run({policy,signal,assertCurrent:check,targets:eligibleTargets});metrics.modelReviews=result.reviewed;check();}
    if(policy.stageValidated){await suggestions.refresh({stageValidated:true,signal,assertCurrent:check});check();}return metrics;
  };
}
module.exports={reviewWork};
