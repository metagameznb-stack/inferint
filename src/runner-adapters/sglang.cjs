'use strict';

module.exports=({valid,reading})=>{
 const sources=['https://github.com/sgl-project/sglang/blob/b2ce7f8811bc40fd0d67000030c22edbbe0f2a37/python/sglang/srt/entrypoints/http_server.py','https://github.com/sgl-project/sglang/blob/b2ce7f8811bc40fd0d67000030c22edbbe0f2a37/python/sglang/srt/entrypoints/server_utils.py'];
 const settings=[['runner.version','Server version','string',null,'runtime','server.version'],['context.configured','Configured context limit','integer','tokens','configuration','server.context_length'],['cache.token_pool','Shared token pool','integer','tokens','runtime','server.max_total_num_tokens'],['capability.generation','Generation model','boolean',null,'model-metadata','model.is_generation'],['model.architectures','Model architectures','array',null,'model-metadata','model.architectures'],['capability.vision','Image understanding','boolean',null,'model-metadata','model.has_image_understanding']].map(([id,label,type,unit,provenance,readSource])=>({id,label,type,unit,provenance,readSource,default:null,validRange:null,editable:false,restartScope:'not-editable',validationRule:'Typed read-only metadata; configured limits and shared pools are not active per-request context'}));
 const modelShape=m=>typeof m?.model_path==='string'&&m.model_path.length>0&&typeof m.is_generation==='boolean';
 const serverShape=s=>typeof s?.version==='string'&&s.version.length>0&&Array.isArray(s.internal_states)&&valid(s.max_total_num_tokens,'integer');
 const select=n=>{const model=modelShape(n.sgModel)?n.sgModel:n.sgLegacyModel,server=serverShape(n.sgServer)?n.sgServer:n.sgLegacyServer;return {model,server,modelRoute:model===n.sgModel?'/model_info':'/get_model_info',serverRoute:server===n.sgServer?'/server_info':'/get_server_info'};};
 return {id:'sglang',control:()=>require('../control/request-driver.cjs').create(),nativeSettings:require('../native-settings-mappings.cjs').sglang,priority:60,ports:[30000],probes:[{key:'native.sgModel',route:'/model_info'},{key:'native.sgLegacyModel',route:'/get_model_info'},{key:'native.sgServer',route:'/server_info'},{key:'native.sgLegacyServer',route:'/get_server_info'}],
  detect:d=>{const {model,server}=select(d.native);return modelShape(model)&&serverShape(server)&&(!server.model_path||server.model_path===model.model_path);},
  fingerprint:'SGLang model identity/is_generation + versioned scheduler internal_states/token pool',version:d=>select(d.native).server.version,versionSource:'/server_info.version (or /get_server_info.version)',
  schema:{id:'sglang/read-only-v1',runner:'sglang',contractVersion:'harbor.runner-schema/2',revision:1,sources,settings},
  staging:{revision:1,scopes:['request','startup','environment','model'],sources,settings:[
   {scope:'startup',key:'--context-length',type:'json',min:1,nullable:true,source:'https://github.com/sgl-project/sglang/blob/b2ce7f8811bc40fd0d67000030c22edbbe0f2a37/python/sglang/srt/arg_groups/fields/model.py'},
   {scope:'startup',key:'--mem-fraction-static',type:'number',min:0,max:1,nullable:true,source:'https://github.com/sgl-project/sglang/blob/b2ce7f8811bc40fd0d67000030c22edbbe0f2a37/python/sglang/srt/arg_groups/fields/schedule.py'}]},
  project:n=>{const {model,server,modelRoute,serverRoute}=select(n),id=model?.served_model_name||model?.model_path,values=[server?.version,server?.context_length,server?.max_total_num_tokens,model?.is_generation,model?.architectures,model?.has_image_understanding];return {
   rows:settings.map((d,i)=>reading(d,values[i],'GET '+(d.readSource.startsWith('model.')?modelRoute:serverRoute)+'.'+d.readSource.split('.').slice(1).join('.'),d.readSource.startsWith('model.')?{model:id}:{})),
   // Neither the startup configuration nor the shared scheduler pool proves active model context.
   models:typeof id==='string'&&id.length?[{id,loaded:null,context:null}]:[]};}};
};
