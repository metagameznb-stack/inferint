'use strict';
/* Chat-native image generation (UA-I01 stage 2.4): cap_image_generate tool
   results render as an inline image card. The persisted message stays small
   (artifact id only); pixels are fetched from the artifact registry when the
   card is displayed and cached per artifact for the session. UMD so the pure
   parsing logic is testable in Node; DOM parts run in the renderer only.
   Artifact metadata is untrusted: everything is set with textContent, never
   innerHTML; the image src is a constructed data URL from registry bytes. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.InferintSpriteResult=api;})(globalThis,function(){
'use strict';
const IMAGE_TOOL='cap_image_generate';
const isToolMessage=m=>!!m&&m.role==='tool'&&m.toolName===IMAGE_TOOL;
const parse=content=>{try{const v=JSON.parse(content);return v&&typeof v==='object'&&!Array.isArray(v)?v:null;}catch{return null;}};
const cache=new Map(); // artifactId -> shared promise, including during chat redraws
/* Pure: one cap_image_generate tool result -> one display descriptor. */
function summarize(m){
  const v=parse(m&&m.content)||{};
  if(v.error)return{kind:'error',message:String(v.error).slice(0,300)};
  if(!v.artifactId)return{kind:'note',message:String(v.message||'Image generation produced no artifact.').slice(0,300)};
  return{kind:'image',artifactId:String(v.artifactId),name:String(v.name||'Generated image').slice(0,120),width:v.width||null,height:v.height||null,backend:String(v.imageBackend||'').slice(0,32),message:String(v.message||'').slice(0,300)};
}
const el=(doc,tag,text,className)=>{const n=doc.createElement(tag);if(text!==undefined&&text!==null)n.textContent=text;if(className)n.className=className;return n;};
function bytesToDataUrl(bytes,mime){
  const view=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  let binary='';
  const chunk=0x8000;
  for(let i=0;i<view.length;i+=chunk)binary+=String.fromCharCode.apply(null,view.subarray(i,i+chunk));
  return 'data:'+(mime||'application/octet-stream')+';base64,'+btoa(binary);
}
function fetchImage(artifactId,call){
  if(cache.has(artifactId))return cache.get(artifactId);
  const request=Promise.resolve().then(()=>call('artifact-bytes',{id:artifactId}))
    .then(result=>({status:'ready',dataUrl:bytesToDataUrl(result.bytes,result.mime)}))
    .catch(error=>{
      cache.delete(artifactId);
      return {status:'error',error:String(error&&error.message||error).slice(0,200)};
    });
  cache.set(artifactId,request);
  return request;
}
/* Inline image card for one cap_image_generate tool result. */
function card(m,{call,notice,doc:docOption}){
  const doc=docOption||(typeof document!=='undefined'?document:null);
  if(!doc)return null;
  const s=summarize(m);
  const n=el(doc,'article',null,'message sprite-result');n.dataset.messageId=m.id;
  n.append(el(doc,'div','GENERATED IMAGE','role'));
  if(s.message)n.append(el(doc,'p',s.message,'muted'));
  if(s.kind==='image'){
    const img=el(doc,'img');img.alt=s.name;img.className='sprite-result-image';
    n.append(img);
    fetchImage(s.artifactId,call).then(entry=>{
      if(entry.status==='ready')img.src=entry.dataUrl;
      else if(entry.status==='error')img.replaceWith(el(doc,'p','Image could not be loaded: '+entry.error,'error'));
    }).catch(error=>{if(notice)notice(error.message);});
    n.append(el(doc,'small',s.name+(s.width?' · '+s.width+'×'+s.height:'')+(s.backend?' · Image on '+s.backend:'')+' · artifact '+s.artifactId,'muted'));
  }
  return n;
}
return {IMAGE_TOOL,isToolMessage,summarize,card,fetchImage,_cache:cache};
});