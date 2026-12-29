"use strict";
// Passive, source-backed identities. Never identify by port or model name alone.
module.exports=({valid,reading,standardAttachment})=>{
 const make=(id,sources,settings,extra)=>({id,priority:110,control:()=>require('../control/request-driver.cjs').create({kind:id}),nativeSettings:require('../native-settings-mappings.cjs')[id],schema:{id:id+'/read-only-v1',runner:id,contractVersion:'harbor.runner-schema/2',revision:1,sources,settings},staging:{revision:1,scopes:['request','startup','environment','model'],settings:[],sources},...extra});
 const row=(id,label,type,readSource,unit=null)=>({id,label,type,readSource,unit,provenance:'runtime',editable:false});
 const tabbySource='https://github.com/theroyallab/tabbyAPI/blob/220bcaaa04cd3ac13a4fc06eff0e99016e5ecb38/endpoints/core/router.py',tabbyRows=[row('context.active','Loaded model context','integer','parameters.max_seq_len','tokens'),row('runner.parallel','Loaded batch capacity','integer','parameters.max_batch_size')];
 const koboldSource='https://github.com/LostRuins/koboldcpp/blob/69dedbeb1de423945b7f5f9a8330008bcf330aac/koboldcpp.py',koboldRows=[row('runner.version','KoboldCpp version','string','version'),row('context.configured','Configured context capacity','integer','value','tokens'),row('capability.vision','Advertised vision','boolean','vision')];
 const tgiSource='https://github.com/huggingface/text-generation-inference/blob/b4adbf2f6e2e721280bd0ea5f91d70f7d033f5ed/docs/openapi.json',tgiRows=[row('runner.version','TGI version','string','version'),row('context.configured','Request token ceiling','integer','max_total_tokens','tokens'),row('runner.parallel','Request admission limit','integer','max_concurrent_requests')];
 return [
  make('tabbyapi',[tabbySource],tabbyRows,{ports:[5000],catalogs:[require('../../schemas/generated/tabbyapi-model.json')],
   runtime:c=>({tokenizer:c.native?.tabbyModel?.id&&(!c.model||c.model===c.native.tabbyModel.id)?{routes:['/v1/token/encode','/v1/token/decode'],encodeSource:'TabbyAPI loaded-model token encoder; no generation',decodeSource:'TabbyAPI loaded-model token decoder',encode:async(request,text,{special=false}={})=>(await request('/v1/token/encode',{text,add_bos_token:false,encode_special_tokens:special})).tokens,decode:async(request,tokens)=>(await request('/v1/token/decode',{tokens,decode_special_tokens:true})).text}:null}),
   probes:[{key:'native.tabbyService',route:'/.well-known/serviceinfo'},{key:'native.tabbyModel',route:'/v1/model',when:d=>d.native.tabbyService?.software?.name==='TabbyAPI'},{key:'native.tabbyOptions',route:'/v1/model/load_options',when:d=>d.native.tabbyService?.software?.name==='TabbyAPI'}],
   detect:d=>d.native.tabbyService?.software?.name==='TabbyAPI'&&d.native.tabbyService.software.repository==='https://github.com/theroyallab/tabbyAPI'&&d.native.tabbyService.api?.openai?.relative_url==='/v1',
   fingerprint:'TabbyAPI software identity + repository + native API declaration',version:()=>null,versionSource:'Service discovery reports protocol version, not the application build',
   project:n=>({rows:tabbyRows.map(d=>reading(d,d.readSource.split('.').reduce((v,k)=>v?.[k],n.tabbyModel),'/v1/model.'+d.readSource)),models:typeof n.tabbyModel?.id==='string'?[{id:n.tabbyModel.id,loaded:true,context:valid(n.tabbyModel.parameters?.max_seq_len,'integer')&&n.tabbyModel.parameters.max_seq_len>0?n.tabbyModel.parameters.max_seq_len:null}]:[],nativeSettingsEvidence:{source:'/v1/model/load_options',requiresAdmin:true,groups:Array.isArray(n.tabbyOptions?.groups)?n.tabbyOptions.groups.slice(0,32):null}}),
   attach:(list,d)=>standardAttachment(list,d),
  }),
  make('koboldcpp',[koboldSource],koboldRows,{ports:[5001],catalog:require('../../schemas/generated/koboldcpp.json'),
   probes:[{key:'native.koboldVersion',route:'/api/extra/version'},{key:'native.koboldModel',route:'/api/v1/model',when:d=>d.native.koboldVersion?.result==='KoboldCpp'},{key:'native.koboldContext',route:'/api/extra/true_max_context_length',when:d=>d.native.koboldVersion?.result==='KoboldCpp'}],
   detect:d=>d.native.koboldVersion?.result==='KoboldCpp'&&typeof d.native.koboldVersion.version==='string'&&typeof d.native.koboldVersion.llm==='boolean'&&typeof d.native.koboldModel?.result==='string',
   fingerprint:'KoboldCpp native version/LLM flag + model metadata',version:d=>d.native.koboldVersion.version,versionSource:'/api/extra/version',
   project:n=>({rows:[reading(koboldRows[0],n.koboldVersion?.version,'/api/extra/version.version'),reading(koboldRows[1],n.koboldContext?.value,'/api/extra/true_max_context_length.value'),reading(koboldRows[2],n.koboldVersion?.vision,'/api/extra/version.vision')],models:typeof n.koboldModel?.result==='string'&&n.koboldVersion?.llm===true?[{id:n.koboldModel.result,loaded:null,context:null}]:[]}),
  }),
  make('tgi',[tgiSource],tgiRows,{ports:[8080],nativeModelList:true,catalog:require('../../schemas/generated/tgi-request.json'),
   probes:[{key:'native.tgiInfo',route:'/info'}],
   detect:d=>d.native.tgiInfo?.router==='text-generation-router'&&typeof d.native.tgiInfo.version==='string'&&typeof d.native.tgiInfo.model_id==='string'&&valid(d.native.tgiInfo.max_total_tokens,'integer')&&valid(d.native.tgiInfo.max_input_tokens,'integer'),
   fingerprint:'TGI router identity + versioned model and request-budget fields',version:d=>d.native.tgiInfo.version,versionSource:'/info.version',
   project:n=>({rows:tgiRows.map(d=>reading(d,n.tgiInfo?.[d.readSource],'/info.'+d.readSource)),models:n.tgiInfo?.model_id?[{id:n.tgiInfo.model_id,loaded:null,context:null}]:[]}),
   attach:(list,d)=>standardAttachment(list||[{id:d.native.tgiInfo.model_id}],d),
  }),
  ...[['mlx-lm','mlx-lm'],['lmdeploy','lmdeploy']].map(([id,file])=>make(id,[require('../../schemas/generated/'+file+'.json').source],[],{priority:0,probes:[],detect:()=>false,fingerprint:'Explicit managed-launch declaration only; no automatic native identity claim',catalog:require('../../schemas/generated/'+file+'.json')})),
 ];
};
