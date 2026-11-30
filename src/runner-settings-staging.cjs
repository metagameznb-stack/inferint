'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const hash=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
function json(value,{catalog=false}={}){
 let nodes=0;
 // Keep documents inert: never merge native keys into application objects or execute them.
 function check(v,depth){if(++nodes>(catalog?150000:20000)||depth>(catalog?32:16))throw Error('Native settings document is too complex');if(v===null||typeof v==='string'||typeof v==='boolean')return;if(typeof v==='number'&&Number.isFinite(v))return;if(!v||typeof v!=='object'||!Array.isArray(v)&&![Object.prototype,null].includes(Object.getPrototypeOf(v)))throw Error('Native settings must contain JSON values');for(const child of Object.values(v))check(child,depth+1);}
 check(value,0);const text=JSON.stringify(value);if(Buffer.byteLength(text)>(catalog?2*1024*1024:256*1024))throw Error(catalog?'Native catalog exceeds 2 MiB':'Native settings document exceeds 256 KiB');return JSON.parse(text);
}
function schema(spec,connection){
 if(typeof spec==='function')spec=spec(connection);
 if(spec&&typeof spec.then==='function'){Promise.resolve(spec).catch(()=>{});throw Error('Adapter staging schema must be synchronous');}
 if(!spec||typeof spec.then==='function'||!Array.isArray(spec.scopes)||!spec.scopes.length||spec.scopes.some(s=>!['request','startup','environment','model'].includes(s))||!Array.isArray(spec.settings))throw Error('Invalid adapter staging schema');
 const result=json(spec,{catalog:true}),seen=new Set();if(result.settings.length>8000)throw Error('Native catalog exceeds setting count');
 for(const d of result.settings){const id=d.scope+':'+d.key;if(!result.scopes.includes(d.scope)||typeof d.key!=='string'||!d.key.length||seen.has(id)||!['integer','number','boolean','string','array','object','json'].includes(d.type))throw Error('Invalid native setting definition');seen.add(id);}
 return {...result,mode:'stage-only',additionalSettings:'unverified',applyAvailable:false};
}
function prepare(spec,proposal,connection){
 const catalog=schema(spec,connection),native=json(proposal);
 if(!native||typeof native!=='object'||Array.isArray(native))throw Error('Native settings must be grouped by scope');
 const settings=[],aliases=new Set();
 for(const [scope,values]of Object.entries(native)){
  if(!catalog.scopes.includes(scope))throw Error('Unsupported native settings scope: '+scope);
  if(!values||typeof values!=='object'||Array.isArray(values))throw Error('Native settings scope must be an object: '+scope);
  for(const [key,value]of Object.entries(values)){
   if(!key.length||key.length>256||/[\x00-\x1f]/.test(key))throw Error('Invalid native setting name');
   const d=catalog.settings.find(d=>d.scope===scope&&(d.key===key||d.cli?.aliases?.includes(key)));const canonical=scope+':'+(d?.key||key);if(aliases.has(canonical))throw Error('Conflicting aliases for native setting: '+key);aliases.add(canonical);
   if(scope==='environment'&&typeof value!=='string')throw Error('Environment settings must be strings: '+key);
   if(d){
    if(d.available===false)throw Error('Native setting is unsupported by this build: '+key);
    if(value===null){if(d.nullable!==true&&d.type!=='json')throw Error('Native setting cannot be null: '+key);}
    else if(d.type!=='json'&&(d.type==='integer'?!Number.isSafeInteger(value):d.type==='array'?!Array.isArray(value):d.type==='object'?typeof value!=='object'||Array.isArray(value):typeof value!==d.type))throw Error('Invalid '+d.type+' native setting: '+key);
    if(value!==null&&(typeof value==='number'&&(d.min!=null&&value<d.min||d.max!=null&&value>d.max)||d.options&&!d.options.includes(value)))throw Error('Native setting is outside the documented values: '+key);
    if(d.validation&&(value!==null||d.nullable!==true))require('./native-settings-validation.cjs').schema(value,d.validation,key);
   }
   settings.push({scope,key,support:d?'documented':'unverified',source:d?.source||null,validation:d?'Declared type and constraints checked; runtime support unverified':'Preserved for review; no adapter mapping for this setting'});
  }
 }
 require('./native-settings-validation.cjs').rules(catalog.rules,native);
 return {native,settings,catalog,mode:'stage-only',applyAvailable:false,feasibility:'unknown'};
}
class NativeSettingsStaging {
 constructor({store,inspect,registry=require('./runner-adapters.cjs'),now=Date.now}){Object.assign(this,{store,inspect,registry,now});this.snapshots=new Map();this.root=path.join(store.root,'native-settings-drafts');fs.mkdirSync(this.root,{recursive:true});}
 file(base,model){return path.join(this.root,hash({base,model})+'.json');}
 status(base,model){let draft=null;try{draft=JSON.parse(fs.readFileSync(this.file(base,model),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}return draft?{...draft,needsReevaluation:!this.snapshots.has(draft.snapshotId)||this.now()-draft.created>300000}:null;}
 async evaluate({base,model,native={}}){
  const connected=this.store.state.connections.find(c=>c.base===base);if(!connected||!connected.models.some(m=>m.id===model))throw Error('Choose a connected model');
  const observed=await this.inspect(base);if(observed.kind!==connected.kind||!observed.models.some(m=>m.id===model))throw Error('Runner or model changed; refresh the connection before staging');
  const proposal=this.registry.stageSettings(observed.kind,native,{...observed,model}),identity={base,model,kind:observed.kind,version:observed.version??observed.adapter?.version??null,catalog:hash(proposal.catalog)};
  const snapshot={id:crypto.randomUUID(),identity:hash(identity),target:identity,proposalHash:hash(proposal.native),at:this.now()};this.snapshots.set(snapshot.id,snapshot);if(this.snapshots.size>128)this.snapshots.delete(this.snapshots.keys().next().value);
  return {schema:'inferint.native-settings-evaluation/1',snapshotId:snapshot.id,target:identity,...proposal,draft:this.status(base,model)};
 }
 async stage({base,model,native,expectedSnapshotId}){
  const expected=this.snapshots.get(expectedSnapshotId);if(!expected||this.now()-expected.at>300000||expected.target.base!==base||expected.target.model!==model)throw Error('Evaluate native settings before staging; snapshot expired or target changed');
  if(expected.proposalHash!==hash(json(native)))throw Error('Native settings changed after evaluation; evaluate again');
  const evaluated=await this.evaluate({base,model,native}),current=this.snapshots.get(evaluated.snapshotId);
  if(current.identity!==expected.identity)throw Error('Runner version or adapter schema changed; evaluate again');
  if(!evaluated.settings.length&&!(Object.keys(evaluated.native).length===1&&evaluated.native.request&&Object.keys(evaluated.native.request).length===0))throw Error('Select at least one native setting');
  const draft={schema:'inferint.native-settings-draft/1',id:crypto.randomUUID(),base,model,kind:current.target.kind,version:current.target.version,catalogHash:current.target.catalog,snapshotId:current.id,created:this.now(),native:evaluated.native,settings:evaluated.settings,phase:'staged',applyAvailable:false,feasibility:'unknown'};
  require('./core.cjs').atomic(this.file(base,model),draft);
  // Values may include private native configuration. Only keys and provenance enter the activity log.
  this.store.audit('settings.native-staged',{id:draft.id,base,model,kind:draft.kind,settings:draft.settings});
  return draft;
 }
}
module.exports={json,schema,prepare,NativeSettingsStaging};
