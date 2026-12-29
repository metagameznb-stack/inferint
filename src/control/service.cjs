"use strict";

const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');const core=require('../core.cjs');

const hash=x=>crypto.createHash('sha256').update(JSON.stringify(x)??'null').digest('hex');

const GENERATION=require('../../schemas/control-settings.json');const {settings:resolveSettings}=require('./limits.cjs');

function history(chat){return [...(chat.summary?[{role:'system',content:chat.summary}]:[]),...chat.messages.filter(m=>!['writing','failed','interrupted'].includes(m.status)).map(({role,content,tool_calls,tool_call_id})=>({role,content:content||'',...(tool_calls?{tool_calls}:{}),...(tool_call_id?{tool_call_id}:{})}))];}

function validate(patch,defs){if(!patch||Array.isArray(patch)||typeof patch!=='object')throw new Error('Settings must be an object');for(const [id,value]of Object.entries(patch)){const d=defs.find(d=>d.id===id);if(!d)throw new Error('Unsupported or read-only setting: '+id);if(d.available===false)throw new Error(d.label+' is unavailable: '+d.compatibility?.reason);if(value===null&&d.scope==='next-request')continue;if(d.type==='boolean'){if(typeof value!=='boolean')throw new Error(d.label+' must be true or false');}else if(d.type==='enum'){if(!d.options.includes(value))throw new Error('Unsupported '+d.label);}else if(typeof value!=='number'||!Number.isFinite(value)||(d.type==='integer'&&!Number.isInteger(value))||value<d.min||value>d.max)throw new Error(d.label+' is outside the allowed range');}}

class ControlService{

 constructor({store,drivers,inspect=core.inspect,busy=()=>false,onUpdate=()=>{},assessPlan=async()=>[],onResourceEvent=()=>{},audit=(a,d)=>store.audit(a,d)}){Object.assign(this,{store,drivers,inspect,busy,onUpdate,assessPlan,onResourceEvent,audit});this.root=path.join(store.root,'runner-control');this.plans=new Map();this.locks=new Set();this.observations=new Map();this.pendingReads=new Map();store.state.runnerControls??={};fs.mkdirSync(this.root,{recursive:true});this.reconcile();}

 key(base,model){return hash({base,model});}

 binding(base,model){return this.store.state.runnerControls[this.key(base,model)]||Object.values(this.store.state.runnerControls).find(b=>b.base===base&&require('../runner-adapters.cjs').runtime({kind:b.kind},{model,binding:b}).modelAliases.includes(model));}

 assertLocal(base){const u=new URL(core.normalizeBase(base));if(!['127.0.0.1','localhost','[::1]'].includes(u.hostname))throw new Error('Lifecycle control is restricted to approved loopback endpoints');}

 driverFor(b){return b.requestOnly===true?require('./request-driver.cjs').create({kind:b.kind}):this.drivers[b.kind]}

 async enable(base,model,options={}){
 const requestOnly=options.requestOnly===true;
 if(requestOnly){
  if(!this.store.state.connections.some(c=>c.base===base&&c.models?.some(m=>m.id===model)))throw Error('Select a saved connection and listed model');
  const existing=this.binding(base,model);
  if(existing&&!existing.requestOnly)throw Error('Scoped controls are already enabled');
 }else this.assertLocal(base);
 if(this.locks.has(base)||this.busy(base))throw new Error('Runner is busy');const c=await this.inspect(base);if(!c.models.some(m=>m.id===model))throw new Error('Model no longer listed');const driver=this.driverFor({kind:c.kind,requestOnly});if(!driver)throw new Error('No control adapter for detected runner "'+c.kind+'"; scoped request controls remain available');const authority=await driver.authorize(c,model,options);const prior=this.binding(base,model);
 if(this.locks.has(base)||this.busy(base))throw Error('Runner is busy');
 if(requestOnly&&prior&&!prior.requestOnly)throw Error('Scoped controls are already enabled');
 const b={id:this.key(base,model),base,model,kind:c.kind,authority,...(requestOnly?{requestOnly:true}:{}),...(prior?.kind===c.kind&&prior.nativeRequest?{nativeRequest:prior.nativeRequest}:{}),overrides:prior?.kind===c.kind?prior.overrides:{},requested:prior?.kind===c.kind?prior.requested:{},approvedAt:new Date().toISOString(),status:'authorized',cachePolicy:'Rebuild KV from durable conversation history; no KV persistence promised'};for(const [token,plan] of this.plans)if(plan.bindingId===b.id)this.plans.delete(token);
 const bindings=this.store.state.runnerControls,previous=bindings[b.id];
 bindings[b.id]=b;
 try{this.store.save();}catch(error){
  if(previous)bindings[b.id]=previous;else delete bindings[b.id];
  throw error;
 }
 this.audit('control.authorized',{id:b.id,base,model,kind:c.kind,scope:authority.mode});await this.sync(b);return this.view(base,model);}

 async sync(b){if(!b)return null;
 if(b.requestOnly&&!this.store.state.connections.some(c=>c.base===b.base&&c.models?.some(m=>m.id===b.model)))return null;
 const read=Symbol();this.pendingReads.set(b.id,read);
 const superseded=()=>this.pendingReads.get(b.id)!==read||this.store.state.runnerControls[b.id]!==b;
 try{const c=await this.inspect(b.base);if(c.kind!==b.kind)throw new Error('Runner identity changed; re-authorize controls');const captured=await this.driverFor(b).read(c,b);if(superseded())return null;const fingerprint=hash(captured);const old=this.observations.get(b.id);const conflicts=Object.entries(b.requested||{}).filter(([id,v])=>captured.values[id]!=null&&captured.values[id]!==v).map(([id,requested])=>({id,requested,observed:captured.values[id]}));const obs={captured,fingerprint,at:new Date().toISOString(),conflicts,online:true};this.observations.set(b.id,obs);if(captured.loaded===true&&hash(b.lastKnown)!==hash(captured)){b.lastKnown=captured;this.store.save();}if(old?.fingerprint&&old.fingerprint!==fingerprint&&!this.locks.has(b.base))this.audit('control.external-change',{id:b.id,conflicts});return obs;}catch(e){if(superseded())return null;const old=this.observations.get(b.id);const obs={...old,online:false,stale:true,error:e.message};this.observations.set(b.id,obs);return obs;}}

 async refresh(){for(const b of Object.values(this.store.state.runnerControls))if(!this.locks.has(b.base))await this.sync(b);this.onUpdate();}

 view(base,model){const b=this.binding(base,model);if(!b)return {authorized:false,base,model};const d=this.driverFor(b),obs=this.observations.get(b.id);return {authorized:true,requestOnly:b.requestOnly===true,id:b.id,base,model,kind:b.kind,status:b.status,locked:this.locks.has(base),scope:d.scope,overrides:b.overrides,requested:b.requested,observation:obs,settings:resolveSettings(b.requestOnly?GENERATION:[...GENERATION,...d.defs,...[...require('./context-extension.cjs').defs,...require('./performance.cjs').defs].filter(x=>!d.defs.some(d=>d.id===x.id))],obs?.captured,b.kind),actions:d.actions,cachePolicy:'Conversation saved; inference cache rebuilds after reload'};}

 summary(){return Object.values(this.store.state.runnerControls).map(b=>this.view(b.base,b.model));}

 assertCanSend(base,model){const hold=this.inferenceHold?.();if(hold)throw new Error(hold);const b=this.binding(base,model);if(this.locks.has(base))throw new Error('Model reload is in progress');if(b&&['unloaded','recovery-required'].includes(b.status))throw new Error('Model is '+b.status+'. Review runner controls before sending; conversation retained.');}

 generation(base,model){const b=this.binding(base,model),native=b?.nativeRequest,budget=native?.values.num_predict??b?.overrides?.max_tokens??b?.authority.nativeSettingsModel?.parameters.num_predict;return {...(b?.overrides||{}),...(native?{nativeSettings:native}:{}),...(budget!=null?{max_tokens:budget}:{})};}

 context(base,model,fallback){const b=this.binding(base,model),o=b&&this.observations.get(b.id);if(b?.kind==='ollama'&&b.nativeRequest?.values?.num_ctx!=null)return b.nativeRequest.values.num_ctx;
 if(b?.kind==='ollama'&&!b.requestOnly){
  if(!o?.online||o.captured?.loaded!==true)return null;
  return o.captured.context??null;
 }
 return b?.nativeRequest?.values?.num_ctx??o?.captured?.context??b?.lastKnown?.context??fallback;}

 targetModel(base,model){const b=this.binding(base,model);return b?require('../runner-adapters.cjs').runtime({kind:b.kind},{model,binding:b}).targetModel:model;}

 async preview({base,model,patch={},action='apply'}){const b=this.binding(base,model);if(!b)throw new Error('Enable scoped controls first');if(b.status==='recovery-required')throw new Error('Interrupted transaction: review checkpoint and re-authorize controls first');if(this.locks.has(base)||this.busy(base))throw new Error('Runner is handling a request; stop it or wait before applying');const d=this.driverFor(b);if(!['apply',...d.actions].includes(action))throw new Error('Unsupported action');const obs=await this.sync(b);if(!obs?.online)throw new Error(obs?.error||'Runner unavailable');validate(patch,resolveSettings([...GENERATION,...d.defs],obs.captured,b.kind,patch));if((patch.context_tokens!==undefined||patch.parallel!==undefined)&&patch.max_tokens===undefined&&b.overrides.max_tokens!=null)validate({max_tokens:b.overrides.max_tokens},resolveSettings(GENERATION,obs.captured,b.kind,patch));if(obs.captured.busy>0)throw new Error('Runner reports active requests; wait before changing it');if(action==='apply'&&!Object.keys(patch).length)throw new Error('Select a setting');const generation=Object.fromEntries(Object.entries(patch).filter(([id])=>GENERATION.some(d=>d.id===id)));const changes=Object.fromEntries(Object.entries(patch).filter(([id])=>!GENERATION.some(d=>d.id===id)));const disruptive=action!=='apply'||Object.keys(changes).length>0;d.validateChanges?.(obs.captured,changes);const context=d.targetContext?d.targetContext(obs.captured,changes):changes.context_tokens??obs.captured.context;if(require('./context-extension.cjs').contextLimit(obs.captured,changes)&&context>require('./context-extension.cjs').contextLimit(obs.captured,changes))throw new Error('Requested context exceeds the model metadata limit');const warnings=Object.keys(changes).length?await this.assessPlan(b,obs.captured,changes,{action}):[];if(changes.session_cache_enabled)warnings.push('Native state files will be stored in '+path.join(this.store.root,'session-cache')+'. Snapshots may be large; saved conversation data remains authoritative.');const chats=this.store.state.chats.filter(c=>this.store.state.connections.find(x=>x.id===c.connectionId)?.base===base&&this.binding(base,c.model)?.id===b.id);if(disruptive&&action!=='unload'&&(Number.isFinite(context)||obs.captured.loaded!==false))this.checkContext(chats,context);const token=crypto.randomUUID(),p={token,bindingId:b.id,base,model,action,generation,changes,disruptive,warnings,before:obs.captured,fingerprint:obs.fingerprint,created:Date.now(),context};p.resourcePreflight=warnings.resourcePreflight||null;this.onResourceEvent("staged",{binding:b,plan:p});this.plans.set(token,p);return {...p,before:obs.captured.public||{values:obs.captured.values},scope:disruptive?d.scope:'Inferint request overrides',conversationCount:chats.length,note:'Messages, summaries and tool results are checkpointed. No tool calls or unfinished generations are automatically replayed. KV is rebuilt on the next request.'};}

 checkContext(chats,context){if(!chats.length)return;if(!Number.isFinite(context)||context<1)throw new Error('Active context is unknown; cannot verify conversation fit before reload');for(const chat of chats){const budget=core.chatBudget(history(chat),'',context,' '.repeat(1400));if(budget.estimatedTokens>context*.75)throw new Error('Conversation '+chat.title+' exceeds the target context budget. Compact or export it first; no history was discarded.');}}

 phase(job,stage,extra={}){Object.assign(job,{stage,updated:new Date().toISOString()},extra);core.atomic(path.join(this.root,job.id+'.json'),job);this.audit('control.'+stage,{transaction:job.id,bindingId:job.bindingId,...extra});this.onUpdate();}

 async apply(token){const p=this.plans.get(token);if(!p||Date.now()-p.created>300000)throw new Error('Control preview expired');const b=this.store.state.runnerControls[p.bindingId],d=this.driverFor(b);if(this.locks.has(b.base)||this.busy(b.base))throw new Error('Runner is busy');this.locks.add(b.base);this.plans.delete(token);const job={id:crypto.randomUUID(),bindingId:b.id,base:b.base,model:b.model,kind:b.kind,before:p.before,action:p.action,changes:p.changes,beforeOverrides:{...b.overrides},beforeRequested:{...b.requested},created:new Date().toISOString(),stage:'validated'};let touched=false,updated=false;
 const previousStatus=b.status,previousTransaction=b.lastTransaction;
 try{const current=await this.sync(b);if(current?.online){validate({...p.generation,...p.changes},resolveSettings([...GENERATION,...d.defs],current.captured,b.kind,p.changes));if((p.changes.context_tokens!==undefined||p.changes.parallel!==undefined)&&p.generation.max_tokens===undefined&&b.overrides.max_tokens!=null)validate({max_tokens:b.overrides.max_tokens},resolveSettings(GENERATION,current.captured,b.kind,p.changes));d.validateChanges?.(current.captured,p.changes);}if(p.disruptive&&current?.online){const resource=await this.assessPlan(b,current.captured,p.changes,{action:p.action,fresh:true,expectedEnvironmentFingerprint:p.resourcePreflight?.environmentFingerprint});job.resourcePreflight=resource.resourcePreflight||null;}if(current?.captured?.busy>0)throw new Error('Runner reports active requests');if(!current?.online||current.fingerprint!==p.fingerprint)throw new Error('Runner changed after review. Refresh and review again.');const chats=this.store.state.chats.filter(c=>this.store.state.connections.find(x=>x.id===c.connectionId)?.base===b.base&&this.binding(b.base,c.model)?.id===b.id);if(p.disruptive&&p.action!=='unload'&&(Number.isFinite(p.context)||current.captured.loaded!==false))this.checkContext(chats,p.context);const checkpoint=path.join(this.root,job.id+'.context.json');core.atomic(checkpoint,{model:b.model,base:b.base,chats,created:new Date().toISOString(),cachePolicy:b.cachePolicy});job.checkpoint=checkpoint;this.phase(job,'checkpointed');if(p.disruptive){this.phase(job,'applying');touched=true;await d.execute(b,p.before,p.changes,p.action);this.phase(job,'verifying');const c=await this.inspect(b.base),after=await d.verify(c,b,p.before,p.changes,p.action);job.verification=after;if(p.action!=='unload'){const observed=await d.read(c,b);this.checkContext(chats,observed.context);}}

 updated=true;
 for(const [key,value]of Object.entries(p.generation)){if(value===null)delete b.overrides[key];else b.overrides[key]=value;}Object.assign(b.requested,p.changes);b.status=p.action==='unload'?'unloaded':'ready';b.lastTransaction=job.id;this.store.save();this.phase(job,'committed');this.onResourceEvent('committed',{binding:b,job});await this.sync(b);return {ok:true,transaction:job.id,checkpoint,view:this.view(b.base,b.model)};

 }catch(e){
  if(touched||updated){
   // Restore the local request state even if the server cannot be recovered.
   b.overrides=job.beforeOverrides;
   b.requested=job.beforeRequested;
   b.status=previousStatus;
   if(previousTransaction===undefined)delete b.lastTransaction;
   else b.lastTransaction=previousTransaction;
   try{
    this.phase(job,'rolling-back',{error:e.message});
    if(touched){
     await d.restore(b,p.before);
     const c=await this.inspect(b.base);
     await d.verify(c,b,p.before,{},p.before.loaded===false?'unload':'reload');
    }
    this.store.save();
    this.phase(job,'rolled-back');
    this.onResourceEvent('rolled-back',{binding:b,job});
   }catch(rollback){
    b.status='recovery-required';
    this.store.save();
    this.phase(job,'rollback-failed',{rollbackError:rollback.message});
    throw new Error('Apply failed: '+e.message+'. Rollback needs attention: '+rollback.message+'. Checkpoint: '+job.checkpoint);
   }
  }else this.phase(job,'rejected',{error:e.message});
  throw new Error(e.message+(touched||updated?' Previous state restored; conversation checkpoint retained.':''));
 }finally{this.locks.delete(b.base);await this.sync(b);this.onUpdate();}}

 reconcile(){for(const file of fs.readdirSync(this.root).filter(x=>x.endsWith('.json')&&!x.endsWith('.context.json'))){const job=JSON.parse(fs.readFileSync(path.join(this.root,file),'utf8'));if(['committed','rolled-back','rejected','rollback-failed','recovery-required'].includes(job.stage))continue;const b=this.store.state.runnerControls[job.bindingId];if(b)b.status='recovery-required';this.phase(job,'recovery-required',{error:'Interrupted control transaction; checkpoint preserved. No unverified automatic restart.'});}this.store.save();}

}

module.exports={ControlService,GENERATION,history,validate,hash};

