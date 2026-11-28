'use strict';
const crypto=require('node:crypto');
const {journal,within}=require('../observability/journal.cjs');
const KEY='optimization.review.schedule',LEASE_MS=180000,RETRY_MS=60000;
const DEFAULT_POLICY=Object.freeze({enabled:true,intervalMinutes:15,stageValidated:true,modelReview:true,useWeb:false,sourceChatId:null});
function policy(value) {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!Object.hasOwn(DEFAULT_POLICY,k)))throw Error('Invalid review schedule policy');
  const p={...DEFAULT_POLICY,...value};if(typeof p.enabled!=='boolean'||typeof p.stageValidated!=='boolean'||typeof p.modelReview!=='boolean'||typeof p.useWeb!=='boolean'||p.sourceChatId!==null&&(typeof p.sourceChatId!=='string'||!/^[a-f0-9-]{36}$/i.test(p.sourceChatId))||!Number.isSafeInteger(p.intervalMinutes)||p.intervalMinutes<1||p.intervalMinutes>1440)throw Error('Review interval must be 1–1440 minutes with explicit boolean preferences and an optional source conversation');return p;
}
function alive(pid) {try{process.kill(pid,0);return true;}catch(e){return e.code!=='ESRCH';}}
class ReviewScheduler {
  constructor({root,work,isBusy=()=>false,now=()=>Date.now(),processAlive=alive,setTimer=setInterval,clearTimer=clearInterval}) {
    Object.assign(this,{root,work,isBusy,now,processAlive,setTimer,clearTimer});this.journal=journal(root);this.owner=crypto.randomUUID();this.controller=null;this.pending=null;this.timer=null;this.closed=false;
    this.journal.batch(({append,db})=>{if(!db.prepare('SELECT id FROM cursors WHERE id=?').get(KEY)){const at=this.now(),state={schema:'inferint.review-schedule/1',revision:1,policy:{...DEFAULT_POLICY},nextDueAt:at,retryAt:null,targetCursor:0,active:null,lastRun:null};db.prepare('INSERT INTO cursors VALUES (?,?)').run(KEY,JSON.stringify(state));append('optimization.review.schedule.created',{revision:1,policy:state.policy,nextDueAt:at},{source:'review-scheduler'});}});
  }
  read(db) {const row=db.prepare('SELECT record FROM cursors WHERE id=?').get(KEY);if(!row)return null;const s=JSON.parse(row.record);if(s.schema!=='inferint.review-schedule/1'||!Number.isSafeInteger(s.revision)||!Number.isSafeInteger(s.nextDueAt))throw Error('Invalid durable review schedule');s.policy=policy(s.policy);return s;}
  write(db,state) {db.prepare('UPDATE cursors SET record=? WHERE id=?').run(JSON.stringify(state),KEY);}
  status() {
    const state=this.journal.db(db=>this.read(db)),healthy=this.journal.health().healthy;
    const history=this.journal.db(db=>db.prepare("SELECT record FROM events WHERE kind IN ('optimization.review.run.completed','optimization.review.run.failed','optimization.review.run.interrupted','optimization.review.run.cancelled','optimization.review.run.deferred') ORDER BY seq DESC LIMIT 10").all().map(r=>{const e=JSON.parse(r.record);return {id:e.id,at:e.at,kind:e.kind,...e.detail};})) || [];
    return {schema:'inferint.review-schedule-status/1',...state,healthy,phase:!healthy?'blocked-storage':this.closed?'stopped':state?.active?'running':!state?.policy.enabled?'disabled':state.retryAt&&state.retryAt>this.now()?'waiting-idle':'scheduled',idleOnly:true,runsWhile:'application-running',catchUp:'one-coalesced-review',history};
  }
  configure({policy:input,expectedRevision}={}) {
    const p=policy(input);if(!Number.isSafeInteger(expectedRevision))throw Error('Provide the expected schedule revision');
    let conflict=false;const result=this.journal.batch(({append,db})=>{const s=this.read(db);if(!s||s.revision!==expectedRevision){conflict=true;return null;}s.policy=p;s.revision++;s.retryAt=null;s.nextDueAt=this.now()+p.intervalMinutes*60000;s.pendingTrigger=null;this.write(db,s);append('optimization.review.schedule.changed',{revision:s.revision,policy:p,nextDueAt:s.nextDueAt},{source:'review-scheduler'});return s;});
    if(conflict)throw Error('Review schedule changed; refresh before saving');if(!result)throw Error('Durable review schedule is unavailable');this.controller?.abort(Error('Review schedule changed'));return this.status();
  }
  requestRun() {
    if(this.closed)throw Error('Review scheduler is stopped');let disabled=false;
    const result=this.journal.batch(({append,db})=>{const s=this.read(db);if(!s?.policy.enabled){disabled=true;return null;}if(s.active)return {alreadyRunning:true};s.nextDueAt=this.now();s.retryAt=null;s.pendingTrigger='manual';this.write(db,s);append('optimization.review.run.requested',{code:'manual_review'},{source:'review-scheduler'});return {accepted:true};});
    if(disabled)throw Error('Enable recurring evidence reviews first');if(!result)throw Error('Durable review schedule is unavailable');if(result.accepted)this.tick().catch(()=>{});return {...result,status:this.status()};
  }
  start() {if(this.closed)throw Error('Review scheduler is stopped');if(!this.timer){this.timer=this.setTimer(()=>this.tick().catch(()=>{}),5000);this.timer.unref?.();}this.tick().catch(()=>{});return this.status();}
  tick() {if(this.pending)return this.pending;if(this.closed)return Promise.resolve(this.status());this.pending=this.runDue().finally(()=>{this.pending=null;});return this.pending;}
  cancel() {this.controller?.abort(Error('Review source authority changed'));}
  async runDue() {
    if(!this.journal.health().healthy)return this.status();const now=this.now();let reason=null;
    const claimed=this.journal.batch(({append,db})=>{
      const s=this.read(db);if(!s)return null;let recovered=false;
      if(s.active){const a=s.active;if(a.leaseUntil>now&&this.processAlive(a.pid))return null;append('optimization.review.run.interrupted',{runId:a.id,code:'previous_owner_lost'},{source:'review-scheduler',correlationId:a.id});s.lastRun={id:a.id,state:'interrupted',finishedAt:now,code:'previous_owner_lost'};s.active=null;s.nextDueAt=Math.min(s.nextDueAt,now);s.retryAt=null;recovered=true;}
      if(!s.policy.enabled){if(recovered)this.write(db,s);return null;}if(s.nextDueAt>now||s.retryAt&&s.retryAt>now){if(recovered)this.write(db,s);return null;}
      if(this.isBusy()){s.retryAt=now+RETRY_MS;this.write(db,s);append('optimization.review.run.deferred',{code:'model_busy',retryAt:s.retryAt},{source:'review-scheduler'});reason='busy';return null;}
      const id=crypto.randomUUID(),active={id,owner:this.owner,pid:process.pid,startedAt:now,leaseUntil:now+LEASE_MS,revision:s.revision,trigger:s.pendingTrigger || (s.nextDueAt<now-s.policy.intervalMinutes*60000?'catch-up':'recurring')};s.active=active;s.pendingTrigger=null;s.retryAt=null;this.write(db,s);append('optimization.review.run.started',{runId:id,revision:s.revision,phase:active.trigger,nextDueAt:s.nextDueAt},{source:'review-scheduler',correlationId:id});return {active,policy:s.policy,targetCursor:s.targetCursor || 0};
    });
    if(!claimed)return {claimed:false,reason,status:this.status()};
    const a=claimed.active,controller=new AbortController();this.controller=controller;
    const deadline=this.setTimer(()=>controller.abort(Error('Review time budget exceeded')),60000);deadline.unref?.();
    const renew=this.setTimer(()=>{const updated=this.journal.batch(({db})=>{const s=this.read(db);if(s?.active?.id!==a.id||s.active.owner!==this.owner||s.revision!==a.revision||!s.policy.enabled)return false;s.active.leaseUntil=this.now()+LEASE_MS;this.write(db,s);return true;});if(!updated)controller.abort(Error('Review lease lost'));},15000);renew.unref?.();
    const assertCurrent=()=>{controller.signal.throwIfAborted();const owned=this.journal.db(db=>{const s=this.read(db);return s?.active?.id===a.id&&s.active.owner===this.owner&&s.revision===a.revision&&s.policy.enabled;});if(!owned){controller.abort(Error('Review scope changed'));controller.signal.throwIfAborted();}};
    let state='completed',code='evidence_reviewed',metrics={};
    try {
      metrics=await within(this.root,{category:'scheduled-review',jobId:KEY,runId:a.id},()=>this.work({signal:controller.signal,policy:claimed.policy,targetCursor:claimed.targetCursor,assertCurrent,
        checkpoint:cursor=>{controller.signal.throwIfAborted();if(!Number.isSafeInteger(cursor)||cursor<0)throw Error('Invalid review progress');const saved=this.journal.batch(({db})=>{const s=this.read(db);if(s?.active?.id!==a.id||s.active.owner!==this.owner)return false;s.targetCursor=cursor;this.write(db,s);return true;});if(!saved)throw Error('Review lease lost');}}),{correlationId:a.id});
      controller.signal.throwIfAborted();
    } catch(error) {state=controller.signal.aborted?'cancelled':error.code==='REVIEW_DEFERRED'?'deferred':'failed';code=state==='cancelled'?'review_cancelled':state==='deferred'?'model_busy':'review_failed';metrics=error.partial || {};}
    finally {this.clearTimer(deadline);this.clearTimer(renew);if(this.controller===controller)this.controller=null;}
    const finished=this.journal.batch(({append,db})=>{const s=this.read(db);if(s?.active?.id!==a.id||s.active.owner!==this.owner)return false;s.active=null;s.lastRun={id:a.id,state,code,startedAt:a.startedAt,finishedAt:this.now(),metrics};
      if(state==='deferred'){s.retryAt=this.now()+RETRY_MS;s.nextDueAt=Math.min(s.nextDueAt,this.now());}else {s.retryAt=null;if(s.revision===a.revision)s.nextDueAt=this.now()+s.policy.intervalMinutes*60000;}
      this.write(db,s);append('optimization.review.run.'+state,{runId:a.id,code,wallMs:this.now()-a.startedAt,metrics,nextDueAt:s.nextDueAt},{source:'review-scheduler',correlationId:a.id});return true;});
    return {claimed:true,finished:!!finished,state,status:this.status()};
  }
  async close() {this.closed=true;if(this.timer){this.clearTimer(this.timer);this.timer=null;}this.controller?.abort(Error('Application shutting down'));await this.pending;}
}
module.exports={ReviewScheduler,DEFAULT_POLICY,policy,KEY,LEASE_MS,RETRY_MS};
