"use strict";
const crypto=require('node:crypto'),path=require('node:path'),fs=require('node:fs');
const core=require('./core.cjs'),{json}=require('./runner-settings-staging.cjs');
const hash=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
// A draft is data. Only a fresh native preview, explicit UI approval and a shipped
// adapter mapping can produce an apply operation. Values never enter audit events.
class NativeSettingsApply {
 constructor({store,staging,control,runtime,inspect,request,approved=()=>false,onUpdate=()=>{},registry=require('./runner-adapters.cjs')}){
  Object.assign(this,{store,staging,control,runtime,inspect,request,approved,onUpdate,registry});this.plans=new Map();this.root=path.join(store.root,'native-settings-operations');fs.mkdirSync(this.root,{recursive:true});this.reconcile();
 }
 assertIdle(base){this.control.assertLocal(base);if(!this.approved(base))throw Error('Confirm the connected environment before applying native settings');if(this.control.locks.has(base)||this.control.busy(base))throw Error('Runner is busy');}
 binding(base,model){const b=this.control.binding(base,model);if(!b)throw Error('Enable scoped runner controls before applying request or model settings');if(b.status==='recovery-required')throw Error('Reconcile the interrupted runner operation first');return b;}
 draft(base,model,id){const d=this.staging.status(base,model);if(!d||d.id!==id||d.phase!=='staged')throw Error('Native draft changed; stage and review again');return d;}
 identity(c,model){return hash({kind:c.kind,version:c.version??c.adapter?.version??null,model,models:c.models.map(m=>({id:m.id,metadata:m.metadata})),tags:c.native?.tags?.models?.map(m=>({name:m.name||m.model,digest:m.digest})),context:c.context,loaded:c.status?.loaded,catalog:this.registry.settings(c.kind,c)});}
 async validateDraft(p){if(!this.approved(p.base))throw Error('Environment approval changed');const d=this.draft(p.base,p.model,p.draftId);if(hash(d.native)!==p.draftHash)throw Error('Native draft changed');const c=await this.inspect(p.base);if(this.identity(c,p.model)!==p.identity)throw Error('Runner, model, context or catalog changed after review');return c;}
 async preview({base,model,draftId}){
  this.assertIdle(base);const d=this.draft(base,model,draftId),c=await this.inspect(base);
  if(!c.models.some(m=>m.id===model)||c.kind!==d.kind||hash(c.version??c.adapter?.version??null)!==hash(d.version))throw Error('Runner changed; evaluate and stage the draft again');
  const evaluated=this.registry.stageSettings(c.kind,d.native,c),mapping=this.registry.nativeSettings(c.kind),scopes=Object.keys(evaluated.native).filter(s=>Object.keys(evaluated.native[s]).length);
  if(!scopes.length&&Object.keys(evaluated.native).length===1&&evaluated.native.request)scopes.push('request');
  if(!scopes.length)throw Error('Select native settings to apply');
  if(scopes.includes('request')&&scopes.length>1||scopes.includes('model')&&scopes.length>1)throw Error('Apply request, model, and startup/environment scopes in separate drafts; no partial apply is performed');
  const p={token:crypto.randomUUID(),base,model,draftId:d.id,draftHash:hash(d.native),identity:this.identity(c,model),kind:c.kind,created:Date.now(),settings:evaluated.settings,warnings:[],catalogHash:hash(evaluated.catalog)};
  if(d.catalogHash!==p.catalogHash)throw Error('Catalog changed or draft predates apply support; evaluate and stage again');
  if(scopes[0]==='request'||scopes[0]==='model'){
   const b=this.binding(base,model);if(b.kind!==c.kind)throw Error('Re-authorize the changed runner');
   if(!mapping?.[scopes[0]])throw Error('This adapter has no '+scopes[0]+' settings apply mapping');
   const observation=await this.control.sync(b);if(!observation?.online)throw Error('Runner control state unavailable');if(observation.captured.busy>0)throw Error('Runner reports active requests');
   p.type=scopes[0];p.values=json(mapping[p.type](evaluated.native[p.type]));p.bindingId=b.id;p.bindingHash=hash(b);p.before=observation.captured;p.controlFingerprint=observation.fingerprint;
   const ctx=p.values.num_ctx??p.before.context,output=p.values.num_predict??b.overrides?.max_tokens;
   if(output!=null&&(!Number.isSafeInteger(ctx)||output>=ctx))throw Error('Reply budget must leave space in a known context');
   const resourceChanges=p.values.num_ctx?{context_tokens:p.values.num_ctx}:{};
   p.resourceChanges=resourceChanges;const warnings=await this.control.assessPlan(b,p.before,resourceChanges,{action:p.type==='model'?'reload':'apply'});p.warnings.push(...warnings);p.resourcePreflight=warnings.resourcePreflight||null;
   if(p.values.num_ctx!=null)this.control.checkContext(this.chats(base),p.values.num_ctx);
   if(p.type==='model'){
    if(mapping.modelProtocol!=='ollama-copy')throw Error('Native model apply protocol is unavailable');
    if(b.authority.optimization)throw Error('Restore the optimization-managed instance before creating a native model profile');
    p.alias='inferint-settings-'+crypto.randomUUID()+':latest';
    if(p.before.loaded!==true)throw Error('Load the selected model before changing model parameters');
    p.warnings.push('Creates a separate local model profile and switches Inferint to it. The source model is preserved; its cache is rebuilt.');
   }else p.warnings.push('Applies to future Inferint chat/coding/voice requests for this model. Other clients and server defaults are unchanged.');
  }else{
   if(!mapping?.profile)throw Error('This adapter has no managed startup apply mapping');
   p.type='profile';const preview=await this.runtime.previewNative({base,model,native:evaluated.native,assertCurrent:phase=>{if(!this.approved(p.base)||hash(this.draft(p.base,p.model,p.draftId).native)!==p.draftHash)throw Error('Native draft or approval changed');}});p.profileToken=preview.token;p.profileContext=preview.context;p.warnings.push(...preview.warnings);p.resourcePreflight=preview.resourcePreflight||null;
   p.launch=preview.launch;this.control.checkContext(this.chats(base),p.profileContext);
  }
  p.warnings.push('Native acceptance and behavior remain unverified unless a separate readback reports them.');
  this.plans.set(p.token,p);if(this.plans.size>64)this.plans.delete(this.plans.keys().next().value);
  return {token:p.token,type:p.type,target:{base,model,kind:c.kind},settings:p.settings,warnings:p.warnings,restart:p.type==='profile',launch:p.launch||null,alias:p.alias||null,expires:p.created+300000,applyAvailable:true};
 }
 chats(base){return this.store.state.chats.filter(c=>this.store.state.connections.find(x=>x.id===c.connectionId)?.base===base);}
 phase(job,phase){job.phase=phase;job.updated=new Date().toISOString();core.atomic(path.join(this.root,job.id+'.json'),job);this.store.audit('settings.native-'+phase,{id:job.id,base:job.base,model:job.model,type:job.type,settings:job.settings});this.onUpdate();}
 async apply(token){
  const p=this.plans.get(token);if(!p||Date.now()-p.created>300000)throw Error('Native apply preview expired');
  this.assertIdle(p.base);this.plans.delete(token);this.control.locks.add(p.base);
  const job={id:crypto.randomUUID(),base:p.base,model:p.model,kind:p.kind,type:p.type,bindingId:p.bindingId||null,alias:p.alias||null,settings:p.settings,created:new Date().toISOString(),phase:'reviewed'};let touched=false;
  try{
   await this.validateDraft(p);
   if(p.type==='profile'){
    this.control.checkContext(this.chats(p.base),p.profileContext);
    core.atomic(path.join(this.root,job.id+'.context.json'),{chats:this.chats(p.base),created:new Date().toISOString()});this.phase(job,'applying');
    const result=await this.runtime.transactions.apply(p.profileToken);job.transaction=result.transaction;this.phase(job,'applied');this.finishDraft(p,job);return {...result,nativeOperation:job.id,acceptance:'Managed configuration installed and startup checked; individual native effects may be unverified'};
   }
   const b=this.binding(p.base,p.model);if(hash(b)!==p.bindingHash)throw Error('Control authority or settings changed after review');const obs=await this.control.sync(b);if(!obs?.online||obs.fingerprint!==p.controlFingerprint||obs.captured.busy>0)throw Error('Runner state changed after review');
   await this.control.assessPlan(b,obs.captured,p.resourceChanges,{action:p.type==='model'?'reload':'apply',fresh:true,expectedEnvironmentFingerprint:p.resourcePreflight?.environmentFingerprint});
   if(p.values.num_ctx!=null)this.control.checkContext(this.chats(p.base),p.values.num_ctx);
   job.beforeBinding=structuredClone(b);job.before=p.before;core.atomic(path.join(this.root,job.id+'.context.json'),{chats:this.chats(p.base),created:new Date().toISOString()});
   this.phase(job,'applying');touched=true;
   if(p.type==='request'){
    if(Object.keys(p.values).length)b.nativeRequest={kind:p.kind,values:json(p.values),catalogHash:p.catalogHash,version:(await this.inspect(p.base)).version??null};else delete b.nativeRequest;
    this.store.save();
   }else{
    // Ollama parameters belong to a new native model profile, never a mutated source tag.
    const created=await this.request(p.base,'/api/create',{model:p.alias,from:this.control.targetModel(p.base,p.model),parameters:p.values,stream:false});
    if(created?.status!=='success')throw Error('Native model creation did not report success');
    await this.request(p.base,'/api/generate',{model:this.control.targetModel(p.base,p.model),keep_alive:0,stream:false});
    await this.request(p.base,'/api/generate',{model:p.alias,options:p.values,keep_alive:'10m',stream:false});
    const loaded=await this.inspect(p.base);if(loaded.kind!==p.kind||!loaded.native?.running?.models?.some(m=>(m.name||m.model)===p.alias))throw Error('Native model profile did not become loaded');
    b.authority.nativeSettingsModel={instanceId:p.alias,operation:job.id,parameters:p.values};this.store.save();
    await this.control.sync(b);
   }
   job.acceptance=p.type==='request'?'Configured for future requests; server acceptance unverified':'Native create/load completed; parameter effects unverified';this.phase(job,'applied');this.finishDraft(p,job);
   return {ok:true,nativeOperation:job.id,acceptance:job.acceptance,targetModel:this.control.targetModel(p.base,p.model)};
  }catch(error){
   job.error=error.message;
   if(touched&&job.beforeBinding){const b=this.store.state.runnerControls[job.bindingId];try{
    if(p.type==='model'){
     // A create timeout may leave an unused profile; never retry creation automatically.
     await this.request(p.base,'/api/generate',{model:p.alias,keep_alive:0,stream:false});
     await this.request(p.base,'/api/generate',{model:job.beforeBinding.authority.nativeSettingsModel?.instanceId||job.beforeBinding.authority.optimization?.instanceId||p.model,stream:false,keep_alive:'10m'});
    }
    this.store.state.runnerControls[job.bindingId]=job.beforeBinding;this.store.save();this.phase(job,'rolled-back');
   }catch(rollback){b.status='recovery-required';this.store.save();job.rollbackError=rollback.message;this.phase(job,'recovery-required');throw Error(error.message+'. Native apply needs recovery; inspect operation '+job.id);}}
   else this.phase(job,'rejected');throw error;
  }finally{this.control.locks.delete(p.base);this.onUpdate();}
 }
 finishDraft(p,job){const draft=this.staging.status(p.base,p.model);if(!draft||draft.id!==p.draftId)return;draft.phase='applied';draft.appliedOperation=job.id;draft.applyAvailable=false;core.atomic(this.staging.file(p.base,p.model),draft);}
 reconcile(){for(const name of fs.readdirSync(this.root).filter(n=>n.endsWith('.json')&&!n.endsWith('.context.json'))){const job=JSON.parse(fs.readFileSync(path.join(this.root,name),'utf8'));if(['applied','rolled-back','rejected','recovery-required'].includes(job.phase))continue;const b=this.store.state.runnerControls?.[job.bindingId];if(b){b.status='recovery-required';this.store.save();}this.phase(job,'recovery-required');}}
}
module.exports={NativeSettingsApply};
