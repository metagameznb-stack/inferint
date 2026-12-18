'use strict';
const {observation}=require('../execution/evidence.cjs');
const core=require('../core.cjs');
const crypto=require('node:crypto');
const clone=x=>JSON.parse(JSON.stringify(x));
const text=(x,name,max=4000)=>{if(typeof x!=='string'||!x.trim()||x.length>max)throw Error('Invalid '+name);return x.trim();};
const list=(x,name)=>{if(!Array.isArray(x)||!x.length||x.length>50)throw Error('Provide 1-50 '+name);return x.map(v=>text(v,name));};
function canonical(value){if(Array.isArray(value))return value.map(canonical);if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));return value;}
const hash=value=>crypto.createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const DEFAULTS={maxRounds:120,maxActions:300,maxRecoveries:3,repeatLimit:3,noProgressLimit:8};

function validateTask(t){
 if(!t||t.schema!=='harbor.task/1'||!['planned','active','recovering','needs_review','blocked','interrupted','complete'].includes(t.status))throw Error('Unsupported or invalid task record');
 require('./diagnostic-recovery.cjs').validateDiagnosticState(t.diagnosticRecovery);
 text(t.objective,'task objective');list(t.criteria?.map(c=>c.label),'task criteria');list(t.plan?.map(s=>s.label),'task plan');
 if(!Array.isArray(t.constraints)||t.constraints.length>50)throw Error('Invalid task constraints');for(const c of t.constraints)text(c,'task constraint');
 for(const key of Object.keys(DEFAULTS))if(!Number.isSafeInteger(t.limits?.[key])||t.limits[key]<1||t.limits[key]>10000)throw Error('Invalid task policy');
 for(const key of ['rounds','actions','recoveries'])if(!Number.isSafeInteger(t.usage?.[key])||t.usage[key]<0)throw Error('Invalid task usage');
 for(const [key,max]of [['seen',512],['trail',24],['evidence',200]])if(!Array.isArray(t.progress?.[key])||t.progress[key].length>max)throw Error('Invalid task progress');
 for(const key of ['generation','noProgress','repeat','failureRepeat'])if(!Number.isSafeInteger(t.progress[key])||t.progress[key]<0)throw Error('Invalid task progress counter');
 if(!Array.isArray(t.events)||t.events.length>200)throw Error('Invalid task event history');
 for(const c of t.criteria)if(typeof c.id!=='string'||typeof c.verified!=='boolean'||(c.verified&&typeof c.evidence?.note!=='string'))throw Error('Invalid acceptance evidence');
 if(t.pending&&(!['read','write','poll','control'].includes(t.pending.effect)||typeof t.pending.callId!=='string'||typeof t.pending.name!=='string'||!/^[a-f0-9]{64}$/.test(t.pending.action)))throw Error('Invalid pending operation');
 return t;
}

function suspendRestoredTask(chat){
 const t=chat.taskRecord;if(!t)return;
 validateTask(t);
 if(t.executionRunId){t.restoredExecutionReference=t.executionRunId;delete t.executionRunId;}
 delete t.diagnosticRecovery;delete t.repositoryPending;
 t.status='interrupted';t.reason='Task restored as a checkpoint. Review scope, external state and any pending tool outcome before continuing.';
 for(const criterion of t.criteria){criterion.verified=false;criterion.evidence=null;}
}

class TaskService {
 constructor({store,busy=()=>false,onUpdate=()=>{},now=()=>new Date().toISOString(),externalOwner=()=>false}){
  Object.assign(this,{store,busy,onUpdate,now});
  for(const chat of store.state.chats)if(!externalOwner(chat.id)&&chat.taskRecord?.schema==='harbor.task/1'&&['active','recovering'].includes(chat.taskRecord.status))this.change(chat.id,t=>{
   t.status='interrupted';t.reason=t.pending?'A tool was in flight at shutdown. Its outcome must be reconciled before continuing.':'Execution was interrupted; review the task before resuming.';this.event(t,'interrupted',t.reason);
  });
 }
 chat(id){const chat=this.store.state.chats.find(c=>c.id===id);if(!chat)throw Error('Conversation not found');return chat;}
 record(id){return validateTask(this.chat(id).taskRecord);}
 event(t,type,detail){t.updated=this.now();t.events.push({id:crypto.randomUUID(),at:t.updated,type,detail});t.events=t.events.slice(-200);}
 change(id,fn){const chat=this.chat(id),before=chat.taskRecord,next=clone(this.record(id));const result=fn(next);chat.taskRecord=next;try{this.store.save();}catch(e){chat.taskRecord=before;throw e;}this.onUpdate();return result??clone(next);}
 idle(id){if(this.busy(id))throw Error('Wait for the active response before changing task controls');}
 create({chatId,objective,constraints=[],criteria,plan,limits={}}){
  this.idle(chatId);const chat=this.chat(chatId);if(chat.taskRecord)throw Error('This conversation already has a task record; create a new conversation for another objective');
  if(!Array.isArray(constraints)||constraints.length>50)throw Error('Invalid constraints');
  if(!limits||typeof limits!=='object'||Array.isArray(limits)||Object.keys(limits).some(k=>!Object.hasOwn(DEFAULTS,k)))throw Error('Invalid task limits');
  const policy={...DEFAULTS,...limits};for(const [key,value]of Object.entries(policy))if(!Number.isSafeInteger(value)||value<1||value>10000)throw Error('Invalid '+key);
  // Safe handoff: user-typed task fields are vaulted at ingest; the record keeps
  // non-secret [[vault:...]] references that resolve only in the model request.
  const at=this.now(),task={schema:'harbor.task/1',id:crypto.randomUUID(),objective:core.sanitizeInput(text(objective,'objective')),constraints:constraints.map(v=>core.sanitizeInput(text(v,'constraint'))),criteria:list(criteria,'acceptance criteria').map(label=>({id:crypto.randomUUID(),label:core.sanitizeInput(label),verified:false,evidence:null})),plan:list(plan,'plan steps').map(label=>({id:crypto.randomUUID(),label:core.sanitizeInput(label)})),status:'planned',reason:'Task recorded. Send a message to begin tracked work.',created:at,updated:at,limits:policy,usage:{rounds:0,actions:0,recoveries:0},progress:{generation:0,noProgress:0,repeat:0,failureRepeat:0,lastFailure:null,seen:[],trail:[],evidence:[]},pending:null,events:[]};
  this.event(task,'created','Objective, constraints, acceptance criteria and plan recorded');chat.taskRecord=task;try{this.store.save();}catch(e){delete chat.taskRecord;throw e;}this.onUpdate();return clone(task);
 }
 createNext(options){
  this.idle(options.chatId);const chat=this.chat(options.chatId);if(chat.taskRecord?.status!=='complete'&&!chat.taskRecord?.cancelled)throw Error('Finish or review the current task before replacing it');
  const before=chat.taskRecord,history=chat.taskHistory;chat.taskHistory=[...(history||[]),JSON.parse(JSON.stringify(before))].slice(-20);delete chat.taskRecord;
  try{return this.create(options);}catch(e){chat.taskRecord=before;if(history)chat.taskHistory=history;else delete chat.taskHistory;throw e;}
 }
 begin(id){if(!this.chat(id).taskRecord)return;return this.change(id,t=>{
  if(!['planned','needs_review','active'].includes(t.status))throw Error('Review task status before continuing: '+t.status);
  if(t.pending)throw Error('An unresolved tool operation must be reconciled first');
  delete t.resumeStartError;t.status='active';t.reason='Working toward the recorded objective';this.event(t,'started',t.reason);
 });}
 round(id){if(!this.chat(id).taskRecord)return;return this.change(id,t=>{
  if(!['active','recovering'].includes(t.status))throw Error(t.reason);
  if(t.usage.rounds>=t.limits.maxRounds){this.block(t,'The model-round budget is exhausted. Review the task and remaining scope.');return false;}
  t.usage.rounds++;return true;
 });}
 block(t,reason){delete t.blocker;t.status='blocked';t.reason=reason;this.event(t,'needs_user',reason);}
 recover(t,reason){
  if(t.usage.recoveries>=t.limits.maxRecoveries){this.block(t,'Recovery budget exhausted. '+reason+' Provide missing information or a different approach.');return;}
  t.status='recovering';t.reason=reason;t.usage.recoveries++;this.event(t,'recovery',reason);
 }
 beforeTool(id,{callId,name,args,effect='read'}){
  if(!this.chat(id).taskRecord)return true;
  return this.change(id,t=>{
   if(!['active','recovering'].includes(t.status))throw Error(t.reason);
   if(t.pending)throw Error('A previous tool outcome is unresolved');
   if(!['read','write','poll','control'].includes(effect))throw Error('Invalid tool effect');
   const action=hash({name,args});
   if(t.usage.actions>=t.limits.maxActions){this.block(t,'Tool-action budget exhausted; review the task and remaining scope.');return false;}
   if(t.status==='recovering'&&t.progress.trail.at(-1)?.action===action){this.block(t,'Recovery repeated the same tool and arguments without new evidence. A different diagnostic or approach is needed.');return false;}
   if(effect==='write')for(const criterion of t.criteria){criterion.verified=false;criterion.evidence=null;}
   t.usage.actions++;t.pending={callId:text(callId,'tool call ID'),name:text(name,'tool name',200),action,effect,detail:{path:typeof args?.path==='string'?args.path.slice(0,500):null,command:typeof args?.name==='string'?args.name.slice(0,200):typeof args?.command==='string'?args.command.slice(0,200):null},started:this.now()};
   this.event(t,'tool_started',{callId,name,effect});return true;
  });
 }
 afterTool(id,{callId,result,error=null,diagnosticOwner=false}){
  if(!this.chat(id).taskRecord)return;
  return this.change(id,t=>{
   const pending=t.pending;if(!pending||pending.callId!==callId)throw Error('Tool result does not match the pending operation');
   const typed=observation(pending.name,result);const outcome=hash({result:typed.value,error}),key=hash({action:pending.action,outcome});
   const p=t.progress,previous=p.trail.at(-1),novel=!p.seen.includes(outcome);
   t.pending=null;
   if(pending.effect==='poll'&&!error){this.event(t,'poll_observed','Polling does not prove progress and does not count as a loop by itself');return;}
   p.repeat=previous?.key===key?p.repeat+1:1;
   const failure=error?hash({name:pending.name,error}):null;
   p.failureRepeat=failure&&p.lastFailure===failure?p.failureRepeat+1:failure?1:0;p.lastFailure=failure;
   let reverted=false;if(typed.kind==='artifact'&&typed.path&&typed.sha256){p.fileVersions=p.fileVersions||{};const versions=p.fileVersions[typed.path]||[];if(typed.before&&!versions.includes(typed.before))versions.push(typed.before);reverted=versions.includes(typed.sha256);if(!reverted)versions.push(typed.sha256);p.fileVersions[typed.path]=versions.slice(-16);if(Object.keys(p.fileVersions).length>200)delete p.fileVersions[Object.keys(p.fileVersions)[0]];}
   const progress=!error&&novel&&!reverted&&pending.effect!=='control';
   if(progress){
    p.noProgress=0;p.generation++;p.seen.push(outcome);p.seen=p.seen.slice(-512);
    p.evidence.push({id:crypto.randomUUID(),at:this.now(),kind:typed.kind,tool:pending.name,callId,outputHash:outcome});p.evidence=p.evidence.slice(-200);
    if(pending.effect==='write')for(const c of t.criteria){c.verified=false;c.evidence=null;}
    t.status='active';t.reason='New tool evidence observed; acceptance criteria still require verification';
   }else p.noProgress++;
   p.trail.push({action:pending.action,key});p.trail=p.trail.slice(-24);
   this.event(t,'tool_observed',{callId,error:!!error,novel,progress,reverted});
   const tail=p.trail.slice(-6),cycle=tail.length===6&&tail.slice(0,2).every((v,i)=>v.key===tail[i+2].key&&v.key===tail[i+4].key);
   if(p.repeat>=t.limits.repeatLimit||p.failureRepeat>=t.limits.repeatLimit||cycle||p.noProgress>=t.limits.noProgressLimit){if(diagnosticOwner)this.event(t,'diagnostic_loop_observed',{cycle,repeat:p.repeat,noProgress:p.noProgress});else this.recover(t,cycle?'An alternating tool cycle repeated without new evidence.':'Repeated results or failures show no new evidence. Inspect the cause and change approach.');}
  });
 }
 proposed(id){if(!this.chat(id).taskRecord)return;return this.change(id,t=>{
  if(['blocked','interrupted'].includes(t.status))return;
  if(t.status==='recovering'){this.block(t,'Recovery ended without new evidence. '+t.reason);return;}
  t.status='needs_review';t.reason='The response ended. Completion is unverified until every acceptance criterion has evidence.';this.event(t,'completion_proposed',t.reason);
 });}
 interrupted(id,reason){if(!this.chat(id).taskRecord)return;return this.change(id,t=>{
  if(['blocked','complete'].includes(t.status))return;
  t.status='interrupted';t.reason=text(reason,'interruption reason');this.event(t,'interrupted',t.reason);
 });}
 resumePreview({chatId,approach,reconciliation=null}){
  this.idle(chatId);const t=clone(this.record(chatId));if(t.repositoryPending)throw Error('Reconcile the Git operation from Review Git task changes before resuming');
  if(t.cancelled||!['blocked','interrupted','recovering'].includes(t.status))throw Error('Task does not need recovery review');
  if(t.usage.rounds>=t.limits.maxRounds||t.usage.actions>=t.limits.maxActions)throw Error('Task budget is exhausted; create a new scoped task rather than silently resetting usage');
  const next=core.sanitizeInput(text(approach,'new approach',10000));if(next===t.recoveryApproach)throw Error('Provide a different recovery approach');
  if(t.pending){if(!['completed','not_executed'].includes(reconciliation))throw Error('Reconcile the pending tool as completed or not executed before resuming');this.event(t,'tool_reconciled',{...t.pending,outcome:reconciliation});t.pending=null;}
  delete t.blocker;delete t.resumeStartError;t.recoveryApproach=next;t.status='planned';t.reason='Recovery approach recorded; ready to continue';t.progress.noProgress=0;t.progress.repeat=0;t.progress.failureRepeat=0;this.event(t,'user_recovery',next);return t;
 }
 resume(p){
  const next=this.resumePreview(p),chat=this.chat(p.chatId),messages=chat.messages,draft=chat.taskReplyDraft;
  if(p.replyId){if(typeof p.replyId!=='string'||!/^[-a-f0-9]{36}$/.test(p.replyId))throw Error('Invalid reply identity');chat.messages=[...messages,{id:p.replyId,role:'user',content:next.recoveryApproach,status:'complete',taskReplyTo:next.id}];delete chat.taskReplyDraft;next.lastReplyId=p.replyId;}
  try{return this.change(p.chatId,t=>{delete t.blocker;delete t.resumeStartError;Object.assign(t,next);});}catch(e){chat.messages=messages;if(draft)chat.taskReplyDraft=draft;throw e;}
 }

 verify({chatId,criterionId,note}){
  this.idle(chatId);return this.change(chatId,t=>{
   if(t.pending||t.status==='complete')throw Error('Cannot change verification while an operation is unresolved or task is complete');
   const criterion=t.criteria.find(c=>c.id===criterionId);if(!criterion)throw Error('Acceptance criterion not found');
   criterion.verified=true;criterion.evidence={note:core.sanitizeInput(text(note,'verification evidence')),at:this.now(),generation:t.progress.generation,source:'user'};
   this.event(t,'criterion_verified',{criterionId,note:criterion.evidence.note});
  });
 }
 complete(chatId){this.idle(chatId);return this.change(chatId,t=>{
  if(t.pending||['active','recovering','interrupted','blocked'].includes(t.status)||!t.criteria.every(c=>c.verified&&c.evidence))throw Error('Resolve pending work and verify every acceptance criterion before completion');
  t.status='complete';t.reason='All recorded acceptance criteria verified by the user';this.event(t,'completed',t.reason);
 });}
 instructions(id){const t=this.chat(id).taskRecord;if(!t)return '';return '\n\nTracked task (user-defined scope):\n'+JSON.stringify({objective:t.objective,constraints:t.constraints,acceptanceCriteria:t.criteria.map(c=>c.label),plan:t.plan.map(s=>s.label),recoveryApproach:t.recoveryApproach||null})+'\nWork within this scope. Report evidence, unresolved work and uncertainty. A final response is a completion proposal, not proof of success.';}
 guidance(id){const t=this.chat(id).taskRecord;return t?.status==='recovering'?'\nRecovery required: '+t.reason+' Do not repeat the unchanged failing action. Use a different diagnostic or explain what information is missing.':'';}
}
module.exports={TaskService,DEFAULTS,hash,validateTask,suspendRestoredTask};
