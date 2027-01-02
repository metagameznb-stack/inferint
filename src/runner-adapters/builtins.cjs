'use strict';

// Detection and read-only attachment only. Existing schemas and control drivers stay separate.
module.exports=({valid,reading,at,standardAttachment})=>{
 const native=require('../runner-native-contracts.cjs'),profiles=require('../runner-profile-mappings.cjs');
 const schema=kind=>require('../../schemas/runners/'+kind+'.json');
 const observed=(definition,root,prefix,overrides={})=>({rows:definition.settings.map(d=>reading(d,Object.hasOwn(overrides,d.id)?overrides[d.id]:at(root,d.readSource),prefix+' → '+d.readSource)),models:[]});
 return [
  {id:'strata',catalogs:[require('../../schemas/generated/strata.json'),require('../../schemas/generated/strata-config.json')],runtime:native.strata,profile:profiles.strata,priority:100,schema:schema('strata'),probes:[{key:'status',route:'/v1/status'},{key:'native.strataConfig',route:'/config',when:d=>d.status?.service==='strata'}],
   detect:d=>d.status?.service==='strata',fingerprint:'/v1/status.service=strata',
   version:d=>d.status?.engine,versionSource:'/v1/status.engine',
   project:(native,common)=>observed(schema('strata'),{status:common.status},'/v1/status',common.status?.loaded===false?{'context.active':null}:{}),
   attach:(list,d)=>standardAttachment(list,d,{modelContext:()=>d.status?.context?.native,context:()=>d.status?.context?.native})},
  {id:'llama.cpp',runtime:native.cpp,profile:profiles.cpp,priority:10,schema:schema('llama.cpp'),probes:[{key:'props',route:'/props'},{key:'slots',route:'/slots'}],
   detect:d=>!!(d.props?.default_generation_settings||d.props?.build_info),fingerprint:'/props generation/build fields',
   version:d=>d.props?.build_info,versionSource:'/props.build_info',
   project:(native,common)=>observed(schema('llama.cpp'),{properties:common.props},'/props'),
   attach:(list,d)=>standardAttachment(list,d,{modelContext:m=>m.meta?.n_ctx,loaded:true,context:()=>d.props?.default_generation_settings?.n_ctx})},
  {id:'ollama',catalogs:[require('../../schemas/generated/ollama.json'),require('../../schemas/generated/ollama-model.json'),require('../../schemas/generated/ollama-environment.json')],runtime:native.ollama,priority:80,schema:schema('ollama'),probes:[{key:'native.version',route:'/api/version'},{key:'native.tags',route:'/api/tags'},{key:'native.running',route:'/api/ps'}],
   detect:d=>typeof d.native.version?.version==='string'&&Array.isArray(d.native.tags?.models),fingerprint:'/api/version version + /api/tags models',
   version:d=>d.native.version?.version,versionSource:'/api/version',
   hydrate:async(d,optional)=>{d.native.shows=Object.create(null);await Promise.all((d.native.tags.models||[]).slice(0,8).map(async m=>{const id=m.name||m.model;d.native.shows[id]=await optional('/api/show',{model:id});}));},
   attach:(list,d)=>{
    const result=standardAttachment(list,d);
    for(const entry of result.models){
     entry.ollama=require('../inference/ollama-state.cjs').inventory(d.native,entry.id);
     if(entry.ollama.capabilities?.length)entry.supports_tools=entry.ollama.capabilities.includes('tools');
    }
    return result;
   },
   project:native=>{
    const rows=[],models=[],add=(id,value,source,scope)=>rows.push(reading(schema('ollama').settings.find(d=>d.id===id),value,source,scope));
    add('runner.version',native.version?.version,'GET /api/version.version');
    const running=Array.isArray(native.running?.models)?native.running.models:null;
    for(const m of native.tags?.models||[]){const id=m.name||m.model,loaded=running?.find(x=>(x.name||x.model)===id),show=native.shows?.[id]||{},scope={model:id},arch=show.details?.family||show.model_info?.['general.architecture'];
     add('model.loaded',running?!!loaded:null,'GET /api/ps.models membership',scope);add('context.active',loaded?.context_length,'GET /api/ps.models[].context_length',scope);add('memory.vram',loaded?.size_vram,'GET /api/ps.models[].size_vram',scope);add('memory.loaded',loaded?.size,'GET /api/ps.models[].size',scope);add('model.quantization',show.details?.quantization_level||m.details?.quantization_level,'POST /api/show.details.quantization_level (read-only)',scope);add('model.architecture',arch,'POST /api/show.details.family (read-only)',scope);add('context.model_limit',arch?show.model_info?.[arch+'.context_length']:null,'POST /api/show.model_info (model metadata)',scope);add('model.capabilities',show.capabilities??m.capabilities,'POST /api/show.capabilities',scope);add('model.parameters',show.parameters,'POST /api/show.parameters (configured, not active)',scope);
     models.push({id,loaded:running?!!loaded:null,context:valid(loaded?.context_length,'integer')?loaded.context_length:null});
    }
    return {rows,models};
   }},
  {id:'lmstudio',catalogs:[require('../../schemas/generated/lmstudio-model.json'),require('../../schemas/generated/lmstudio-load.json')],runtime:native.lmstudio,priority:90,schema:schema('lmstudio'),probes:[{key:'native.lmModels',route:'/api/v1/models'}],
   detect:d=>Array.isArray(d.native.lmModels?.models)&&d.native.lmModels.models.some(m=>typeof m.key==='string'&&typeof m.type==='string'&&Array.isArray(m.loaded_instances)),fingerprint:'/api/v1/models typed model/instance records',
   project:native=>{
    const rows=[],models=[],add=(id,value,source,scope)=>rows.push(reading(schema('lmstudio').settings.find(d=>d.id===id),value,source,scope));
    for(const m of native.lmModels?.models||[]){if(m.type!=='llm')continue;const instances=Array.isArray(m.loaded_instances)?m.loaded_instances:null;const scopes=instances?.length?instances:[null];for(const inst of scopes){
     if(typeof m.key!=='string'||!m.key.trim()||(instances?.length&&(typeof inst?.id!=='string'||!inst.id.trim())))throw Error('Invalid LM Studio model or instance identifier');
     const scope={model:m.key,instance:inst?.id||null},cfg=inst?.config||{};
     add('model.loaded',instances?!!inst:null,'GET /api/v1/models.loaded_instances',scope);
     for(const [id,key]of [['context.active','context_length'],['runner.parallel','parallel'],['compute.batch','eval_batch_size'],['compute.experts','num_experts'],['compute.flash_attention','flash_attention'],['cache.gpu_offload','offload_kv_cache_to_gpu']])add(id,cfg[key],'GET /api/v1/models.loaded_instances[].config.'+key,scope);
     add('model.quantization',m.quantization?.name,'GET /api/v1/models.quantization.name',scope);add('context.model_limit',m.max_context_length,'GET /api/v1/models.max_context_length (metadata)',scope);add('capability.vision',m.capabilities?.vision,'GET /api/v1/models.capabilities.vision',scope);add('capability.tools',m.capabilities?.trained_for_tool_use,'GET /api/v1/models.capabilities.trained_for_tool_use',scope);
     models.push({id:inst?.id||m.key,key:m.key,...(typeof m.capabilities?.trained_for_tool_use==="boolean"?{supports_tools:m.capabilities.trained_for_tool_use}:{}),loaded:instances?!!inst:null,context:valid(cfg.context_length,'integer')?cfg.context_length:null});
    }}
    return {rows,models};
   },
   attach:(list,d)=>{
    // A shared key can appear alongside its loaded instances in /v1/models.
    // Use native instance IDs for routing and retain the key for unloaded models.
    const native=d.adapter.models, seen=new Set();
    const entries=native.map(n=>{
     if(typeof n.id!=='string'||!n.id.trim()||seen.has(n.id))throw Error('Invalid or ambiguous LM Studio instance identifier');
     seen.add(n.id);
     return list.find(m=>m.id===n.id)||{id:n.id};
    });
    const result=standardAttachment(entries,d);
    result.models.forEach((m,i)=>{m.lmstudio={key:native[i].key,instance:m.loaded===true?m.id:null};});
    return result;
   }}
 ].map(adapter=>({...adapter,nativeSettings:require('../native-settings-mappings.cjs')[adapter.id],control:ctx=>ctx.native()[adapter.id],...(adapter.id==='llama.cpp'?{catalog:require('../../schemas/generated/llama.cpp.json')}:{ }),...(['llama.cpp','ollama','lmstudio','strata'].includes(adapter.id)?{deployment:()=>require('../deployment/adapters/'+adapter.id+'.cjs')}:{ }),staging:{revision:1,scopes:['request','startup','environment','model'],sources:adapter.schema.sources,rules:adapter.id==='lmstudio'?[{scope:'model',when:{key:'autoFit',equals:true},forbid:['contextLength','gpu','gpuStrictVramCap']},{scope:'model',lte:['speculativeDraftMinTokens','speculativeDraftMaxTokens']}]:[],settings:adapter.id==='strata'?require('../runner-setting-rules.cjs').strata:adapter.id==='lmstudio'?require('../runner-setting-rules.cjs').lmstudio:[]}}));
};
