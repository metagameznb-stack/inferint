'use strict';
const crypto=require('node:crypto'),{performance}=require('node:perf_hooks');
const {current,hash}=require('./journal.cjs');
const count=n=>Number.isSafeInteger(n)&&n>=0?n:null;
function failureCode(error,signal){
 const causes=[error,signal?.reason];
 if(causes.some(e=>e?.code==='OUTPUT_LOOP'))return 'output_loop';
 if(causes.some(e=>e?.name==='TimeoutError'||e?.code==='EXECUTION_TIMEOUT'))return 'timeout';
 if(signal?.aborted)return 'cancelled';
 const message=String(error?.message||'');
 return /out of memory|\bOOM\b/i.test(message)?'out_of_memory':/timeout|timed out/i.test(message)?'timeout':/context.*(?:full|exceed|limit)/i.test(message)?'context_limit':/HTTP\s+[45]\d\d/.test(message)?'http_error':'request_failed';
}
function observedComplete(complete) {
  return async function(connection,key,messages,options={}) {
    const active=current();if(!active)return complete(connection,key,messages,options);
    const requestId=crypto.randomUUID(),start=performance.now(),identity=connection.diagnosticIdentity || {},configuration={model:connection.model,engine:connection.kind,version:connection.version || null,context:connection.context || null,generation:options.generation || {},maxTokens:options.maxTokens ?? 2048,reasoningEffort:options.reasoningEffort || null};
    const context={...active.context,...identity,requestId,model:connection.model,engine:connection.kind,version:connection.version || null,configurationHash:hash(configuration)};
    const begin=active.journal.append('model.request.started',{messageCount:messages.length,toolCount:options.tools?.length || 0,inputBytes:Buffer.byteLength(JSON.stringify(messages)),configuration},{context});
    let first=null,streamBytes=0;
    try {
      const result=await complete(connection,key,messages,{...options,onDelta:delta=>{if(delta.text||delta.reasoning||delta.tool_calls?.length)first??=performance.now();streamBytes+=Buffer.byteLength(JSON.stringify(delta));options.onDelta?.(delta);}});
      active.journal.append('model.request.completed',{requestId,startEvidenceId:begin?.id || null,wallMs:performance.now()-start,ttftMs:first==null?null:first-start,streamBytes,
        promptTokens:count(result.usage?.prompt_tokens),completionTokens:count(result.usage?.completion_tokens),tokenCountSource:result.usage?'server-usage':'unknown',
        toolCallCount:result.tool_calls?.length || 0,timings:result.timings || null,success:true},{context});return result;
    } catch(error) {active.journal.append('model.request.failed',{requestId,startEvidenceId:begin?.id || null,wallMs:performance.now()-start,ttftMs:first==null?null:first-start,streamBytes,success:false,code:failureCode(error,options.signal)},{context});throw error;}
  };
}
module.exports={observedComplete};
