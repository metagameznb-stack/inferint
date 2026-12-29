'use strict';
const fs=require('node:fs'),path=require('node:path');
const DEFAULT_PORTS=Object.freeze([8080,8000,1234,5000,11434,3000,8082]);

function valid(value,type){if(value==null)return false;if(type==='integer')return Number.isSafeInteger(value)&&value>=0;if(type==='array')return Array.isArray(value);return typeof value===type;}
function reading(def,value,source,scope={}){if(def.unit==='tokens'&&value===0)value=null;return {id:def.id,label:def.label,type:def.type,unit:def.unit,value:valid(value,def.type)?value:null,provenance:valid(value,def.type)?def.provenance:'unknown',source,...scope};}
function at(o,p){return p.split('.').reduce((v,k)=>v?.[k],o);}
function standardAttachment(list,found,{filter=()=>true,modelContext=()=>null,loaded=null,context=()=>null}={}){
 if(!Array.isArray(list))throw Error('Endpoint does not expose a compatible model list.');
 const models=list.filter(filter).map(m=>{const exact=found.adapter.models.filter(n=>n.id===m.id),byKey=found.adapter.models.filter(n=>n.key===m.id),observed=exact.length===1?exact[0]:byKey.length===1?byKey[0]:null;const advertised=require('./inference/model-metadata.cjs').metadata(m);return {id:m.id,...(typeof observed?.supports_tools==="boolean"?{supports_tools:observed.supports_tools}:{}),metadata:m.meta??null,...(Object.keys(advertised).length?{advertised}:{}),context:observed?.context??modelContext(m)??null,loaded:observed?.loaded??loaded};});
 return {models,context:models.find(m=>m.loaded===true&&m.context!=null)?.context??context()??null};
}
const helpers={valid,reading,at,standardAttachment};
function route(value,query){if(typeof value!=='string'||!/^\/[A-Za-z0-9_./-]+$/.test(value)||value.startsWith('//')||value.split('/').includes('..'))throw Error('Adapter probes require a relative API route');if(query!==undefined){if(!query||typeof query!=='object'||Array.isArray(query)||Object.keys(query).length>8)throw Error('Invalid adapter query');for(const [k,v]of Object.entries(query))if(!/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(k)||typeof v!=='string'||v.length>256||/[\x00-\x1f]/.test(v))throw Error('Invalid adapter query parameter');return value+'?'+new URLSearchParams(query);}return value;}
function createRegistry(packages=[]){
 const definitions=new Map(),CATALOG={};
 function register(definition){
  if(!definition||typeof definition.id!=='string'||!/^[a-z][a-z0-9.-]{0,63}$/.test(definition.id)||definition.id==='openai-compatible'||typeof definition.detect!=='function'||!Array.isArray(definition.probes))throw Error('Invalid detection adapter');
  if(definitions.has(definition.id))throw Error('Duplicate detection adapter: '+definition.id);
  const priority=definition.priority??50;if(!Number.isSafeInteger(priority)||priority<0||priority>1000)throw Error('Invalid detection priority');
  const ports=definition.ports??[];if(!Array.isArray(ports)||ports.length>16||ports.some(p=>!Number.isSafeInteger(p)||p<1||p>65535))throw Error('Invalid adapter discovery ports');
  for(const method of ['project','attach','hydrate','version','runtime','control'])if(definition[method]!==undefined&&typeof definition[method]!=='function')throw Error('Invalid adapter '+method);
  if(definition.catalogs!==undefined&&(!Array.isArray(definition.catalogs)||!definition.catalogs.length||definition.catalogs.length>32))throw Error('Use one to 32 upstream catalogs');const catalogs=[...(definition.catalog?[definition.catalog]:[]),...(definition.catalogs||[])].map(c=>require('./runner-settings-import.cjs').validate(c));if(catalogs.length>32||catalogs.some(c=>c.runner!==definition.id))throw Error('Imported catalog runner mismatch or count exceeds limit');const catalog=catalogs[0]||null;
  if(definition.profile){const p=definition.profile;if(!p||typeof p!=='object'||!Array.isArray(p.settings)||['matches','configFile','validateConfig','reported','resources','modelFromConfig'].some(k=>p[k]!==undefined&&typeof p[k]!=='function'))throw Error('Invalid native profile mapping');}
  if(definition.deployment!==undefined&&typeof definition.deployment!=='function'&&(!definition.deployment||typeof definition.deployment!=='object'))throw Error('Invalid deployment adapter');
  if(definition.nativeSettings){const n=definition.nativeSettings;if(typeof n!=='object'||Array.isArray(n)||['request','profile','model'].some(k=>n[k]!==undefined&&typeof n[k]!=='function')||n.transport!==undefined&&!['openai','ollama'].includes(n.transport))throw Error('Invalid native settings apply adapter');}
  if(definition.staging!==undefined&&typeof definition.staging!=='function')require('./runner-settings-staging.cjs').schema(definition.staging);
  const probes=definition.probes.map(p=>{if(!p||typeof p.key!=='string'||!/^(?:native\.)?[a-z][A-Za-z0-9]*$/.test(p.key)||p.key.split('.').some(k=>['constructor','prototype','__proto__'].includes(k))||['kind','adapter','native'].includes(p.key))throw Error('Invalid adapter probe key');if(p.when!==undefined&&typeof p.when!=='function')throw Error('Invalid adapter probe condition');route(p.route,p.query);return {key:p.key,route:route(p.route),...(p.query?{query:p.query}:{}),...(p.when?{when:p.when}:{})};});
  const claimed=new Map([...definitions.values()].flatMap(d=>d.probes.map(p=>[p.key,route(p.route,p.query)])));for(const p of probes){if(claimed.has(p.key)&&claimed.get(p.key)!==route(p.route,p.query))throw Error('Conflicting adapter probe key');claimed.set(p.key,route(p.route,p.query));}
  const entry={...definition,...(catalog?{catalog,catalogs,staging:definition.staging??{revision:1,scopes:[...new Set(catalogs.flatMap(c=>c.settings.map(s=>s.scope)))],settings:[],sources:catalogs.map(c=>c.source)}}:{}),priority,probes,ports:[...ports]};definitions.set(entry.id,entry);if(entry.schema)CATALOG[entry.id]=entry.schema;
  return ()=>{if(definitions.get(entry.id)===entry){definitions.delete(entry.id);delete CATALOG[entry.id];}};
 }
 for(const packageValue of packages){const entries=typeof packageValue==='function'?packageValue(helpers):packageValue;for(const entry of Array.isArray(entries)?entries:[entries])register(entry);}
 function project(kind,native,common={}){
  const definition=definitions.get(kind);if(!definition)return {schemaId:null,rows:[],models:[],...(kind==='openai-compatible'?{staging:settings(kind,common)}:{})};
  const projection=definition.project?.(native,common)??{rows:[],models:[]},schema=definition.schema;
  if(!Array.isArray(projection.rows)||!Array.isArray(projection.models))throw Error('Invalid adapter observation projection');
  return {schemaId:schema?.id??null,...(schema?{contractVersion:schema.contractVersion,sources:schema.sources}:{}),...projection,mode:'read-only',...(definition.staging?{staging:settings(kind,common)}:{})};
 }
 async function probe(request,modelList){
  const diagnostics=[],data={status:null,props:null,slots:null,native:{version:null,tags:null,running:null,lmModels:null}};
  async function optional(api,body,query){api=route(api,query);try{return await request(api,body);}catch(e){diagnostics.push({route:api,outcome:'unavailable',reason:String(e.message).slice(0,160)});return null;}}
  const requests=new Map(),probes=[...definitions.values()].flatMap(d=>d.probes);
  if(Array.isArray(modelList?.data))requests.set('/v1/models',Promise.resolve(modelList));
  const assign=(p,value)=>{if(p.key.startsWith('native.'))data.native[p.key.slice(7)]=value;else data[p.key]=value;};
  for(const p of probes)assign(p,null);
  const run=items=>Promise.all(items.map(async p=>{const key=route(p.route,p.query);if(!requests.has(key))requests.set(key,optional(p.route,undefined,p.query));assign(p,await requests.get(key));}));
  await run(probes.filter(p=>!p.when));
  // Conditions see passive first-stage metadata; they cannot trigger inference to establish identity.
  const conditional=probes.filter(p=>p.when).filter(p=>{try{const result=p.when(data);if(result&&typeof result.then==='function'){Promise.resolve(result).catch(()=>{});throw Error('Probe condition must be synchronous');}return result===true;}catch{diagnostics.push({route:p.route,outcome:'unavailable',reason:'Adapter probe condition was invalid'});return false;}});
  await run(conditional);
  const candidates=[];for(const definition of definitions.values()){try{const match=definition.detect(data);if(match&&typeof match.then==='function'){Promise.resolve(match).catch(()=>{});throw Error('Detection must be synchronous');}if(match===true)candidates.push(definition);}catch{diagnostics.push({adapter:definition.id,outcome:'unavailable',reason:'Adapter identity response was invalid'});}}
  candidates.sort((a,b)=>b.priority-a.priority);const ambiguous=candidates.length>1&&candidates[0].priority===candidates[1].priority,selected=ambiguous?null:candidates[0];
  if(ambiguous)diagnostics.push({outcome:'unavailable',reason:'Ambiguous native adapter identity'});
  const kind=selected?.id||'openai-compatible';if(selected?.hydrate)await selected.hydrate(data,optional);
  const projection=project(kind,data.native,data);
  return {kind,...data,adapter:{...projection,fingerprint:selected?.fingerprint||'Only OpenAI-compatible model list verified',diagnostics,version:selected?.version?selected.version(data):null,versionSource:selected?.versionSource||'Native API does not report application version'}};
 }
 function attach(list,found){
  const definition=definitions.get(found.kind),result=definition?.attach?definition.attach(list,found):standardAttachment(list,found);
  if(!result||!Array.isArray(result.models)||!Object.hasOwn(result,'context'))throw Error('Invalid adapter model attachment');return result;
 }
 async function inspect(request){
  let list,error;try{list=await request('/v1/models');}catch(e){error=e;}
  if(!Array.isArray(list?.data)&&(/\bHTTP (?:401|403)\b/.test(error?.message||'')||![...definitions.values()].some(d=>d.nativeModelList===true)))throw error||Error('Endpoint does not expose a compatible model list.');
  const found=await probe(request,list),definition=definitions.get(found.kind);
  if(!Array.isArray(list?.data)&&(definition?.nativeModelList!==true||/\bHTTP (?:401|403)\b/.test(error?.message||'')))throw error||Error('Endpoint does not expose a compatible model list.');
  return {...found,...attach(Array.isArray(list?.data)?list.data:null,found)};
 }
 function ports(){return [...new Set([...DEFAULT_PORTS,...[...definitions.values()].flatMap(d=>d.ports)])];}
 function settings(kind,connection){
  const d=definitions.get(kind),staging=require('./runner-settings-staging.cjs');if(!d?.staging&&kind!=='openai-compatible')return null;
  const base=d?.staging||{revision:1,scopes:['request','startup','environment','model'],settings:[]};const spec=staging.schema(base,connection);
  if(connection?.model){const shipped=new Set([...(d?.catalogs||(d?.catalog?[d.catalog]:[]))].flatMap(c=>c.settings.map(s=>s.scope+':'+s.key)));const p=Object.hasOwn(connection.discoveredSettings||{},connection.model)?connection.discoveredSettings[connection.model]:[];for(const def of p||[])if(!shipped.has(def.scope+':'+def.key)&&!spec.settings.some(s=>s.scope===def.scope&&s.key===def.key))spec.settings.push({...def,source:def.source||'Researched generated adapter; runtime effect unverified'});const active=Object.hasOwn(connection.compatibilityProfiles||{},connection.model)?connection.compatibilityProfiles[connection.model]:null;if(active&&active.expiresAt>Date.now())for(const def of require('./inference/definitions.cjs').validate(active.definition).settings||[])if(!shipped.has(def.scope+':'+def.key)&&!spec.settings.some(s=>s.scope===def.scope&&s.key===def.key))spec.settings.push({...def,source:'Researched generated adapter; runtime effect unverified'});}
  if(nativeSettings(kind)?.profile&&!spec.settings.some(s=>s.scope==='startup'&&s.key==='$argv'))spec.settings.push({scope:'startup',key:'$argv',type:'array',validation:{items:{type:'string'},minItems:1,maxItems:200},source:'Inferint reviewed owned-launch argument contract'});
  if(!d?.catalog)return spec;
  const catalogs=(d.catalogs||[d.catalog]).map(c=>require('./runner-settings-import.cjs').validate(c));
  const overrides=new Set(spec.settings.map(s=>s.scope+':'+s.key)),merged=new Map();
  for(const catalog of catalogs)for(const def of catalog.settings){const key=def.scope+':'+def.key;if(overrides.has(key))continue;const previous=merged.get(key);if(previous){const semantic=x=>JSON.stringify(Object.fromEntries(Object.entries(x).filter(([k])=>!['source','imported'].includes(k)).sort(([a],[b])=>a<b?-1:a>b?1:0)));if(semantic(previous)!==semantic(def))throw Error('Conflicting upstream setting requires an explicit override: '+key);}else merged.set(key,def);}
  const sources=catalogs.map(c=>({source:c.source,revision:c.revision,sha256:c.sha256,format:c.format,pointer:c.pointer}));
  return staging.schema({...spec,scopes:[...new Set([...spec.scopes,...[...merged.values()].map(s=>s.scope)])],settings:[...merged.values(),...spec.settings],upstream:sources[0],upstreams:sources},connection);
 }
 function stageSettings(kind,native,connection){const spec=settings(kind,connection);if(!spec)throw Error('No native settings staging adapter for this runner');return require('./runner-settings-staging.cjs').prepare(spec,native,connection);}
 function runtime(connection={},scope={}){
  const model=scope.model??connection.model,common={contextSemantics:'per-model',slots:1,sampling:['temperature','top_p'],kvFormats:['f16'],modelLimit:connection.models?.find(m=>m.id===model)?.metadata?.n_ctx_train??null,tokenizer:null,slotRequest:null,nativeSlotProtocol:null,modelAliases:[],targetModel:model,kvControl:false,toolTemplateMeasurement:false,toolOverheadUnmeasured:false};
  const value=definitions.get(connection.kind)?.runtime?.(connection,{...scope,model})||{};
  if(value&&typeof value.then==='function'){Promise.resolve(value).catch(()=>{});throw Error('Adapter runtime contract must be synchronous');}
  if(typeof value!=='object'||Array.isArray(value))throw Error('Invalid adapter runtime contract');
  const result={...common,...value};if(!Number.isSafeInteger(result.modelLimit)||result.modelLimit<1)result.modelLimit=null;if(!Number.isSafeInteger(result.slots)||result.slots<1)result.slots=1;
  if(!['total','per-model'].includes(result.contextSemantics)||!Array.isArray(result.sampling)||result.sampling.some(k=>typeof k!=='string')||!Array.isArray(result.kvFormats)||result.kvFormats.some(k=>typeof k!=='string'))throw Error('Invalid adapter runtime facts');
  if(result.tokenizer){for(const method of ['encode','decode','measure'])if(result.tokenizer[method]!==undefined&&typeof result.tokenizer[method]!=='function')throw Error('Invalid adapter tokenizer');if(!Array.isArray(result.tokenizer.routes))throw Error('Declare tokenizer routes');result.tokenizer.routes.forEach(r=>route(r));}
  if(result.slotRequest&&(!/^[a-z][a-z0-9_]{0,63}$/.test(result.slotRequest.field)||!/^[a-z][a-z0-9_]{0,63}$/.test(result.slotRequest.cacheField)||result.slotRequest.field===result.slotRequest.cacheField||[result.slotRequest.field,result.slotRequest.cacheField].some(k=>['model','messages','stream','tools','max_tokens','constructor','prototype'].includes(k))))throw Error('Invalid adapter native slot fields');
  return result;
 }
 function controls(context){const result={'openai-compatible':require('./control/request-driver.cjs').create({kind:'openai-compatible'})};for(const d of definitions.values())if(d.control){const value=d.control(context);if(value&&typeof value.then==='function'){Promise.resolve(value).catch(()=>{});throw Error('Native control factory must be synchronous');}if(!value||!Array.isArray(value.defs)||!Array.isArray(value.actions)||typeof value.scope!=='string'||!['authorize','read','execute','verify','restore'].every(k=>typeof value[k]==='function'))throw Error('Invalid native control adapter');result[d.id]=value;}return result;}
 function nativeSettings(kind){return definitions.get(kind)?.nativeSettings||(kind==='openai-compatible'?require('./native-settings-mappings.cjs')['openai-compatible']:null);}
 function deployment(kind){const hook=definitions.get(kind)?.deployment;if(!hook)return null;return typeof hook==='function'?hook():hook;}
 function profile(kind){return definitions.get(kind)?.profile||null;}
 function profileKind(p,c){const matches=[...definitions.values()].filter(d=>d.profile?.matches?.(p,c)===true);matches.sort((a,b)=>b.priority-a.priority);return matches.length&&(!matches[1]||matches[0].priority!==matches[1].priority)?matches[0].id:'unknown';}
 function profileDefinitions(){return Object.fromEntries([...definitions.values()].filter(d=>d.profile).map(d=>[d.id,d.profile.settings]));}
 return {CATALOG,register,project,probe,attach,inspect,ports,settings,stageSettings,nativeSettings,deployment,runtime,controls,profile,profileKind,profileDefinitions};
}
function loadRegistry(directory=path.join(__dirname,'runner-adapters')){
 // These modules are shipped application code, not downloaded plugins or endpoint-provided code.
 const packages=fs.readdirSync(directory).filter(name=>/^[a-z0-9][a-z0-9.-]*\.cjs$/.test(name)).sort().map(name=>require(path.join(directory,name)));
 return createRegistry(packages);
}
module.exports={...helpers,createRegistry,loadRegistry,...loadRegistry()};
