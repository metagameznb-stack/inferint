"use strict";
// Reviewed exceptions to source-generated declarations. Keep validators inert and
// distinguish a documented boundary from installed-build behavioral evidence.
function sampling(kind){const revision=kind==='vllm'?'09cfb1a6033f453bbb666fe01eb94127b5965b32':'21ef22b439ad573d7c0ead8cd38dc6b8bfdcb179',source=kind==='vllm'?'https://github.com/vllm-project/vllm/blob/'+revision+'/vllm/sampling_params.py':'https://github.com/sgl-project/sglang/blob/'+revision+'/python/sglang/srt/sampling/sampling_params.py';return [
 {scope:'request',key:'temperature',type:'number',min:0,nullable:true,source},
 {scope:'request',key:'top_p',type:'number',max:1,nullable:true,validation:{exclusiveMinimum:0},source},
 {scope:'request',key:'min_p',type:'number',min:0,max:1,nullable:true,source},
 {scope:'request',key:'top_k',type:'integer',nullable:true,validation:{anyOf:[{const:-1},{type:'integer',minimum:kind==='vllm'?0:1}]},source},
 {scope:'request',key:'frequency_penalty',type:'number',min:-2,max:2,nullable:true,source},
 {scope:'request',key:'presence_penalty',type:'number',min:-2,max:2,nullable:true,source},
 ];}
const strataSampling={type:'object',properties:{temperature:{type:'number',minimum:0},top_p:{type:'number',exclusiveMinimum:0,maximum:1},top_k:{type:'integer',minimum:1,maximum:64},min_p:{type:'number',minimum:0,maximum:1}}};
const lmstudioGpu={type:'object',properties:{ratio:{anyOf:[{type:'number',minimum:0,maximum:1},{enum:['max','off']}]},numCpuExpertLayersRatio:{anyOf:[{type:'number',minimum:0,maximum:1},{enum:['max','off']}]},mainGpu:{type:'integer',minimum:0},splitStrategy:{enum:['evenly','favorMainGpu']}}};
module.exports={sampling,strata:[{scope:'startup',key:'sampling',type:'object',validation:strataSampling,source:'https://github.com/Niko1221/Strata/blob/8db8753d55850a1e36cf61db19faf8f08fa90f30/terminal/serve/runconfig.py'}],lmstudio:[{scope:'model',key:'gpu',type:'object',validation:lmstudioGpu,source:'https://github.com/lmstudio-ai/lmstudio-js/blob/b4c6e98fd0de673e391d19db1083ddb02852bc10/packages/lms-shared-types/src/llm/LLMLoadModelConfig.ts'}]};
