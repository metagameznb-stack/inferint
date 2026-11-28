'use strict';
// Canonical export/import stays inside the capability runtime, which owns its key.
const fs=require('node:fs'),path=require('node:path'),IO=require('./io.cjs');
const KEYS=['vision.selected','vision.imports','speech.selected','speech.imports','speech.voices'];
function capture(runtime,{spaceIds=[],includeKnowledge=false}={}){
 if(includeKnowledge)spaceIds=runtime.db.prepare('SELECT id FROM memory_spaces').all().map(s=>s.id);
 if(!Array.isArray(spaceIds)||spaceIds.length>100)throw Error('Invalid deployment Memory Space selection');
 const preferences=runtime.db.prepare('SELECT feature,enabled,provider FROM preferences').all(),settings={};for(const key of KEYS){const row=runtime.db.prepare('SELECT value FROM meta WHERE key=?').get(key);if(row)settings[key]=JSON.parse(row.value);}
 const spaces=spaceIds.map(id=>{runtime.queue.requireKey();const space=runtime.memory.space(id);return {id,name:space.name,description:space.description,sources:runtime.db.prepare('SELECT id FROM memory_sources WHERE space_id=?').all(id).map(row=>runtime.memory.source(id,row.id)).filter(s=>!s.supersededBy).map(s=>({title:s.title,text:s.text,provenance:s.provenance,sha256:s.sha256}))};});
 return {schema:'inferint.deployment-runtime/1',preferences,settings,spaces,web:runtime.web?.settings?.()||null};
}
function restore(runtime,value,installationId,revision=IO.hash(value)){
 if(value?.schema!=='inferint.deployment-runtime/1'||!Array.isArray(value.preferences)||!Array.isArray(value.spaces))throw Error('Invalid portable capability settings');
 const applied=installationId+':'+revision,old=runtime.db.prepare('SELECT value FROM meta WHERE key=?').get('deployment.applied');if(old?.value===applied)return {alreadyApplied:true};
 {
  for(const p of value.preferences){const current=runtime.preference(p.feature);if(!current)throw Error('Unknown deployed feature');runtime.configure({feature:p.feature,enabled:!!p.enabled,provider:p.provider,expectedRevision:runtime.revision(p.feature)});}
  for(const [key,setting]of Object.entries(value.settings||{})){if(!KEYS.includes(key))throw Error('Unknown deployed runtime setting');runtime.db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?)').run(key,JSON.stringify(setting));}
  const memoryPref=runtime.preference('memory');if(value.spaces.length&&!memoryPref.enabled)runtime.configure({feature:'memory',enabled:true,provider:'memory.local',expectedRevision:runtime.revision('memory')});
  try{for(const space of value.spaces){const id=IO.uuid(installationId,space.id);if(!runtime.db.prepare('SELECT 1 FROM memory_spaces WHERE id=?').get(id)){const body={name:space.name,description:space.description,created:new Date().toISOString(),ownerId:'local-owner',audienceId:'private',localOnly:true};runtime.transaction(()=>runtime.db.prepare('INSERT INTO memory_spaces VALUES(?,1,?)').run(id,runtime.memory.seal(body,'space:'+id)));}for(const source of space.sources){if(IO.hash(source.text)!==source.sha256)throw Error('Knowledge hash mismatch');runtime.memory.importText({spaceId:id,expectedRevision:runtime.memory.space(id).revision,title:source.title,text:source.text,provenance:source.provenance});}}}finally{if(value.spaces.length&&!memoryPref.enabled)runtime.configure({feature:'memory',enabled:false,provider:memoryPref.provider,expectedRevision:runtime.revision('memory')});}
  if(value.web&&runtime.web){const settings={...value.web};delete settings.braveConfigured;delete settings.revision;delete settings.braveKey;runtime.web.configure({...settings,expectedRevision:runtime.web.settings().revision});}
  runtime.db.prepare('INSERT OR REPLACE INTO meta VALUES(?,?)').run('deployment.applied',applied);
 }return {applied:true,spaces:value.spaces.length};
}
function captureAsset(runtime,options){const bytes=Buffer.from(JSON.stringify(capture(runtime,options)));if(bytes.length>25*1024**2)throw Error('Selected portable knowledge exceeds the 25 MiB canonical export budget');const upload=runtime.assets.begin({ownerId:'deployment-export',audienceId:'local-owner',mime:'application/json',sourceRef:'deployment',bytes:bytes.length});try{for(let at=0,sequence=0;at<bytes.length;at+=32768)runtime.assets.write({id:upload.id,sequence:sequence++,data:bytes.subarray(at,at+32768).toString('base64')});return runtime.assets.publish(upload.id);}catch(e){runtime.assets.abort(upload.id);throw e;}}
async function restoreFile(runtime,{installationId}){if(typeof installationId!=='string'||!/^[a-f0-9-]{36}$/.test(installationId))throw Error('Invalid installation identity');const result=restore(runtime,await IO.json(path.join(runtime.root,'../deployment-runtime.json'),25*1024**2),installationId);await runtime.vision?.load();await runtime.speech?.load();return result;}
async function bootstrap({store,controls}){
 const deployment=store.state.deployment;if(!deployment?.pendingRuntime)return;
 await controls.client.call('deploymentRestore',{installationId:deployment.installationId});deployment.pendingRuntime=false;store.save();await controls.refresh();
}
module.exports={capture,restore,bootstrap,captureAsset,restoreFile};
