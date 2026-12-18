'use strict';
const crypto=require('node:crypto'),path=require('node:path');
const core=require('../core.cjs');
function notificationProfileArg(root){return '--inferint-profile='+Buffer.from(path.resolve(root),'utf8').toString('base64url');}
function notificationProfileFromArgs(args){args=require('../brand-compat.cjs').profileArgs(args);const flags=args.filter(a=>a.startsWith('--inferint-profile='));if(!flags.length)return null;if(flags.length!==1||flags[0].length>16000||!/^--inferint-profile=[A-Za-z0-9_-]+$/.test(flags[0]))throw Error('Invalid notification profile');const value=Buffer.from(flags[0].slice('--inferint-profile='.length),'base64url').toString('utf8');if(!path.isAbsolute(value)||value.includes('\0'))throw Error('Invalid notification profile');return value;}

function attention(chat){
 const t=chat.taskRecord;if(!t||t.cancelled||!(['blocked','interrupted'].includes(t.status)||t.status==='planned'&&t.resumeStartError))return null;
 const event=[...(t.events||[])].reverse().find(e=>['needs_user','interrupted','user_recovery'].includes(e.type));
 const reason=t.resumeStartError||t.reason||'Review the paused task';
 const id=crypto.createHash('sha256').update(JSON.stringify([t.id,t.status,event?.id,reason])).digest('hex');
 return {id,chatId:chat.id,taskId:t.id,objective:t.objective,reason,question:t.blocker?.question||null,pending:!!t.pending,repositoryReview:!!t.repositoryPending,retry:t.status==='planned',created:event?.at||t.updated};
}
class TaskAttention {
 constructor({store,notify=()=>{}}){this.store=store;this.notify=notify;this.shown=new Map();}
 list(){return this.store.state.chats.map(attention).filter(Boolean);}
 scan(){const items=this.list(),active=new Set(items.map(x=>x.id));for(const [id,close]of this.shown)if(!active.has(id)){try{close?.();}catch{}this.shown.delete(id);}for(const item of items)if(!this.shown.has(item.id)){this.shown.set(item.id,null);try{this.shown.set(item.id,this.notify(item));}catch{/* Persistent in-app notice remains available if desktop delivery fails. */this.shown.set(item.id,null);}}return items;}
 current({chatId,taskId,attentionId}){const item=attention(this.store.state.chats.find(c=>c.id===chatId)||{});if(!item||item.id!==attentionId||item.taskId!==taskId)throw Error('This input request changed or was already answered. Refresh the task.');return item;}
 draft(p){this.current(p);if(typeof p.text!=='string'||p.text.length>10000||!Number.isSafeInteger(p.revision)||p.revision<1)throw Error('Invalid task reply draft');const chat=this.store.state.chats.find(c=>c.id===p.chatId),before=chat.taskReplyDraft;if(before?.attentionId===p.attentionId&&before.revision>=p.revision)return {saved:false};chat.taskReplyDraft={attentionId:p.attentionId,text:core.sanitizeInput(p.text),revision:p.revision};try{this.store.save();}catch(e){chat.taskReplyDraft=before;throw e;}return {saved:true};}
}
class TaskReplies {
 constructor({store,tasks,journal,alerts,start}){Object.assign(this,{store,tasks,journal,alerts,start});}
 review(p){
  const t=this.tasks.record(p.chatId);this.tasks.resumePreview(p);
  if(t.pending&&t.executionRunId){const run=this.journal.read(t.executionRunId);if(run.taskId!==t.id||run.chatId!==p.chatId)throw Error('Recovery journal belongs to another task');if(run.pending){if(run.pending.callId!==t.pending.callId)throw Error('Recovery journal does not match the unresolved operation');this.journal.settled(run.id,run.pending.id,{source:'user',outcome:p.reconciliation,approach:p.approach});}else{const begun=run.events.find(e=>e.type==='operation_started'&&e.detail?.callId===t.pending.callId),settled=run.events.find(e=>e.type==='operation_settled'&&e.detail?.operationId===begun?.detail?.id);if(!begun||settled?.detail?.source!=='user'||settled.detail.outcome!==p.reconciliation)throw Error('The unresolved operation has no matching user reconciliation');}}
  return this.tasks.resume(p);
 }
 answer(p){
  const item=this.alerts.current(p);if(item.retry)throw Error('Your reply is already saved; use Resume task');
  if(typeof p.answer!=='string'||!p.answer.trim()||p.answer.length>10000)throw Error('Provide a reply under 10000 characters');
  this.review({chatId:p.chatId,approach:p.answer,reconciliation:p.reconciliation||null,replyId:crypto.randomUUID()});
  try{this.start(p.chatId);return {kind:'coding',started:true,saved:true};}catch(e){this.tasks.change(p.chatId,t=>{t.resumeStartError='Your reply is saved. Execution could not start: '+e.message;});return {kind:'coding',started:false,saved:true,error:e.message};}
 }
}
module.exports={TaskAttention,TaskReplies,attention,notificationProfileArg,notificationProfileFromArgs};
