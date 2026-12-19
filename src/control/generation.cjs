"use strict";
const defs=require('../../schemas/control-settings.json'),base=['temperature','top_p'];const requiredSamplers={temperature:'temperature',top_p:'top_p',top_k:'top_k',min_p:'min_p',repeat_penalty:'penalties',repeat_last_n:'penalties',presence_penalty:'penalties',frequency_penalty:'penalties'};function samplerCompatibility(order){if(!Array.isArray(order))return {};return Object.fromEntries(Object.entries(requiredSamplers).filter(([,required])=>!order.includes(required)).map(([id,required])=>[id,{status:'unsupported',reason:'Runner-reported sampler chain does not include '+required+'.'}]));}
function decorate(def,captured={},kind,changes={}){if(!defs.some(d=>d.id===def.id))return null;const out={...def};if(base.includes(def.id))return out;const contract=require('../runner-adapters.cjs').runtime({kind,version:captured.version});const cpp=contract.sampling.includes(def.id);out.available=def.id==='max_tokens'||cpp;out.compatibility={status:out.available?'supported':'unmapped',reason:out.available?(def.id==='max_tokens'?'Inferint reply budget, sent as OpenAI max_tokens.':'Validated adapter request parameter; global server defaults remain separate.'):'This runner adapter has no validated mapping for this sampling field.'};const slots=changes.parallel??captured.values?.parallel,context=contract.contextSemantics==='total'&&(changes.context_tokens!==undefined||changes.parallel!==undefined)?(Number.isInteger(changes.context_tokens??captured.values?.context_tokens)&&Number.isInteger(slots)?Math.floor((changes.context_tokens??captured.values.context_tokens)/slots):null):changes.context_tokens??captured.context;if(def.id==='max_tokens'){out.available=Number.isSafeInteger(context)&&context>1;out.max=out.available?context-1:def.max;out.rangeSource='Active or staged context minus at least one input token; actual prompt fit is checked before inference';out.limitStatus='context-bound';out.suggestedValue=out.available?Math.min(4096,Math.floor(context/4)):null;if(!out.available)out.compatibility={status:'unknown',reason:'Active context must be known before selecting an explicit output limit.'};}if(def.id==='top_k'&&Number.isSafeInteger(captured.vocabSize)&&captured.vocabSize>0){out.max=captured.vocabSize;out.rangeSource='Observed model vocabulary size';out.limitStatus='model-bound';}if(def.id==='repeat_last_n'&&Number.isSafeInteger(context)){out.max=context;out.rangeSource='Active or staged context tokens';out.limitStatus='context-bound';}return out;}
// Resolve once at dispatch so the wire body and the explanation agree.
function requestPlan(connection, generation = {}) {
  const contract = require('../runner-adapters.cjs').runtime(connection);
  const model = connection.models?.find(m => m.id === connection.model);
  const vocab = model?.metadata?.n_vocab;
  const chain = connection.kind === 'llama.cpp'
    ? samplerCompatibility(connection.props?.default_generation_settings?.params?.samplers)
    : {};
  const params = {}, omitted = [];
  for (const def of defs) {
    const id = def.id;
    // The caller reserves the reply budget separately, after measuring the prompt.
    if (id === 'max_tokens' || !Object.hasOwn(generation, id) || generation[id] == null) continue;
    const value = generation[id];
    const reason = chain[id]?.reason || (!contract.sampling.includes(id)
      ? 'No validated mapping for this server and version.' : null);
    if (reason) {
      omitted.push({id, reason});
      continue;
    }
    const max = id === 'top_k' && Number.isSafeInteger(vocab) && vocab > 0 ? vocab :
      id === 'repeat_last_n' && Number.isSafeInteger(connection.context) && connection.context > 0
        ? connection.context : def.max;
    if (!Number.isFinite(value) || (def.type === 'integer' && !Number.isSafeInteger(value)) ||
        value < def.min || value > max)
      throw Error(def.label+' is outside the allowed range ('+def.min+' to '+max+').');
    params[id] = value;
  }
  return {params, omitted};
}
function requestParams(connection, generation) {
  return requestPlan(connection, generation).params;
}
module.exports={defs,decorate,requestPlan,requestParams,samplerCompatibility};
