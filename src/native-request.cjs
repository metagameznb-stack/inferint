"use strict";
const crypto=require('node:crypto');
// Compile only the native request options previously approved for this model.
// Model, history, tools, streaming and reply budgets remain host-owned fields.
function compile(connection,generation,body){
 const configured=generation.nativeSettings;if(!configured)return {route:'/v1/chat/completions',body};
 if(configured.kind!==connection.kind||configured.version!=null&&JSON.stringify(connection.version)!==JSON.stringify(configured.version))throw Error('Native request settings need review for this runner version');
 const registry=require('./runner-adapters.cjs'),mapping=registry.nativeSettings(connection.kind);
 if(!mapping?.request)throw Error('Native request adapter unavailable');
 const values=mapping.request(configured.values);
 for(const key of ['min_tokens','min_new_tokens'])if(values[key]!=null&&values[key]>body.max_tokens)throw Error('Native minimum output exceeds the reviewed reply budget');
 if(mapping.transport!=='ollama')return {route:'/v1/chat/completions',body:{...body,...values}};
 const names=new Map();for(const m of body.messages)for(const t of m.tool_calls||[])names.set(t.id,t.function.name);
 const messages=body.messages.map(m=>{
  const out={role:m.role,content:m.content||''};
  if(Array.isArray(m.content)){
   out.content='';out.images=[];for(const part of m.content){if(part.type==='text')out.content+=part.text;else if(part.type==='image_url'){const match=/^data:image\/(?:png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(part.image_url?.url||'');if(!match)throw Error('Native Ollama chat requires inline image data');out.images.push(match[1]);}else throw Error('Unsupported native Ollama message content');}
  }
  if(m.tool_calls)out.tool_calls=m.tool_calls.map(t=>({function:{name:t.function.name,arguments:JSON.parse(t.function.arguments||'{}')}}));
  if(m.role==='tool'){if(!names.has(m.tool_call_id))throw Error('Native Ollama tool result has no matching call');out.tool_name=names.get(m.tool_call_id);}
  return out;
 });
 return {route:'/api/chat',format:'ollama',body:{model:body.model,messages,stream:true,options:{...require('./control/generation.cjs').requestParams(connection,generation),...values,num_predict:body.max_tokens},...(body.tools?{tools:body.tools}:{}),...(body.reasoning_effort?{think:body.reasoning_effort}:{})}};
}
function normalizer(){let nextTool=0;return frame=>{
 if(frame.error)throw Error(typeof frame.error==='string'?frame.error:frame.error.message||'Native Ollama error');
 const m=frame.message||{},delta={content:m.content||'',reasoning_content:m.thinking||''};
 if(m.tool_calls?.length)delta.tool_calls=m.tool_calls.map(t=>({index:nextTool++,id:t.id||crypto.randomUUID(),type:'function',function:{name:t.function.name,arguments:typeof t.function.arguments==='string'?t.function.arguments:JSON.stringify(t.function.arguments||{})}}));
 return {choices:[{delta}],...(frame.done?{usage:{prompt_tokens:frame.prompt_eval_count,completion_tokens:frame.eval_count,total_tokens:(frame.prompt_eval_count||0)+(frame.eval_count||0)}}:{})};
};}
module.exports={compile,normalizer};
