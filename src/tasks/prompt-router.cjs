'use strict';
const crypto=require('node:crypto');
const {assertApproved}=require('../execution/policy.cjs');
const {assertVerification}=require('../execution/verification-integrity.cjs');
const {validateConfig}=require('./workspace.cjs');
const {reference,validateInput}=require('../chat/attachments.cjs');
const core=require('../core.cjs');

const {codingIntent,analyzeIntent,researchQuery}=require('../renderer/prompt-intent.js');

class PromptRouter {
 constructor({store,tasks,busy=()=>false,projects=null}){Object.assign(this,{store,tasks,busy,projects});}
 readiness(chatId){
  const chat=this.tasks.chat(chatId),t=chat.taskRecord;
  const project=this.projects?.readiness(chatId);if(project)return project;
  if(!t)return {ready:false,step:'task',reason:'Define the coding objective and acceptance criteria first.'};
  try{this.tasks.record(chatId);}catch(e){return {ready:false,step:'recovery',reason:e.message};}
  if(t.status==='complete'||t.cancelled)return {ready:false,step:'task',reason:'Define a new coding task; the completed task will remain in this conversation history.'};
  if(!['planned','needs_review'].includes(t.status)||t.pending)return {ready:false,step:'recovery',reason:t.reason||'Review the previous task before continuing.'};
  const config=this.store.state.taskWorkspaces?.[t.id];
  try{if(!config||config.chatId!==chatId)throw Error('Choose a project folder and approve its coding commands.');validateConfig(config,{dataRoot:this.store.root});assertVerification(config);assertApproved(config);}catch(e){return {ready:false,step:'workspace',reason:e.message};}
  if(!(this.store.state.codingEnabled??this.store.state.advancedMode))return {ready:false,step:'workspace',reason:'Review coding settings to enable coding access for this request.'};
  return {ready:true};
 }
 stage({chatId,text,mode='auto',requestId=null,attachmentIds=[],imageMode='describe',sourceTools=false,admissionId=null}){
  if(typeof text!=='string'||!text.trim()||text.length>500000)throw Error('Enter a message under 500000 characters');
  if(admissionId!==null&&(typeof admissionId!=='string'||!/^[a-f0-9-]{36}$/.test(admissionId)))throw Error('Invalid queued admission identity');
  if(typeof sourceTools!=='boolean')throw Error('Invalid source tool choice');const chat=this.tasks.chat(chatId);if(requestId&&chat.pendingCodingRequest?.id!==requestId)throw Error('Prompt choice is stale');if(this.busy(chatId))throw Error('This conversation is already running');
  const selected=chat.composeAttachments||[];
  if(!Array.isArray(attachmentIds)||new Set(attachmentIds).size!==attachmentIds.length||attachmentIds.length!==selected.length||attachmentIds.some(id=>!selected.includes(id)))throw Error('Attachments changed; review and send again');
  let input;if(attachmentIds.length){input={text,attachments:attachmentIds.map(id=>reference(chat.attachments.find(a=>a.id===id)||{}))};validateInput(input);if(!['describe','ocr'].includes(imageMode))throw Error('Invalid image mode');}
  const continuation=mode==='auto'&&(chat.pendingCodingRequest?.text===text||(/^\s*(?:continue|resume|keep going|carry on)[.!]?\s*$/i.test(text)&&!!(chat.pendingCodingRequest||this.store.state.taskWorkspaces?.[chat.taskRecord?.id])));
  if(!codingIntent(text,mode)&&!continuation){if(mode==='chat'&&chat.pendingCodingRequest?.text===text){const pending=chat.pendingCodingRequest;delete chat.pendingCodingRequest;try{this.store.save();}catch(e){chat.pendingCodingRequest=pending;throw e;}}
   // Item 7 (mode router): research and scheduling are real pipelines — the
   // research job engine and the Automations scheduler. Recognise them here
   // (before the generic chat fallback) so the decision is visible and the
   // handoff is explicit, never a silent drop into chat.
   if(mode==='auto'){const decision=analyzeIntent(text,mode);if(decision.route==='research')return {kind:'research',chatId,reason:decision.reason};if(decision.route==='scheduling')return {kind:'scheduling',chatId,reason:decision.reason};}
   return {kind:'chat',chatId};}
  const decision=analyzeIntent(text,mode);
  // Standard chat never blocks on coding setup: in auto mode an ambiguous or
  // unprepared request is answered as a normal chat message with a short note.
  // The structured coding workflow stays available through explicit selection
  // (task panel, project plan) and per-project coding settings.
  if(mode==='auto'&&!continuation){
   if(decision.route==='choose')return {kind:'chat',chatId,codingNote:'Answered as chat — ambiguous requests stay in the conversation. Use Run as Coding in the task panel for the structured coding workflow.'};
   const state=this.readiness(chatId);
   if(!state.ready)return {kind:'chat',chatId,codingNote:'Answered as chat — '+state.reason};
  }
  const previous=chat.pendingCodingRequest;
  const request=previous?.text===text&&JSON.stringify(previous.input)===JSON.stringify(input)&&(!input||previous.imageMode===imageMode)&&!!previous.sourceTools===sourceTools?{...previous}:{id:admissionId||crypto.randomUUID(),text,sourceTools,created:new Date().toISOString(),...(input?{input,imageMode}:{})};
  request.needsRouteChoice=decision.route==='choose'&&!continuation;chat.pendingCodingRequest=request;try{this.store.save();}catch(e){if(previous)chat.pendingCodingRequest=previous;else delete chat.pendingCodingRequest;throw e;}
  if(request.needsRouteChoice)return {kind:'route-choice',chatId,requestId:request.id,reason:decision.reason};
  const state=this.readiness(chatId);return {kind:state.ready?'coding':'coding-setup',chatId,requestId:request.id,...state};
 }
 saveDraft({chatId,text,mode='auto',revision,sourceTools=false,imageMode='describe'}){
  if(typeof sourceTools!=='boolean'||!['describe','ocr'].includes(imageMode)||typeof text!=='string'||text.length>500000||!['auto','chat','coding'].includes(mode)||!Number.isSafeInteger(revision)||revision<1)throw Error('Invalid prompt draft');const chat=this.tasks.chat(chatId),before=chat.composeDraft;if(revision<=(before?.revision||0))return {saved:false,revision:before.revision};chat.composeDraft={text,mode,revision,sourceTools,imageMode,updated:new Date().toISOString()};try{if(typeof this.store.saveDraft==='function')this.store.saveDraft(chat);else this.store.save();}catch(e){if(before)chat.composeDraft=before;else delete chat.composeDraft;throw e;}return {saved:true,revision};
 }
 discard({chatId,requestId}){const chat=this.tasks.chat(chatId);if(this.busy(chatId))throw Error('Conversation is running');const request=chat.pendingCodingRequest;if(request?.id!==requestId)throw Error('Pending request changed');delete chat.pendingCodingRequest;try{this.store.save();}catch(e){chat.pendingCodingRequest=request;throw e;}return {discarded:true};}
 consume({chatId,requestId,prepared}){
  const chat=this.tasks.chat(chatId),request=chat.pendingCodingRequest;if(!request||typeof request.id!=='string'||typeof request.text!=='string'||!request.text.trim()||request.text.length>500000||request.id!==requestId)throw Error('Coding request changed or was already submitted');
  if(this.busy(chatId))throw Error('This conversation is already running');
  const state=this.readiness(chatId);if(!state.ready)throw Error(state.reason);
  if(request.input){validateInput(request.input);if(!prepared||typeof prepared.text!=='string'||JSON.stringify(prepared.input)!==JSON.stringify(request.input))throw Error('Prepare the original coding attachments before continuing');const current={text:request.text,attachments:(chat.composeAttachments||[]).map(id=>reference(chat.attachments?.find(a=>a.id===id)||{}))};if(JSON.stringify(current)!==JSON.stringify(request.input))throw Error('Coding attachments changed; review and send again');}else if(prepared||(chat.composeAttachments||[]).length)throw Error('Coding attachments changed; review and send again');
  const messages=chat.messages,previousDraft=chat.composeDraft;if(previousDraft?.text.trim()===request.text)chat.composeDraft={...previousDraft,text:'',revision:previousDraft.revision+1};chat.messages=[...messages,{id:request.id,role:'user',content:core.sanitizeInput(prepared?.text||request.text),...(prepared?{displayText:core.sanitizeInput(request.text),attachments:prepared.input.attachments}:{}),status:'complete'}];delete chat.pendingCodingRequest;
  try{this.store.save();}catch(e){chat.messages=messages;if(previousDraft)chat.composeDraft=previousDraft;chat.pendingCodingRequest=request;throw e;}
  return request;
 }
}
// Item 7 (mode router): a per-conversation pin is the user's explicit choice.
// A specific pin ('chat'/'coding') overrides the requested mode; 'auto'/unset
// leaves routing to the single router authority — never a parallel runtime.
function resolveModePin(chat, requested = 'auto') {
  return chat.modePin === 'chat' || chat.modePin === 'coding' ? chat.modePin : requested;
}
module.exports={PromptRouter,codingIntent,analyzeIntent,researchQuery,resolveModePin};
