'use strict';
const fs=require('node:fs'),path=require('node:path');
const DEFAULT_PORTS=Object.freeze([8080,8000,1234,5000,11434,3000,8082]);

function valid(value,type){if(value==null)return false;if(type==='integer')return Number.isSafeInteger(value)&&value>=0;if(type==='array')return Array.isArray(value);return typeof value===type;}
function reading(def,value,source,scope={}){if(def.unit==='tokens'&&value===0)value=null;return {id:def.id,label:def.label,type:def.type,unit:def.unit,value:valid(value,def.type)?value:null,provenance:valid(value,def.type)?def.provenance:'unknown',source,...scope};}
function at(o,p){return p.split('.').reduce((v,k)=>v?.[k],o);}
function standardAttachment(list,found,{filter=()=>true,modelContext=()=>null,loaded=null,context=()=>null}={}){
 if(!Array.isArray(list))throw Error('Endpoint does not expose a compatible model list.');
 const models=list.filter(filter).map(m=>{const exact=found.adapter.models.filter(n=>n.id===m.id),byKey=found.adapter.models.filter(n=>n.key===m.id),observed=exact.length===1?exact[0]:byKey.length===1?byKey[0]:null;return {id:m.id,metadata:m.meta??null,context:observed?.context??modelContext(m)??null,loaded:observed?.loaded??loaded};});
 return {models,context:models.find(m=>m.loaded===true&&m.context!=null)?.context??context()??null};
}
const helpers={valid,reading,at,standardAttachment};
function route(value){if(typeof value!=='string'||!/^\/[A-Za-z0-9_./-]+$/.test(value)||value.startsWith('//')||value.split('/').includes('..'))throw Error('Adapter probes require a relative API route');return value;}
function createRegistry(packages=[]){
 const definitions=new Map(),CATALOG={};
 function register(definition){
  if(!definition||typeof definition.id!=='string'||!/^[a-z][a-z0-9.-]{0,63}$/.test(definition.id)||definition.id==='openai-compatible'||typeof definition.detect!=='function'||!Array.isArray(definition.probes))throw Error('Invalid detection adapter');
  if(definitions.has(definition.id))throw Error('Duplicate detection adapter: '+definition.id);
  const priority=definition.priority??50;if(!Number.isSafeInteger(priority)||priority<0||priority>1000)throw Error('Invalid detection priority');
  const ports=definition.ports??[];if(!Array.isArray(ports)||ports.length>16||ports.some(p=>!Number.isSafeInteger(p)||p<1||p>65535))throw Error('Invalid adapter discovery ports');
  for(const method of ['project','attach','hydrate','version'])if(definition[method]!==undefined&&typeof definition[method]!=='function')throw Error('Invalid adapter '+method);
  if(definition.deployment!==undefined&&typeof definition.deployment!=='function'&&(!definition.deployment||typeof definition.deployment!=='object'))throw Error('Invalid deployment adapter');
  if(definition.staging!==undefined&&typeof definition.staging!=='function')require('./runner-settings-staging.cjs').schema(definition.staging);
  const probes=definition.probes.map(p=>{if(!p||typeof p.key!=='string'||!/^(?:native\.)?[a-z][A-Za-z0-9]*$/.test(p.key)||p.key.split('.').some(k=>['constructor','prototype','__proto__'].includes(k))||['kind','adapter','native'].includes(p.key))throw Error('Invalid adapter probe key');if(p.when!==undefined&&typeof p.when!=='function')throw Error('Invalid adapter probe condition');return {key:p.key,route:route(p.route),...(p.when?{when:p.when}:{})};});
  const claimed=new Map([...definitions.values()].flatMap(d=>d.probes.map(p=>[p.key,p.route])));for(const p of probes){if(claimed.has(p.key)&&claimed.get(p.key)!==p.route)throw Error('Conflicting adapter probe key');claimed.set(p.key,p.route);}
  const entry={...definition,priority,probes,ports:[...ports]};definitions.set(entry.id,entry);if(entry.schema)CATALOG[entry.id]=entry.schema;
  return ()=>{if(definitions.get(entry.id)===entry){definitions.delete(entry.id);delete CATALOG[entry.id];}};
 }
 for(const packageValue of packages){const entries=typeof packageValue==='function'?packageValue(helpers):packageValue;for(const entry of Array.isArray(entries)?entries:[entries])register(entry);}
 function project(kind,native,common={}){
  const definition=definitions.get(kind);if(!definition)return {schemaId:null,rows:[],models:[]};
  const projection=definition.project?.(native,common)??{rows:[],models:[]},schema=definition.schema;
  if(!Array.isArray(projection.rows)||!Array.isArray(projection.models))throw Error('Invalid adapter observation projection');
  return {schemaId:schema?.id??null,...(schema?{contractVersion:schema.contractVersion,sources:schema.sources}:{}),...projection,mode:'read-only',...(definition.staging?{staging:settings(kind,common)}:{})};
 }
 async function probe(request,modelList){
  const diagnostics=[],data={status:null,props:null,slots:null,native:{version:null,tags:null,running:null,lmModels:null}};
  async function optional(api,body){route(api);try{return await request(api,body);}catch(e){diagnostics.push({route:api,outcome:'unavailable',reason:String(e.message).slice(0,160)});return null;}}
  const requests=new Map(),probes=[...definitions.values()].flatMap(d=>d.probes);
  if(Array.isArray(modelList?.data))requests.set('/v1/models',Promise.resolve(modelList));
  const assign=(p,value)=>{if(p.key.startsWith('native.'))data.native[p.key.slice(7)]=value;else data[p.key]=value;};
  for(const p of probes)assign(p,null);
  const run=items=>Promise.all(items.map(async p=>{if(!requests.has(p.route))requests.set(p.route,optional(p.route));assign(p,await requests.get(p.route));}));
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
 function settings(kind,connection){const spec=definitions.get(kind)?.staging;return spec?require('./runner-settings-staging.cjs').schema(spec,connection):null;}
 function stageSettings(kind,native,connection){const spec=definitions.get(kind)?.staging;if(!spec)throw Error('No native settings staging adapter for this runner');return require('./runner-settings-staging.cjs').prepare(spec,native,connection);}
 function deployment(kind){const hook=definitions.get(kind)?.deployment;if(!hook)return null;return typeof hook==='function'?hook():hook;}
 return {CATALOG,register,project,probe,attach,inspect,ports,settings,stageSettings,deployment};
}
function loadRegistry(directory=path.join(__dirname,'runner-adapters')){
 // These modules are shipped application code, not downloaded plugins or endpoint-provided code.
 const packages=fs.readdirSync(directory).filter(name=>/^[a-z0-9][a-z0-9.-]*\.cjs$/.test(name)).sort().map(name=>require(path.join(directory,name)));
 return createRegistry(packages);
}
module.exports={...helpers,createRegistry,loadRegistry,...loadRegistry()};
