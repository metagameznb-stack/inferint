'use strict';

module.exports=({valid,reading})=>{
 const sources=['https://github.com/vllm-project/vllm/blob/b976fff86af82c559b19aa676f52ea193eb0c188/vllm/entrypoints/serve/engine/protocol.py','https://github.com/vllm-project/vllm/blob/b976fff86af82c559b19aa676f52ea193eb0c188/vllm/entrypoints/openai/models/serving.py','https://github.com/vllm-project/vllm/blob/b976fff86af82c559b19aa676f52ea193eb0c188/vllm/entrypoints/serve/instrumentator/basic.py'];
 const settings=[['runner.version','Server version','string',null,'runtime','/version.version'],['context.model_limit','Served model context limit','integer','tokens','model-metadata','/v1/models.data[].max_model_len']].map(([id,label,type,unit,provenance,readSource])=>({id,label,type,unit,provenance,readSource,default:null,validRange:null,editable:false,restartScope:'not-editable',validationRule:'Typed read-only metadata; absent or invalid values remain unknown'}));
 const models=n=>Array.isArray(n.vllmModels?.data)?n.vllmModels.data.filter(m=>m?.owned_by==='vllm'&&typeof m.id==='string'&&m.id.length>0):[];
 return {id:'vllm',catalogs:[require('../../schemas/generated/vllm.json'),require('../../schemas/generated/vllm-environment.json'),require('../../schemas/generated/vllm-request.json')],control:()=>require('../control/request-driver.cjs').create({kind:'vllm'}),nativeSettings:require('../native-settings-mappings.cjs').vllm,priority:60,probes:[{key:'native.vllmModels',route:'/v1/models'},{key:'native.vllmVersion',route:'/version'},{key:'native.vllmConfig',route:'/server_info',query:{config_format:'json'},when:d=>typeof d.native.vllmVersion?.version==='string'&&models(d.native).length>0}],
  detect:d=>typeof d.native.vllmVersion?.version==='string'&&d.native.vllmVersion.version.length>0&&models(d.native).some(m=>typeof m.root==='string'&&m.root.length>0),
  fingerprint:'/version.version + /v1/models owned_by=vllm and model root',version:d=>d.native.vllmVersion.version,versionSource:'/version.version',
  schema:{id:'vllm/read-only-v1',runner:'vllm',contractVersion:'harbor.runner-schema/2',revision:1,sources,settings},
  staging:{revision:1,scopes:['request','startup','environment','model'],sources:['https://docs.vllm.ai/en/stable/configuration/engine_args/'],rules:[{scope:'request',atMostOne:['json_schema','regex','ebnf']},{scope:'request.structured_outputs',atMostOne:['json','regex','grammar']}],settings:[...require('../runner-setting-rules.cjs').sampling('vllm'),
   {scope:'startup',key:'--tensor-parallel-size',type:'integer',min:1,source:'https://docs.vllm.ai/en/stable/configuration/engine_args/'},
   {scope:'startup',key:'--gpu-memory-utilization',type:'number',min:0,max:1,nullable:true,validation:{exclusiveMinimum:0},source:'https://docs.vllm.ai/en/stable/configuration/engine_args/'}]},
  project:n=>({rows:[reading(settings[0],n.vllmVersion?.version,'GET /version.version'),...models(n).map(m=>reading(settings[1],m.max_model_len,'GET /v1/models.data[].max_model_len',{model:m.id}))],
   // Listing also works in vLLM's render-only frontend; it does not prove a loaded engine.
   models:models(n).map(m=>({id:m.id,loaded:null,context:null,modelLimit:valid(m.max_model_len,'integer')&&m.max_model_len>0?m.max_model_len:null}))})};
};
