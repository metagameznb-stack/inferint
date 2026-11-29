"use strict";
// Reviewed native profile mappings. Defaults remain inferred, never observations.
const defs={
 strata:[
  {id:'model.context_tokens',label:'Context tokens',type:'integer',flags:['--max-context'],min:512,max:262144,default:null,resource:'KV memory scales approximately with context. More than 262144 requires additional RoPE configuration and is outside this editor.'},
  {id:'runner.parallel',label:'Concurrent request slots',type:'integer',configKey:'parallel',min:1,max:8,default:1,resource:'Each extra slot needs its own KV/session buffers; total memory cannot be estimated without runner measurements.'},
  {id:'model.kv_format',label:'KV cache format',type:'enum',flags:['--kv'],options:['int8','k8v4','q4_0'],default:'int8',resource:'K8V4 uses about 77% and Q4 about 55% of INT8 KV cell storage. Other model/buffer memory is unchanged.'}
 ],
 'llama.cpp':[
  {id:'model.context_tokens',label:'Total context capacity',type:'integer',flags:['--ctx-size','-c'],min:0,max:1048576,default:0,resource:'0 requests the model default. Shared context may be divided across parallel slots; total KV bytes are model dependent.'},
  {id:'runner.parallel',label:'Concurrent request slots',type:'integer',flags:['--parallel','-np'],min:1,max:64,default:null,resource:'Explicit slot count. Automatic slot selection is preserved when no override is submitted.'},
  {id:'runner.threads',label:'CPU generation threads',type:'integer',flags:['--threads','-t'],min:1,max:256,default:null,resource:'More threads can contend with the desktop or other model services.'},
  {id:'model.kv_key_type',label:'KV key format',type:'enum',flags:['--cache-type-k','-ctk'],options:['f16','q8_0','q4_0'],default:null,resource:'Lower precision reduces KV memory and may reduce long-context quality. Backend support varies.'},
  {id:'model.kv_value_type',label:'KV value format',type:'enum',flags:['--cache-type-v','-ctv'],options:['f16','q8_0','q4_0'],default:null,resource:'Quantized values can require compatible flash attention/backend support.'},
  {id:'model.flash_attention',label:'Flash attention',type:'enum',flags:['--flash-attn','-fa'],options:['on','off','auto'],default:null,resource:'Backend support and memory use vary; unsupported combinations must fail verification and roll back.'}
 ]};
function reported(d,kind,c){if(!c)return null;if(d.id==='model.context_tokens'){if(kind==='strata'&&Number.isInteger(c.context))return {value:c.context,path:'/v1/status.context.native'};if(kind==='llama.cpp'){const n=c.props?.total_slots?c.props?.default_generation_settings?.n_ctx*c.props.total_slots:null;const explicit=c.props?.n_ctx??c.props?.context_size;if(Number.isInteger(explicit))return {value:explicit,path:'/props.n_ctx (total context)'};if(Number.isInteger(n))return {value:n,path:'/props.default_generation_settings.n_ctx × total_slots'};}}
 if(d.id==='runner.parallel'){const n=kind==='strata'?c.status?.concurrency?.serving:c.props?.total_slots??c.slots?.length;if(Number.isInteger(n))return {value:n,path:kind==='strata'?'/v1/status.concurrency.serving':'/props.total_slots or /slots.length'};}return null;}

module.exports={cpp:{settings:defs['llama.cpp'],matches:p=>/llama[-_]?server/i.test(require('node:path').basename(p.command||'')),reported:(d,c)=>reported(d,'llama.cpp',c)},strata:{settings:defs.strata,matches:(_p,c)=>c?.kind==='strata',configFile:p=>require('./runner-settings.cjs').configPath(p),validateConfig:config=>{if(!config||!Array.isArray(config.args))throw Error('Strata config must contain an args array.');},reported:(d,c)=>reported(d,'strata',c)}};

module.exports.cpp.resources=function(profile,{values,declared,definitions}){const S=require('./runner-settings.cjs');
      values.kv_format = values.kv_key_type && values.kv_key_type === values.kv_value_type ? values.kv_key_type : null;
      const gpu = S.readFlag(profile.args || [], ['--gpu-layers', '--n-gpu-layers', '-ngl']).value;
      values.gpu_layer_mode = gpu === 'all' ? 'all' : gpu !== null ? 'custom' : null; values.gpu_layers = gpu !== null && Number.isFinite(Number(gpu)) ? Number(gpu) : null;
      declared.gpu_layer_mode = values.gpu_layer_mode; declared.gpu_layers = values.gpu_layers;
      for (const [key, flags] of [['batch_size', ['--batch-size','-b']], ['ubatch_size', ['--ubatch-size','-ub']], ['threads_batch', ['--threads-batch','-tb']]]) {
        const raw = S.readFlag(profile.args || [], flags).value;
        if (raw !== null) declared[key] = Number(raw);
        definitions.push({...require('../schemas/performance-settings.json').find(d => d.id === key), available: true});
      }
      const offload = (profile.args || []).filter(arg => ['--kv-offload','-kvo','--no-kv-offload','-nkvo'].includes(arg)).at(-1);
      if (offload) declared.kv_gpu_offload = ['--kv-offload','-kvo'].includes(offload);
      const flash = S.readFlag(profile.args || [], ['--flash-attn','-fa']).value;
      if (flash === 'on' || flash === 'off') declared.flash_attention = flash === 'on';
      if (declared.kv_key_type && declared.kv_key_type === declared.kv_value_type) declared.kv_format = declared.kv_key_type;
      definitions.push({id:'gpu_layer_mode',type:'enum',options:['custom','all','auto'],available:true,scope:'reload'}, {id:'gpu_layers',type:'integer',min:0,max:256,available:true,scope:'reload'}, {id:'kv_gpu_offload',type:'boolean',available:true,scope:'reload'}, {id:'flash_attention',type:'boolean',available:true,scope:'reload'}, {id:'kv_format',type:'enum',options:['f16','q8_0','q4_0'],available:true,scope:'reload'});
};
module.exports.strata.modelFromConfig=config=>require('./runner-settings.cjs').readFlag(config?.args||[],['--native','--model','-m']).value;
