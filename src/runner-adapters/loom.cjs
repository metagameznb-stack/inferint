'use strict';

// loom-serve adapter (hrx-loom, ROCm/IREE). Research-grounded:
// docs/plans/2026-12-28-inference-source-adapters.md (Phase 3).
//
// loom-serve serves SOURCE-DEFINED models and exposes:
//   - launch flags: --model=<card> --preset=<name> --device=<uri> --pool_backing=fixed|elastic
//     --memory_bytes=<size> --listen=<host:port> --heartbeat_ms=<n>
//   - /v1/status and /v1/models: {object:"list",data:[{id,context_length,loom:{registration,...}}]}
//   - NO /health (a /health probe would misjudge the server), and NO running-request gauge.
//
// Control is owned-process (detect flags from argv, stage, drain->restart->health-gate on
// /v1/status). Request-level settings reuse the OpenAI-compatible mapping (loom serves
// /v1/chat/completions).

module.exports=({valid,reading})=>{
 const sources=['https://github.com/ROCm/hrx-system','https://github.com/ROCm/hrx-loom-library'];
 const settings=[['context.model_limit','Served model context limit','integer','tokens','model-metadata','/v1/models.data[].context_length']].map(([id,label,type,unit,provenance,readSource])=>({id,label,type,unit,provenance,readSource,default:null,validRange:null,editable:false,restartScope:'not-editable',validationRule:'Typed read-only metadata; absent or invalid values remain unknown'}));
 // A loom model entry carries a `loom` block (registration/device/pool/kind).
 const models=n=>Array.isArray(n.loomModels?.data)?n.loomModels.data.filter(m=>m&&typeof m==='object'&&m.loom&&typeof m.loom==='object'&&typeof m.id==='string'&&m.id.length>0):[];
 const ctxOf=m=>valid(m.context_length,'integer')&&m.context_length>0?m.context_length:null;
 return {
  id:'loom',
  control:(context)=>require('../control/loom-driver.cjs').createDrivers(context).loom,
  nativeSettings:require('../native-settings-mappings.cjs')['openai-compatible'],
  priority:60,
  probes:[{key:'native.loomModels',route:'/v1/models'},{key:'native.loomStatus',route:'/v1/status'}],
  detect:d=>Array.isArray(d.native.loomModels?.data)&&d.native.loomModels.data.some(m=>m&&typeof m==='object'&&m.loom&&typeof m.loom==='object'),
  fingerprint:'/v1/models data[].loom block (registration/device/pool)',
  schema:{id:'loom/read-only-v1',runner:'loom',contractVersion:'harbor.runner-schema/2',revision:1,sources,settings},
  staging:{revision:1,scopes:['request','startup'],sources:['https://github.com/ROCm/hrx-system'],settings:[
   {scope:'startup',key:'--memory_bytes',type:'string',source:'loom-serve --memory_bytes (size token, e.g. 72gib)'},
   {scope:'startup',key:'--preset',type:'string',source:'loom-serve --preset (named model preset)'},
   {scope:'startup',key:'--pool_backing',type:'string',source:'loom-serve --pool_backing (fixed|elastic)'}]},
  project:n=>({rows:models(n).map(m=>reading(settings[0],m.context_length,'GET /v1/models.data[].context_length',{model:m.id})),
   models:models(n).map(m=>({id:m.id,loaded:m.loom?.registration==='ready',context:ctxOf(m),modelLimit:ctxOf(m)}))})
 };
};