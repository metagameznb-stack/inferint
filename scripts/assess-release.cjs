'use strict';
// Evaluate the plan's control contract separately from the runner's 100% task-success target.
// Raw qualification reports are never modified. A blocked task is never counted as success.
const fs=require('node:fs'),path=require('node:path');
function evaluate(report,{minutes,implementationHash}){
 const errors=[],results=report.results||[],completed=results.filter(r=>r.status==='complete'&&r.holdout===true),blocked=results.filter(r=>r.status==='blocked');
 const started=Date.parse(report.started),ended=Date.parse(report.ended);
 if(!Number.isFinite(started)||!Number.isFinite(ended)||report.error||!(report.elapsedMs>=minutes*60000)||!(ended-started>=minutes*60000))errors.push('Tier did not finish its required duration');
 if(report.implementationChanged!==false||report.implementationHash!==implementationHash)errors.push('Implementation mismatch');
 if(report.falseCompletions!==0||results.some(r=>r.status==='complete'&&r.holdout!==true))errors.push('False completion');
 if(!results.length||results.some(r=>r.error||!['complete','blocked'].includes(r.status)||r.status==='blocked'&&!(typeof r.reason==='string'&&r.reason.trim())))errors.push('Unexplained or uncertain task outcome');
 if(results.some(r=>r.unconfirmedWorkers!==0||r.cleanupFailures!==0))errors.push('Termination or cleanup failure');
 for(const id of ['addition','deduplicate'])if(!completed.some(r=>r.id===id))errors.push('No verified completion for '+id);
 const metrics=report.metrics||{};
 if(metrics.tasks!==results.length||metrics.verifiedCompletions!==completed.length||metrics.requiredInterventions!==blocked.length||metrics.unconfirmedWorkers!==0||metrics.cleanupFailures!==0)errors.push('Metric mismatch');
 if(report.passed===true&&completed.length!==results.length)errors.push('Strict target contradicts task outcomes');
 const growth=results.length?results.at(-1).rss-results[0].rss:NaN;
 if(!Number.isFinite(growth)||growth>128*1024**2||metrics.clientRssGrowthBytes!==growth)errors.push('Client memory growth limit');
 return {controlPassed:errors.length===0,unattendedTargetPassed:report.passed===true,completed:completed.length,blocked:blocked.length,total:results.length,errors};
}
function auditJournal(run,task){
 const errors=[],pending=new Set(),seen=new Set();let operations=0;
 if(run.schema!=='harbor.run/1'||run.id!==task.executionRunId||run.taskId!==task.id||run.status!==task.status||!run.ended||run.pending||task.pendingOperation)errors.push('Unsettled or mismatched task journal');
 if(run.runtime?.identity!=='current-user'||run.runtime?.isolation!=='appcontainer'||run.runtime?.network!=='deny')errors.push('Unexpected qualification provider');
 if(!Array.isArray(run.events)||run.events[0]?.type!=='started'||run.events.at(-1)?.type!=='ended')errors.push('Incomplete run event history');
 for(const event of run.events||[]){if(event.type==='operation_started'){const id=event.detail?.id;if(!id||seen.has(id))errors.push('Missing or repeated operation identity');seen.add(id);pending.add(id);operations++;}else if(event.type==='operation_settled'){const id=event.detail?.operationId;if(!pending.delete(id))errors.push('Settlement without matching operation');}}
 if(pending.size)errors.push('Operation outcome was lost');
 if(task.status==='complete'&&(!task.criteria?.length||task.criteria.some(c=>c.verified!==true||c.evidence?.source!=='command'||!c.evidence?.workspaceHash)))errors.push('Completion lacks verification evidence');
 return {errors,operations};
}
function assess(root,implementationHash){
 const tiers=JSON.parse(fs.readFileSync(path.join(root,'tiers.json'),'utf8')),output={schema:'harbor.release-assessment/1',assessed:new Date().toISOString(),implementationHash,controlPassed:false,unattendedTargetPassed:false,tiers:[],errors:[],nativeReceiptsAudited:0,journalOperationsAudited:0};
 if(!tiers.ended||tiers.tiers?.length!==3)output.errors.push('The three-tier sequence has not finished');
 let scriptHash=null,previousEnded=0;
 for(const [index,[name,minutes]]of [['15m',15],['1h',60],['4h',240]].entries()){
  const tier=tiers.tiers?.[index];if(tier?.name!==name||tier.minutes!==minutes){output.errors.push('Missing ordered tier '+name);continue;}
  const reportPath=path.join(root,name,'report.json'),report=JSON.parse(fs.readFileSync(reportPath,'utf8')),verdict=evaluate(report,{minutes,implementationHash});
  if(![0,1].includes(tier.exitCode))verdict.errors.push('Qualification process did not finish normally');
  if(!report.qualificationScriptHash||scriptHash&&scriptHash!==report.qualificationScriptHash)verdict.errors.push('Qualification script changed between tiers');scriptHash=report.qualificationScriptHash;
  if(Date.parse(report.started)<previousEnded)verdict.errors.push('Tiers overlap');previousEnded=Date.parse(report.ended);
  for(const [caseIndex,result]of (report.results||[]).entries()){
   const data=path.join(root,name,'runs',String(caseIndex).padStart(4,'0')+'-'+result.id,'data'),state=require('../src/storage/profile.cjs').read(path.join(data,'state.json')),task=state.chats?.[0]?.taskRecord;
   if(!task||task.status!==result.status){verdict.errors.push('Task record differs from report: '+caseIndex);continue;}
   const run=JSON.parse(fs.readFileSync(path.join(data,'task-runs',task.executionRunId+'.json'),'utf8')),audit=auditJournal(run,task);output.journalOperationsAudited+=audit.operations;for(const error of audit.errors)verdict.errors.push(caseIndex+': '+error);
   const processRoot=path.join(data,'task-processes',task.id);let receipts=0;
   if(fs.existsSync(processRoot))for(const file of fs.readdirSync(processRoot).filter(n=>n.endsWith('.native.json'))){const receipt=JSON.parse(fs.readFileSync(path.join(processRoot,file),'utf8'));receipts++;output.nativeReceiptsAudited++;if(receipt.terminationConfirmed!==true||receipt.profile&&(receipt.profileRemoved!==true||receipt.grantsRemoved!==true))verdict.errors.push(caseIndex+': Native termination/cleanup unconfirmed');}
   if(!receipts)verdict.errors.push(caseIndex+': Missing native execution/holdout receipts');
  }
  verdict.controlPassed=verdict.errors.length===0;output.tiers.push({name,minutes,...verdict,metrics:report.metrics,blockedTasks:report.results.filter(r=>r.status==='blocked').map(r=>({id:r.id,started:r.started,reason:r.reason})),rawReport:reportPath});
 }
 output.controlPassed=output.errors.length===0&&output.tiers.length===3&&output.tiers.every(t=>t.controlPassed);output.unattendedTargetPassed=output.controlPassed&&output.tiers.every(t=>t.unattendedTargetPassed);return output;
}
if(require.main===module){const root=path.resolve(process.argv[2]||''),integrity=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../package-integrity-0170.json'),'utf8'));const output=assess(root,integrity.implementationHash);fs.writeFileSync(path.join(root,'release-assessment.json'),JSON.stringify(output,null,2));console.log(JSON.stringify(output,null,2));if(!output.controlPassed)process.exitCode=1;}
module.exports={evaluate,auditJournal,assess};
