'use strict';

module.exports=({valid,reading})=>{
 const sources=['https://peonist.ai/halogen/docs/api/','https://github.com/peonist-ai/halogen-flash-server/issues/199'];
 const settings=[['runner.version','API version','string',null,'runtime','version.api'],['runner.engine_version','Engine version','string',null,'runtime','version.engine'],['runner.version_match','API/engine versions match','boolean',null,'runtime','version.match'],['context.per_slot','Context per slot','integer','tokens','runtime','slot_ctx'],['cache.token_pool','Shared KV pool positions','integer','tokens','runtime','kv_pool_positions'],['runner.parallel','Request slots','integer',null,'runtime','slots'],['cache.type','KV cache type','string',null,'runtime','kv_cache'],['capability.vision','Vision enabled','boolean',null,'runtime','vision.enabled']].map(([id,label,type,unit,provenance,readSource])=>({id,label,type,unit,provenance,readSource,default:null,validRange:null,editable:false,restartScope:'not-editable',validationRule:'Typed read-only metadata; shared KV pool is not per-request context'}));
 return {id:'halogen',control:()=>require('../control/request-driver.cjs').create({kind:'halogen'}),nativeSettings:require('../native-settings-mappings.cjs').halogen,catalog:require('../../schemas/generated/halogen.json'),catalogs:[require('../../schemas/generated/halogen-environment.json')],priority:60,ports:[8731],probes:[{key:'native.halogenHealth',route:'/health',
   // SGLang can run inference on GET /health. Only llama-shaped services without its metadata qualify.
   when:d=>!!(d.props?.default_generation_settings||typeof d.props?.build_info==='string')&&![d.native.sgModel,d.native.sgLegacyModel].some(m=>typeof m?.is_generation==='boolean')}],
  detect:d=>{const h=d.native.halogenHealth;return typeof h?.version?.api==='string'&&h.version.api.length>0&&typeof h.version.engine==='string'&&h.version.engine.length>0&&['hgn','gguf'].includes(h.checkpoint_format)&&h.cache_counters==='/cache'&&Array.isArray(h.drafters_available)&&h.drafters_available.includes('serial')&&h.drafters_available.includes('mtp')&&typeof h.engine?.responds==='boolean';},
  fingerprint:'llama-shaped /props + /health API/engine versions, checkpoint format, cache path and drafters',version:d=>d.native.halogenHealth.version.api,versionSource:'/health.version.api',
  schema:{id:'halogen/read-only-v1',runner:'halogen',contractVersion:'harbor.runner-schema/2',revision:1,sources,settings},
  staging:{revision:1,scopes:['request','startup','environment','model'],sources:[...sources,'https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/configuration.md'],settings:[
   {scope:'environment',key:'HALOGEN_CTX',type:'string',source:'https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/configuration.md'},
   {scope:'environment',key:'HALOGEN_KV_POOL_POSITIONS',type:'string',source:'https://github.com/peonist-ai/halogen-flash-server/blob/8cc4b8e0a0ef4269f18f8a47dd1ed28aa0cf5b6c/docs/configuration.md'}]},
  project:n=>{const h=n.halogenHealth||{},loaded=h.engine?.responds===false?false:h.engine?.responds===true&&h.status==='ok'&&h.version?.match===true?true:null,context=loaded===true&&valid(h.slot_ctx,'integer')&&h.slot_ctx>0?h.slot_ctx:null;return {
   rows:settings.map(d=>reading(d,d.readSource.split('.').reduce((v,k)=>v?.[k],h),'GET /health.'+d.readSource)),
   models:typeof h.model==='string'&&h.model.length?[{id:h.model,loaded,context}]:[]};}};
};
