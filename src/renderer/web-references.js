'use strict';
/* Chat-native web research: cap_web_* tool results render as inline reference
   cards (clickable links for independent confirmation), grounded answers get
   clickable web citations, and browser assistance (login / verification /
   captcha) is completed through an in-chat popup instead of a separate page.
   UMD so the pure parsing logic is testable in Node; DOM parts run in the
   renderer only. Website text is untrusted evidence: everything is set with
   textContent, never innerHTML. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.InferintWebReferences=api;})(globalThis,function(){
'use strict';
const WEB_TOOL=/^cap_web_/;
const LABELS={cap_web_search:'Web search',cap_web_research:'Web research',cap_web_open:'Web page',cap_web_read:'Saved page',cap_web_follow:'Follow-up pages'};
const isToolMessage=m=>!!m&&m.role==='tool'&&WEB_TOOL.test(m.toolName||'');
const parse=content=>{try{const v=JSON.parse(content);return v&&typeof v==='object'&&!Array.isArray(v)?v:null;}catch{return null;}};
const humanize=value=>String(value||'').replaceAll('_',' ');
/* Pure: one cap_web_* tool result -> one display descriptor. */
function summarize(m){
  const v=parse(m&&m.content)||{};
  const base={tool:m?.toolName||'',label:LABELS[m?.toolName]||'Web research',query:m?.webQuery||'',status:v.status||'',message:v.message||'',jobId:v.jobId||'',handoffId:v.handoffId||'',url:v.url||'',reason:v.reason||''};
  if(v.status==='needs_input')return{...base,kind:'assistance'};
  if(v.error)return{...base,kind:'error'};
  const references=[];
  for(const r of Array.isArray(v.results)?v.results:[])if(r&&typeof r.url==='string'&&r.url)references.push({title:r.title||r.url,url:r.url,snippet:typeof r.snippet==='string'?r.snippet:'',jobId:base.jobId});
  for(const s of Array.isArray(v.sources)?v.sources:[])if(s&&(s.url||s.sourceId))references.push({title:s.title||s.url||'Saved source',url:s.url||'',sourceId:s.sourceId||'',jobId:s.jobId||base.jobId,coverage:s.coverage||''});
  if(v.sourceId)references.unshift({title:v.title||v.url||'Saved source',url:v.url||'',sourceId:v.sourceId,jobId:base.jobId,coverage:v.coverage||''});
  if(references.length)return{...base,kind:'results',references};
  return{...base,kind:'note'};
}
const el=(doc,tag,text,className)=>{const n=doc.createElement(tag);if(text!==undefined&&text!==null)n.textContent=text;if(className)n.className=className;return n;};
async function readSource(doc,call,ref,offset=0){
  const result=await call('web-source',{jobId:ref.jobId,sourceId:ref.sourceId,offset});
  const d=doc.createElement('dialog');d.className='session-dialog web-dialog';
  d.append(el(doc,'h2',result.title||'Saved source'));
  const close=el(doc,'button','Close');close.type='button';close.onclick=()=>{d.close?.();d.remove();};
  d.append(close,el(doc,'p',result.url),el(doc,'p',result.coverage||'','muted'),el(doc,'p','Source '+result.sourceId+' · '+(result.sourceType||'')+' · '+(result.fetchedAt?new Date(result.fetchedAt).toLocaleString():''),'muted'));
  d.append(el(doc,'pre',result.text||result.unavailable||'No source text is available'));
  if(result.nextOffset!==null&&result.nextOffset!==undefined){const next=el(doc,'button','Read next section');next.type='button';next.onclick=()=>{d.close?.();d.remove();return readSource(doc,call,ref,result.nextOffset);};d.append(next);}
  doc.body.append(d);d.showModal?.();
}
/* Inline reference card for one cap_web_* tool result. */
function card(m,{call,notice,assist,openPanel,doc:docOption}){
  const doc=docOption||(typeof document!=='undefined'?document:null);
  if(!doc)return null;
  const s=summarize(m);
  const n=el(doc,'article','message web-research');n.dataset.messageId=m.id;
  n.append(el(doc,'div',s.label.toUpperCase()+(s.query?' · '+s.query:s.url?' · '+s.url:''),'role'));
  if(s.status&&s.status!=='ok')n.append(el(doc,'p',humanize(s.status)+(s.message?' — '+s.message:''),'muted'));
  for(const ref of (s.references||[])){
    const row=el(doc,'div',undefined,'web-ref');
    const open=el(doc,'button',ref.title);open.type='button';
    open.onclick=async()=>{try{await call('web-open-url',{url:ref.url});}catch(error){notice?notice(error.message):undefined;}};
    row.append(open);
    if(ref.sourceId&&ref.jobId){const read=el(doc,'button','Read saved text');read.type='button';read.onclick=()=>readSource(doc,call,ref).catch(error=>notice?notice(error.message):undefined);row.append(read);}
    row.append(el(doc,'small',ref.url,'muted'));
    n.append(row);
  }
  if(s.kind==='assistance'){
    const row=el(doc,'div',undefined,'web-handoff');
    row.append(el(doc,'strong',humanize(s.reason)||'Browser assistance needed'));
    if(s.url)row.append(el(doc,'p',s.url));
    if(s.message)row.append(el(doc,'p',s.message,'muted'));
    const assistButton=el(doc,'button','Assist research');assistButton.type='button';
    assistButton.onclick=()=>assist?assist({jobId:s.jobId,handoffId:s.handoffId}):undefined;
    row.append(assistButton);
    n.append(row);
  }
  if(s.kind==='note'&&!s.status)n.append(el(doc,'p','No reference links were recorded for this step.','muted'));
  if(openPanel){const panel=el(doc,'button','Open Web research page');panel.type='button';panel.onclick=()=>openPanel();n.append(panel);}
  return n;
}
/* Turn [title](https://url) citations (e.g. the grounding source footer) into
   buttons that open the reference in the user's browser. */
function citations(node,{call}){
  const doc=node?.ownerDocument;if(!doc)return;
  const linkify=text=>{
    const raw=text.data,pattern=/\[([^\]\n]{1,300})\]\((https?:\/\/[^)\s]{1,2000})\)/g;
    let match,at=0;const parts=[];
    while((match=pattern.exec(raw))){
      if(match.index>at)parts.push(doc.createTextNode(raw.slice(at,match.index)));
      const b=doc.createElement('button');b.type='button';b.className='speech-read';b.textContent=match[1];
      const url=match[2];
      b.onclick=async()=>{try{await call('web-open-url',{url});}catch(error){b.after(doc.createTextNode(' '+error.message));}};
      parts.push(b);at=pattern.lastIndex;
    }
    if(!parts.length)return;
    if(at<raw.length)parts.push(doc.createTextNode(raw.slice(at)));
    let anchor=text;
    for(const part of parts){anchor.parentNode.insertBefore(part,anchor.nextSibling);anchor=part;}
    text.parentNode.removeChild(text);
  };
  // Walk text nodes only; never flatten existing citation buttons from other
  // decorators (memory / conversation citations) that share this content node.
  const walk=parent=>{
    for(const child of [...parent.childNodes]){
      if(child.nodeType===3)linkify(child);
      else if(child.tagName!=='BUTTON'&&child.tagName!=='A')walk(child);
    }
  };
  for(const content of node.querySelectorAll('.message .content')){
    if(content.dataset.webCitations)continue;
    content.dataset.webCitations='true';
    walk(content);
  }
}
/* In-chat browser assistance popup: open the requested page, finish login or
   verification in the user's own browser, share the page text, resume research
   in the original conversation. Mirrors the Web research page flow. */
async function assist({call,chatId,jobId,handoffId,refresh,notice,openPanel,onResumed,doc:docOption}){
  if(!jobId){if(notice)notice('No research job is attached to this request.');return;}
  const doc=docOption||(typeof document!=='undefined'?document:null);
  if(!doc)return;
  const d=doc.createElement('dialog');d.className='session-dialog web-dialog';
  d.append(el(doc,'h2','Browser assistance'));
  const close=el(doc,'button','Close');close.type='button';close.onclick=()=>{d.close?.();d.remove();};
  const status=el(doc,'p','Checking the research job…');status.setAttribute('role','status');
  const body=el(doc,'div');
  d.append(close,status,body);doc.body.append(d);d.showModal?.();
  const clean=()=>{if(d.open)d.close?.();d.remove();};
  const render=async job=>{
    body.replaceChildren();
    const item=(job.pending||[]).find(x=>!handoffId||x.id===handoffId)||(job.pending||[])[0];
    if(item){
      const row=el(doc,'div',undefined,'web-handoff');
      row.append(el(doc,'strong',humanize(item.reason)||'Browser assistance needed'),el(doc,'p',item.url));
      if(item.expires)row.append(el(doc,'p','This request expires '+new Date(item.expires).toLocaleTimeString(),'muted'));
      const open=el(doc,'button','Open page in my browser');open.type='button';
      open.onclick=async()=>{try{await call('web-open-handoff',{id:item.id});status.textContent='Page opened. Finish the login or verification there, then share the page text below.';}catch(error){status.textContent=error.message;}};
      row.append(open);
      const url=el(doc,'input');url.value=item.url||'';
      const title=el(doc,'input');title.value='Page shared by user';
      const text=el(doc,'textarea');text.rows=8;text.maxLength=2000000;
      const retain=el(doc,'input');retain.type='checkbox';
      const field=(label,input)=>{const l=el(doc,'label',label);l.append(input);return l;};
      const share=el(doc,'button','Share page text');share.type='button';
      share.onclick=async()=>{
        try{
          const value=await call('web-share',{handoffId:item.id,page:{url:url.value.trim(),title:title.value,text:text.value,links:[],comments:[],retain:retain.checked}});
          status.textContent=value.message||value.status||'Shared.';
          if(value.status==='ok'){await refresh();render(await call('web-details',{jobId}));}
        }catch(error){status.textContent=error.message;}
      };
      row.append(field('Page URL',url),field('Page title',title),field('Copied page text',text),field('Keep the full source after restarting Inferint',retain),share);
      if(typeof window!=='undefined'&&window.inferint?.remote&&window.InferintWebAssistance){
        const help=el(doc,'button','Help from this device');help.type='button';
        help.onclick=()=>{clean();InferintWebAssistance.open({call,refresh,item,onStarted:openPanel||(()=>undefined)});};
        row.append(help);
      }
      body.append(row);
    }else body.append(el(doc,'p','No browser request is waiting for this job anymore.','muted'));
    if(job.resumeReady){
      body.append(el(doc,'p','Saved sources are ready. Resume to continue the research in this conversation.'));
      const resume=el(doc,'button','Resume research');resume.type='button';resume.className='primary';
      resume.onclick=async()=>{try{const result=await call('web-resume',{jobId:job.id,expectedSequence:job.sequence});clean();if(onResumed)await onResumed(result);}catch(error){status.textContent=error.message;}};
      body.append(resume);
    }
    const panel=el(doc,'button','Open Web research page');panel.type='button';
    panel.onclick=()=>{clean();if(openPanel)openPanel();};
    body.append(panel);
  };
  try{render(await call('web-details',{jobId}));status.textContent='';}
  catch(error){status.textContent=error.message;}
}
return{isToolMessage,summarize,card,citations,assist};
});