'use strict';

const $=id=>document.getElementById(id),api=window.inferint;
function renderProtectedStorage(){
 const profileNotice=$('profile-location-notice');if(profileNotice){profileNotice.hidden=!state.profileStorage?.needsMigration;profileNotice.textContent=state.profileStorage?.message||'';}
 const info=state.secureStorage,panel=$('protected-storage');if(!panel)return;
 panel.hidden=info?.available!==false&&!info?.restartRequired&&!info?.attention;$('protected-storage-message').textContent=info?.available&&info.restartRequired&&!info.attention?'Protected storage is available. Reopen Inferint to unlock protected files.':info?.message||'';
 $('protected-storage-retry').hidden=!!api.remote;
 $('protected-storage-retry').onclick=async()=>{try{await action('secure-storage-retry');state=await action('bootstrap');render();}catch(e){notice(e.message);}};
 if($('setup-storage-status'))$('setup-storage-status').textContent=info?.available===false||info?.attention?info.message:'';
 if($('profile-storage-status'))$('profile-storage-status').textContent=(state.profileStorage?.message||'')+' '+(info?.message||'');
}
function renderRecovery(){const report=state.recoveryReports?.[chatId];window.InferintRecovery?.render($('conversation-recovery'),{report,chatId,call:action,refresh:async()=>{state=await action('bootstrap');render();},openCapabilities:()=>setView('extensions')});if(report&&!report.canContinue){$('send').disabled=true;$('compose-hint').textContent='Review recovery before continuing this conversation';}}

window.InferintSpeechChat=()=>chatId;
let modelSwitching=false;
let lastSpeechIdentity='';
let lastVisionIdentity='';
let state={connections:[],chats:[],profiles:[],extensions:{},logs:[]},view='chat',chatId=null,connectionId=null,working=false;

const names={cowork:'Visual help',vision:'Images & reading',studio:'Image studio',speech:'Voice & audio',memory:'Memory Spaces',web:'Web research',channels:'Channels',sources:'Data sources',chat:'Chat',servers:'Connections',health:'Dashboard',runners:'Model servers',extensions:'Tools & features',logs:'Activity log',projects:'Projects',artifacts:'Artifacts',journey:'Guide',settings:'Settings'};

function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}

function notice(message){$('notice').textContent=message;$('notice').hidden=!message;}

async function action(name,payload){try{notice('');return await api.call(name,payload);}catch(e){notice(e.message.replace(/^Error invoking remote method '[^']+': Error: /,''));throw e;}}

function availableConnections(){if(api.remote&&state.primarySelection)return state.connections.filter(c=>c.id===state.primarySelection.connectionId);const base=state.environment?.approved?.endpoint.base;return state.advancedMode?state.connections:state.connections.filter(c=>c.base===base||(chat()?.lastExecutionMode==='autonomous'&&c.id===chat()?.connectionId));}

function connection(){const list=availableConnections();return list.find(c=>c.id===connectionId)||list[0];}

function chat(){return state.chats.find(c=>c.id===chatId);}

function setView(name){if($('vision-activation'))$('vision-activation').hidden=true;view=name;window.InferintConversationVoice?.selection({view,chatId,model:chat()?.model,connectionId:chat()?.connectionId});if(name==='cowork')window.InferintCowork?.refresh();if(name==='vision')window.InferintVision?.refresh();if(name==='studio')window.InferintImageStudio?.refresh();if(name==='speech')window.InferintSpeech?.refresh();if(name==='channels')window.InferintChannels?.refresh();if(name==='sources')window.InferintSources?.refresh();if(name==='projects'||name==='artifacts')window.InferintWorkspacePanels?.show(name,{state,call:action,refresh:async()=>{state=await action('bootstrap');render();},openChat:async id=>{state=await action('bootstrap',{chatId:id});chatId=id;render();setView('chat');}}).catch(e=>notice(e.message));for(const n of document.querySelectorAll('.view'))n.hidden=n.id!=='view-'+name;for(const n of document.querySelectorAll('nav button[data-view]'))n.classList.toggle('active',n.dataset.view===name);$('view-title').textContent=names[name];$('section-label').textContent='WORKSPACE / '+name.toUpperCase();if(name==='health')renderHealth();}

const NAV_PIN_KEY='inferint.nav.pins.v1';
let navPins=(()=>{try{const v=JSON.parse(localStorage.getItem(NAV_PIN_KEY)||'[]');return Array.isArray(v)?v.filter(x=>typeof x==='string'):[];}catch{return[];}})();
function syncNavPins(){for(const b of document.querySelectorAll('nav .nav-pin')){const on=navPins.includes(b.dataset.pin);b.setAttribute('aria-pressed',String(on));b.textContent=on?'★':'☆';}}
function toggleNavPin(name){if(!name)return;const i=navPins.indexOf(name);if(i<0)navPins.push(name);else navPins.splice(i,1);try{localStorage.setItem(NAV_PIN_KEY,JSON.stringify(navPins));}catch{}syncNavPins();applyEnvironmentLayout();}
for(const button of document.querySelectorAll('nav button[data-view]'))button.onclick=()=>setView(button.dataset.view);
for(const pin of document.querySelectorAll('nav .nav-pin'))pin.onclick=()=>toggleNavPin(pin.dataset.pin);
syncNavPins();

function lmStatus(entry){
 if(entry.loaded===true)return 'Loaded'+(entry.context?' · '+entry.context+' tokens':'');
 return entry.loaded===false?'Installed · Unloaded':'Load state unknown';
}
function ollamaStatus(entry){
 if(!entry?.ollama)return '';
 if(entry.loaded===true)return 'Loaded';
 if(entry.ollama.installed!==true)return 'Installation unknown';
 return entry.loaded===false?'Installed · Unloaded':'Installed · Load state unknown';
}
"use strict";
function mountBudget(){
 const box=$('chat-budget'),mode=$('budget-mode'),summary=box.querySelector('summary'),info=$('budget-info');
 let revision=0,last='',timer,report,owner;
 const format=n=>n.toLocaleString();
 const show=visible=>{box.hidden=!visible;$('chat-inspector').hidden=!visible&&$('chat-activity').hidden;};
 function schedule(force=false){
  const c=connection(),model=$('model').value,draft=$('input').value.trim(),id=chatId;
  const enabled=!api.remote&&!working&&c&&model&&draft&&!window.InferintComposer?.attachmentIds?.()?.length;
  const key=enabled?JSON.stringify([id,c.id,model,draft,chat()?.messages.at(-1)?.id,c.models.find(m=>m.id===model)?.profile,state.runnerControls?.find(v=>v.base===c.base&&v.model===model)?.overrides]):'';
  if(!force&&key===last)return;
  last=key;const seq=++revision;clearTimeout(timer);
  report=null;
  if(owner!==id){box.open=false;owner=id;}
  if(!enabled){show(false);return;}
  show(true);summary.textContent="Checking chat budget…";mode.hidden=true;info.textContent="";
  timer=setTimeout(async()=>{
   try{
    const r=await api.call("chat-fit",{chatId:id,connectionId:c.id,model,draft});
    if(seq!==revision)return;
    report=r;
    const count=(r.estimated?"≈ ":"")+format(r.input)+(r.capacity?" / "+format(r.capacity):"")+" tokens";
    const tools=r.mode==="text"?"Text only":r.selected+" tools";
    const label=r.compress?"Will summarize":!r.fits?"Needs more context":r.mode==="focused"?tools+" selected":tools;
    summary.textContent=count+" · "+label+(r.reply<r.requested?" · Reduced reply":"");
    box.dataset.warning=String(!!r.notice);
    info.textContent=[r.source,format(r.reply)+" tokens reserved for the reply · "+r.selected+" of "+r.offered+" tools",r.notice].filter(Boolean).join("\n");
    mode.hidden=!r.offered;
    mode.textContent=r.toolMode==="all"?"Use automatic tool selection":"Keep all enabled tools";
    $('budget-health').textContent=r.suggested?"Review "+format(r.suggested)+" tokens":"Review context";
   }catch(e){
    if(seq!==revision)return;
    summary.textContent="Chat budget unavailable";info.textContent=e.message.replace(/^Error invoking remote method '[^']+': Error: /,'');
    box.dataset.warning='true';$('budget-health').textContent="Review context";
   }
  },280);
 }
 mode.onclick=async()=>{
  if(!report||working)return;
  const toolMode=report.toolMode==='all'?'auto':'all',c=connection(),model=$('model').value;
  mode.disabled=true;
  try{
   if(!chatId){
    const id=await action('new-chat',{connectionId:c.id,model});
    if(chatId||connection()?.id!==c.id||$('model').value!==model)return;
    chatId=id;
    await persistDraft(draftPayload());
    const refreshed=await action('bootstrap',{chatId:id});
    if(chatId!==id)return;
    state=refreshed;
   }
   const id=chatId;
   await action('context-policy',{chatId:id,patch:{toolMode}});
   if(id===chatId)schedule(true);
  }catch(e){notice(e.message);}finally{mode.disabled=false;}
 };
 $('budget-health').onclick=()=>{
  const c=connection(),size=report?.suggested;
  setView('health');
  const panel=$('runner-control-panel');
  panel.scrollIntoView({block:'nearest'});
  if(!size)return;
  if(c.kind==='ollama'&&panel.nativeSettingsController?.suggestContext){
   panel.nativeSettingsController.suggestContext(size);return;
  }
  const input=panel.querySelector('[data-setting-id="context_tokens"] .setting-exact');
  const total=size*(c.kind==='llama.cpp'?c.props?.total_slots||1:1);
  if(!input||input.disabled||controlDirty||total>Number(input.max)){notice('Review the context controls for this model. Suggested window per slot is '+format(size)+' tokens.');return;}
  input.value=String(total);input.dispatchEvent(new Event('input'));input.focus();
  notice('Context staged for review. No server settings have changed.');
 };
 $('input').addEventListener('input',()=>schedule());
 return schedule;
}
const scheduleBudget=mountBudget();

function handoffWarning(model) {
  switch(model?.handoffAccess) {
    case 'unauthorized': return 'Automatic unload is off. Enable scoped runner controls in Health to let Inferint free memory and reload this model.';
    case 'unsupported': return 'This server has no automatic unload and reload controls. You may need to free memory manually for larger models.';
    case 'remote': return 'This server is external. Inferint cannot unload its models or reclaim their memory.';
    case 'recovery': return 'Model recovery is pending. Finish recovery before switching workloads.';
    case 'unverified': return 'Automatic unload is unavailable. Verify the current runner in Health.';
    default: return '';
  }
}
function renderSelectors(){const c=connection();if(c)connectionId=c.id;$('connection').replaceChildren(...availableConnections().map(c=>{const n=el('option',null,c.kind+' · '+new URL(c.base).host);n.value=c.id;return n;}));if(c)$('connection').value=c.id;const previous=api.remote?state.primarySelection?.model:chat()?.model||state.primarySelection?.model||$('model').value;$('model').replaceChildren(...(c?.models||[]).map(m=>{const n=el('option',null,m.id+(m.ollama?' — '+ollamaStatus(m):m.lmstudio?' — '+lmStatus(m):''));n.value=m.id;return n;}));if(c?.models?.some(m=>m.id===previous))$('model').value=previous;$('connection').disabled=!!api.remote||modelSwitching||working;$('model').disabled=!!api.remote||modelSwitching||working;const selected=c?.models?.find(m=>m.id===$('model').value);
const warning=$('handoff-warning'),reason=api.remote?'':handoffWarning(selected);
if(warning && warning.dataset.reason!==reason){
  warning.dataset.reason=reason;
  warning.hidden=!reason;
  warning.textContent=reason;
  if(selected?.handoffAccess==='unauthorized'||selected?.handoffAccess==='unverified'){
    const review=el('button',null,'Review controls');
    review.type='button';
    review.onclick=()=>{setView('health');$('runner-control-panel').scrollIntoView({block:'start'});};
    warning.append(review);
  }
}
const profile=selected?.profile??{context:selected?.context??c?.context};
const size=selected?.ollama?selected.context:profile.context;
$('context-label').textContent=(size?(size%1024===0?size/1024+'K':size.toLocaleString())+' context':'Context not reported')+
 (profile.tools===false?' · No tools':profile.tools===true?' · Tools supported':'');
$('server-count').textContent=availableConnections().length;renderEnvironmentStatus();scheduleBudget();const modePinSelect=$('mode-pin');if(modePinSelect){modePinSelect.value=chat()?.modePin||'auto';modePinSelect.disabled=!chat()||modelSwitching;}$('send').disabled=!c||modelSwitching||(!state.advancedMode&&state.environment?.connectionState!=='connected');}

const autoAssistOpened=new Set();
async function webRefresh(){state=await action('bootstrap');render();}
function currentWebJobs(){return (state.capabilityRuntime?.web?.jobs||[]).filter(j=>j.chatId===chatId&&(j.pending?.length||j.resumeReady));}
function openWebAssist(item){if(!window.InferintWebReferences){notice('Web research references are unavailable in this client.');return;}InferintWebReferences.assist({call:action,chatId,jobId:item.jobId,handoffId:item.handoffId||'',refresh:webRefresh,notice,openPanel:()=>setView('web'),onResumed:async result=>{state=await action('bootstrap');render();if(result?.chatId&&result.chatId!==chatId)openConversation(result.chatId);}}).catch(error=>notice(error.message));}
function renderQueuedRun(){const box=$('queued-run-status');if(!box)return;const item=(state.executionOwnership||[]).find(x=>x.chatId===chatId&&x.queued);box.hidden=!item;if(item)box.replaceChildren(el('strong',null,'Queued — waiting for execution capacity'),el('p',null,'This run is waiting for a free execution slot. Stop cancels the queued run; any saved task record stays available.'));}
function renderTaskAttention(){if(window.InferintWeb)InferintWeb.attention($('web-chat-status'),{jobs:state.capabilityRuntime?.web?.jobs||[],chatId,open:()=>{const job=currentWebJobs()[0];if(job)openWebAssist({jobId:job.id,handoffId:job.pending?.[0]?.id||''});else setView('web');}});if(view==='chat'&&!state.busyChatIds?.includes(chatId))for(const job of currentWebJobs()){const item=(job.pending||[]).find(x=>!autoAssistOpened.has(x.id));if(item){autoAssistOpened.add(item.id);openWebAssist({jobId:job.id,handoffId:item.id});break;}}const panel=$('task-attention');panel.replaceChildren();const items=state.taskAttention||[],remote=(state.capabilities||[]).filter(c=>c.pendingCall?.status==='needs_review');const capabilityAttention=[...(state.capabilityRuntime?.attention||[]),...(state.capabilityRuntime?.queues?.attention||[]).map(item=>({...item,reason:'Saved reply delivery needs review; no automatic resend.'}))];const ownership=(state.executionOwnership||[]).filter(item=>!item.running);panel.hidden=!items.length&&!remote.length&&!capabilityAttention.length&&!ownership.length;for(const item of ownership){const row=el('div','task-attention-item');row.append(el('strong',null,'Runtime checkpoint needs review'),el('p',null,item.reason||'Execution ownership could not be handed back safely. Recover the checkpoint before continuing.'));const button=el('button',null,'Review runtime checkpoint');button.onclick=async()=>{try{await action('execution-recover',{chatId:item.chatId});state=await action('bootstrap');render();}catch(e){notice(e.message);}};row.append(button);panel.append(row);}for(const item of capabilityAttention){const row=el('div','task-attention-item');row.append(el('strong',null,'Capability needs review: '+item.feature),el('p',null,item.state+' · '+item.reason));const button=el('button',null,'Review capability operation');button.onclick=()=>setView('extensions');row.append(button);panel.append(row);}for(const item of remote){const row=el('div','task-attention-item');row.append(el('strong',null,'Remote MCP outcome needs review: '+item.name),el('p',null,'Inspect remote state and reconcile the call in Capabilities before retrying.'));const button=el('button',null,'Review remote MCP call');button.onclick=()=>setView('extensions');row.append(button);panel.append(row);}if(items.length&&state.notificationStatus?.available===false&&state.notificationStatus.reason)panel.append(el('p',null,'Desktop alerts unavailable: '+state.notificationStatus.reason+'. Your task stays listed here.'));for(const item of items){const row=el('div','task-attention-item');row.append(el('strong',null,'Needs your input: '+item.objective),el('p',null,item.question||item.reason));const button=el('button',null,item.repositoryReview?'Review Git operation':item.retry?'Resume task':'Review and reply');button.disabled=!!state.busyChatIds?.includes(item.chatId);button.onclick=()=>openTaskAttention(item);row.append(button);panel.append(row);}}
async function openTaskAttention(item){state=await action('bootstrap');const current=state.taskAttention?.find(x=>x.id===item.id);if(!current)return;chatId=current.chatId;connectionId=chat()?.connectionId||connectionId;render();setView('chat');if(current.repositoryReview){return InferintRepositories.review({chat:chat(),repository:state.taskRepositories?.[current.taskId],call:action,refresh:async()=>{state=await action('bootstrap');render();}});}if(current.retry){try{await action('task-run',chatId);state=await action('bootstrap');render();}catch(e){notice(e.message);}return;}InferintTasks.reply({chat:chat(),item:current,call:action,refresh:async()=>{state=await action('bootstrap');render();}});}
function renderHistory(){
 const query=($('history-search')?.value||'').trim().toLowerCase();
 const sort=state.uiPrefs?.conversationSort||'active';
 if($('history-sort')&&$('history-sort').value!==sort)$('history-sort').value=sort;
 const projectName=new Map((state.projectPlans||[]).map(p=>[p.id,p.name]));
 let list=state.chats.filter(c=>state.advancedMode||c.connectionId===connection()?.id);
 if(query)list=list.filter(c=>(c.title||'').toLowerCase().includes(query)||(projectName.get(c.projectId)||'').toLowerCase().includes(query));
 const byActivity=(a,b)=>((b.lastActive||b.created||'').localeCompare(a.lastActive||a.created||''));
 if(sort==='created')list=list.slice().sort((a,b)=>(b.created||'').localeCompare(a.created||''));
 else if(sort==='title')list=list.slice().sort((a,b)=>(a.title||'').localeCompare(b.title||''));
 else if(sort==='project')list=list.slice().sort((a,b)=>((projectName.get(a.projectId)||'zzz').localeCompare(projectName.get(b.projectId)||'zzz'))||byActivity(a,b));
 else list=list.slice().sort(byActivity);
 $('history').replaceChildren(...list.map(c=>{const n=el('button',c.id===chatId?'selected':'',c.title);const pid=c.projectId&&projectName.get(c.projectId);if(pid)n.append(el('small','history-project',pid));n.onclick=()=>openConversation(c.id);return n;}));
}

const welcome=$('welcome').cloneNode(true);

function buildMessage(m,c){if(m.role==='tool'&&window.InferintWebReferences?.isToolMessage(m))return InferintWebReferences.card(m,{call:action,notice,assist:item=>openWebAssist(item),openPanel:()=>setView('web')});if(m.role==='tool'&&window.InferintSpriteResult?.isToolMessage(m))return InferintSpriteResult.card(m,{call:action,notice});const n=el('article','message '+m.role);n.dataset.messageId=m.id;n.append(el('div','role',m.role==='tool'?'TOOL RESULT':m.role.toUpperCase()),el('div','content',m.content||(m.status==='writing'?'Thinking…':'')));if(m.webAssist){const assist=el('button','speech-read','Assist research');assist.type='button';assist.onclick=()=>openWebAssist(m.webAssist);n.append(assist);}if(m.role==='assistant'&&m.status==='complete'&&m.content&&window.InferintSpeech){const read=el('button','speech-read','Read aloud');read.type='button';read.onclick=()=>{InferintSpeech.play({chatId:c.id,messageId:m.id});};n.append(read);}if(m.error)n.append(el('div','error',m.error));if(m.status==='interrupted')n.append(el('div','meta','Interrupted — saved output retained. Send a new message to continue.'));return n;}
const renderActivity=InferintActivity.mount($('chat-activity'));
const messageList=InferintMessageList({container:$('messages'),welcome,build:buildMessage,
 update:(node,m)=>{const content=node.querySelector('.content');if(!content)return false;content.textContent=m.content||'Thinking…';return true;},
 summary:text=>{const n=el('details','card');n.append(el('summary',null,'Earlier context summarized · original retained in archives'),el('pre',null,text));return n;},
 decorate:(node,c)=>{window.InferintMemory?.citations(node,{call:action});window.InferintConversationCitations?.citations(node,{chat:c});window.InferintWebReferences?.citations(node,{call:action});},
 loadPage:async c=>{const before=c.messageWindow.before;const page=await action('chat-page',{chatId:c.id,before});const current=state.chats.find(x=>x.id===c.id);if(!current)return c;if(current.messageWindow.headId!==page.messageWindow.headId||current.messageWindow.before!==before)throw Error('History changed; reopen this conversation');const ids=new Set(current.messages.map(m=>m.id));current.messages=[...page.messages.filter(m=>!ids.has(m.id)),...current.messages];current.messageWindow={...current.messageWindow,before:page.messageWindow.before};return current;},
 onError:error=>notice(error.message)});
function renderMessages(){if(api.remote&&chat()?.messageWindow?.total&&chat().messageWindow.start===undefined)api.syncChat?.(chatId);messageList.render(chat());renderActivity(chat());$('chat-inspector').hidden=$('chat-activity').hidden&&$('chat-budget').hidden;if(!chat()?.messages.length)bindSuggestions();}

function renderServers(){
 const scrollTop=$('view-servers').scrollTop;
 const credTag=c=>c.credentialState==='protected'?'Key protected by OS vault':c.credentialState==='locked'?'Keystore locked — key unavailable':c.authenticated?'Key held for this session':'No key stored';
 const list=$('server-list');const existing=new Map([...list.querySelectorAll('.compatibility-panel')].map(n=>[n.dataset.connectionId,n]));
 list.replaceChildren(...state.connections.map(c=>{const card=el('article','card'),head=el('div','server-head'),title=el('div');title.append(el('h3',null,c.kind),el('small',null,c.base+' · '+(c.protocol||'openai')));const update=el('button',null,'Refresh');update.onclick=()=>action('refresh',c.id).catch(()=>{});head.append(title,update);card.append(head,el('div','server-models',(c.models||[]).map(m=>m.id).join(' · ')||'No model listed'),el('span','tag',credTag(c)));
 if(!api.remote){
   const warnings=new Map();
   for(const model of c.models||[]){
     const reason=handoffWarning(model);
     if(reason)warnings.set(reason,[...(warnings.get(reason)||[]),model.id]);
   }
   for(const [reason,models] of warnings)card.append(el('p','advice warning',
     (models.length===c.models.length?'':models.join(', ')+' — ')+reason));
 }
 const details=el('details');details.append(el('summary',null,'Runner-reported flags, properties, and capabilities'),el('pre',null,JSON.stringify({capabilities:c.capabilities,properties:c.props,status:c.status,slots:c.slots},null,2)));card.append(details);if(window.InferintServerCompatibility){const panel=existing.get(c.id)||el('section');card.append(panel);if(existing.has(c.id))panel.compatibilityController?.update(c);else panel.compatibilityController=InferintServerCompatibility.mount(panel,{connection:c,connections:state.connections,call:action,openWeb:()=>setView('web'),refresh:async()=>{state=await action('bootstrap');render();}});}return card;}));
 // Keep the user's place while background observations rebuild the server cards.
 $('view-servers').scrollTop=scrollTop;
}

function metric(label,value,detail){const n=el('article','card metric');n.append(el('div','label',label),el('div','value',value),el('small',null,detail));return n;}

function readingValue(value,unit){if(value==null)return 'Unknown';if(typeof value==='number'&&unit==='bytes')return value>=1024**3?(value/1024**3).toFixed(2)+' GiB':(value/1024**2).toFixed(1)+' MiB';if(typeof value==='number'&&unit==='tokens')return value.toLocaleString()+' tokens';if(typeof value==='boolean')return value?'Enabled':'Disabled';if(typeof value==='number')return Number.isInteger(value)?value.toLocaleString():Number(value.toPrecision(6)).toString();if(Array.isArray(value))return value.length?value.map(x=>typeof x==='object'?JSON.stringify(x):String(x)).join(' → '):'None reported';return typeof value==='object'?JSON.stringify(value):String(value);}

let dashboardRevision=null;

function renderRunnerDashboard(){

 const data=state.environment?.settingsDashboard,revision=JSON.stringify(data);if(revision===dashboardRevision)return;dashboardRevision=revision;

 const panel=$('runner-settings-dashboard'),expanded=new Set([...panel.querySelectorAll('[data-section] details[open]')].map(d=>d.closest('[data-section]').dataset.section)),noteOpen=!!panel.querySelector('.request-note')?.open;panel.replaceChildren();if(!data?.sections?.length)return;

 const head=el('div','runner-settings-heading');head.append(el('h2',null,'Runner settings'),el('p','muted','Read-only · '+(data.at?'Runner observed '+new Date(data.at).toLocaleTimeString():'No fresh observation')+(data.stale?' · STALE — last known values':'')),el('p','muted','Runtime reports, server defaults, and launch requests have separate sources. Unknown values stay unknown.'));panel.append(head);

 const requestNote=el('details','request-note');requestNote.open=noteOpen;requestNote.append(el('summary',null,'How these settings relate to Inferint chat'),el('p','muted',data.requestNote));panel.append(requestNote);

 const grid=el('div','runner-settings-grid');for(const section of data.sections){const card=el('article','card runner-settings-card');card.dataset.section=section.id;card.append(el('h3',null,section.title));const secondary=['other','unmapped','sampling'].includes(section.id),body=secondary?el('details'):el('div');if(secondary){body.open=expanded.has(section.id);body.append(el('summary',null,section.rows.length+' settings · expand'));}

 for(const row of section.rows){const item=el('div','runner-setting');item.dataset.settingId=row.id;const top=el('div','runner-setting-top'),badge=el('span','setting-source '+row.provenance,{'runtime':'Runtime report','reported-default':'Server default','launch':'Launch request','unknown':'Unknown','configuration':'Configured value','model-metadata':'Model metadata'}[row.provenance]||row.provenance);const definition=InferintSettingHelp.decorate({...row,scope:'report',observedLabel:row.source});top.append(el('span',null,definition.label),InferintSettingTooltips.button(definition,()=>({value:row.value,readOnly:true})),badge);item.append(top,el('strong','runner-setting-value',readingValue(row.value,row.unit)));const source=el('small','muted',row.source);source.title=row.help;item.title=row.help;item.append(source);body.append(item);}card.append(body);grid.append(card);}panel.append(grid);

}

function renderModelCurrency(){
 const panel=$('model-currency-panel');
 if(!panel||panel.dataset.built)return;
 panel.dataset.built='1';
 panel.append(el('h3',null,'Model currency'));
 panel.append(el('p','muted','What is current on Hugging Face for each capability, ranked by hardware fit and popularity. Research only — nothing is downloaded or adopted without your choice.'));
 const row=el('div','form-row');
 const lab=el('label');
 const sel=el('select');sel.id='model-currency-scope';
 for(const s of ['chat','vision','speech','embeddings','image']){const o=el('option');o.value=s;o.textContent=s;sel.append(o);}
 lab.append(el('span',null,'Capability'),sel);
 const btn=el('button',null,'Research current models');
 const out=el('div');out.id='model-currency-results';
 btn.onclick=async()=>{btn.disabled=true;notice('Researching current models…');try{const r=await api.call('model-currency-research',{scope:sel.value});renderCurrencyResults(out,r);notice('');}catch(e){notice('Model research unavailable: '+e.message);}finally{btn.disabled=false;}};
 row.append(lab,btn,out);
 panel.append(row);
}
function renderCurrencyResults(out,r){
 const gib=n=>n==null?'unknown':(n/1024**3).toFixed(1)+' GiB';
 out.replaceChildren();
 out.append(el('p','muted','Scope '+r.scope+' · '+r.pipelineTag+' · budget '+gib(r.budgetBytes)+' · generated '+r.generatedAt));
 const cap=(Array.isArray(r.capabilities)?r.capabilities:[]).find(c=>c&&c.scope===r.scope);
 if(cap&&cap.sizeBytes!=null)out.append(el('p','muted','Capability map · '+cap.scope+' size refined to '+gib(cap.sizeBytes)+' ('+(cap.sizeConfidence||'unknown')+' confidence via '+(cap.sizeSource||'unknown')+') — advisory, never a hard limit'));
 if(!Array.isArray(r.shortlist)||!r.shortlist.length){out.append(el('p','muted','No current models found for this capability.'));return;}
 for(const m of r.shortlist){
  const verdict=m.fit&&m.fit.fits===true?'fits':m.fit&&m.fit.fits===false?'too large':'unknown fit';
  const row=el('div','evidence-row');
  row.append(el('strong',null,m.repoId),el('div','evidence-value',gib(m.sizeBytes)+' · '+verdict+' · '+(m.downloads==null?'downloads unknown':m.downloads.toLocaleString()+' downloads')+' · '+(m.license||'license unknown')),el('small',null,m.url));
  if(Array.isArray(m.adoption)&&m.adoption.length){
   const sel=el('select');
   m.adoption.forEach((a,i)=>{const o=el('option');o.value=String(i);o.textContent=(a.quantization||a.file)+' · '+gib(a.sizeBytes);sel.append(o);});
   const ab=el('button',null,'Adopt');
   ab.onclick=async()=>{const a=m.adoption[Number(sel.value)];if(!a)return;ab.disabled=true;notice('Adopting '+(a.quantization||a.file)+'…');try{const res=await api.call('model-currency-adopt',{descriptor:a});notice(res&&res.cancelled?'Adoption cancelled.':res&&res.file?'Adopted → '+res.file:'Adoption complete.');}catch(e){notice('Adoption failed: '+e.message);}finally{ab.disabled=false;}};
   row.append(sel,ab);
  }
  out.append(row);
 }
}

async function renderHealth(){

 renderControlPanel();renderRunnerDashboard();renderModelCurrency();contextPanel.refresh();InferintBackendPanel.render($('backend-compatibility-panel'),state.environment?.backendCompatibility);

 const env=state.environment,obs=env?.observation||env?.approved,t=env?.telemetry,gpu=t?.gpus?.[0],hardware=obs?.hardware;

 const gib=n=>(n/1024**3).toFixed(1),read=e=>e?.value??null;

 const cpu=read(t?.cpuPercent),available=read(t?.ramAvailableBytes),total=read(t?.ramTotalBytes),gpuUse=read(gpu?.utilizationPercent),used=read(gpu?.memoryUsedBytes),gpuTotal=read(gpu?.memoryTotalBytes);

 $('health-grid').replaceChildren(metric('CPU utilization',cpu==null?'Unavailable':cpu.toFixed(1)+'%',cpu==null?t?.cpuPercent?.reason||'Waiting for sample':hardware?.cpu?.value||'OS CPU counters'),metric('Available RAM',available==null?'Unavailable':gib(available)+' GiB',total==null?'OS memory reading unavailable':'of '+gib(total)+' GiB total'),metric('GPU utilization',gpuUse==null?'Unavailable':gpuUse.toFixed(0)+'%',gpu?.name?.value||gpu?.id||t?.gpuReason||'No accessible GPU provider'),metric('GPU memory used',used==null?'Unavailable':gib(used)+' GiB',gpuTotal==null?'Total GPU memory not reported':'of '+gib(gpuTotal)+' GiB reported; shared RAM excluded'));

 $('environment-health-status').textContent=(env?.connectionState||'unapproved')+' · Host sample: '+(t?.at?new Date(t.at).toLocaleTimeString():'unavailable')+(t?.stale?' — STALE; last known values, not live':'')+(obs?.stale?' · Runner observations are stale':'')+(env?.error?' · '+env.error:'');

 const inventory=el('details');inventory.append(el('summary',null,'Hardware inventory and provider sources'),el('pre',null,JSON.stringify({inventory:hardware,live:t},null,2)));const panel=$('discovered-evidence');panel.replaceChildren(el('h3',null,'Read-only environment evidence'));

 if(obs){for(const [label,value,source]of [['Endpoint',obs.endpoint.base,obs.endpoint.scope==='remote'?'Approved HTTPS API':'Approved loopback API'],['Runner / version',obs.runner.kind+' / '+(obs.runner.version.value??'unknown'),obs.runner.version.source],['Model IDs',obs.runner.models.map(m=>m.id).join(', '),'Runner model list; not a weight-file checksum'],['Listening PID',obs.process.pid.value,obs.process.pid.reason||obs.process.pid.source],['Executable',obs.process.executable.value,obs.process.executable.reason||obs.process.executable.source],['Process launch arguments',obs.process.arguments.value?JSON.stringify(obs.process.arguments.value):null,'Observed command line; credentials redacted'],['Model path',obs.configuration.modelPath.value,obs.configuration.modelPath.reason||obs.configuration.modelPath.source],['Configuration source',obs.configuration.sourcePath.value,obs.configuration.sourcePath.reason||obs.configuration.sourcePath.source]]){const row=el('div','evidence-row');row.append(el('strong',null,label),el('div','evidence-value',value==null?'Unknown / unavailable':String(value)),el('small',null,source));panel.append(row);}panel.append(inventory);const cfg=el('details');cfg.append(el('summary',null,'Requested configuration on disk — not proof of active settings'),el('pre',null,JSON.stringify(obs.configuration.declarations,null,2)));panel.append(cfg);}

 $('health-detail').textContent=JSON.stringify({observedRuntime:obs?.observedRuntime||null,independentVerification:obs?.verification||null,management:obs?.management||null},null,2);

 const notes=[];if(available!=null&&available<8*1024**3)notes.push({level:'warning',text:'Less than 8 GiB of system RAM is available.'});if(used!=null&&gpuTotal!=null&&gpuTotal-used<1024**3)notes.push({level:'warning',text:'Less than 1 GiB of reported dedicated GPU memory is available.'});if(!gpu)notes.push({level:'info',text:'GPU telemetry is unavailable; Inferint is not treating missing readings as zero usage.'});$('recommendations').replaceChildren(...notes.map(n=>el('div','advice '+n.level,n.text)));

}



function renderProfiles(){const select=$('profile-kind');for(const kind of state.runnerAdapterChoices||[])if(![...select.options].some(o=>o.value===kind)){const option=document.createElement('option');option.value=kind;option.textContent=kind+(kind==='openai-compatible'?' (compatible server / custom launch)':['mlx-lm','lmdeploy'].includes(kind)?' (declared launch adapter)':'');select.append(option);}$('profile-list').replaceChildren(...state.profiles.map(p=>{const n=el('article','card');n.append(el('h3',null,p.name),el('small',null,p.command),el('pre',null,JSON.stringify(p.args,null,2)),el('span','tag',p.recover?'Crash recovery enabled':'Manual recovery'));const row=el('div','profile-actions');for(const a of ['start','restart','stop']){const b=el('button',null,a[0].toUpperCase()+a.slice(1));b.onclick=()=>runProfile(p,a);row.append(b);}const settingsButton=el('button',null,'Settings & safe restart');settingsButton.hidden=!!runnerSetupDialog;settingsButton.onclick=()=>openRunnerSettings(p.id);row.append(settingsButton);n.append(row);return n;}));renderTransactionHistory();}

function renderLogs(){$('log-list').replaceChildren(...state.logs.slice().reverse().map(l=>{const n=el('div','log-row');n.append(el('time',null,l.time?new Date(l.time).toLocaleString():'Time unavailable'),el('strong',null,l.action),el('span',null,JSON.stringify(l.detail)));return n;}));}

let composeOwner=null,draftTimer=null,queuedDraft=null;const draftVersions=new Map();
function draftPayload(){if(!chatId)return null;const revision=Math.max(draftVersions.get(chatId)||0,chat()?.composeDraft?.revision||0)+1;draftVersions.set(chatId,revision);return {chatId,text:$('input').value,mode:'auto',sourceTools:!!window.InferintComposer?.sourceTools(),imageMode:window.InferintComposer?.imageMode()||'describe',revision};}
async function persistDraft(payload){if(payload)try{await api.call('prompt-draft',payload);}catch(e){notice('Draft could not be saved: '+e.message);}}
function flushDraft(){clearTimeout(draftTimer);const payload=queuedDraft;queuedDraft=null;if(payload)persistDraft(payload);}
function queueDraft(){clearTimeout(draftTimer);queuedDraft=draftPayload();draftTimer=setTimeout(flushDraft,300);}
// Model provisioning (docs/plans/2026-12-28-model-provisioning.md): capability
// questionnaire at install time and on-demand minimal-model prompts. Desktop
// only; every download is consented (main-process dialog) and checksum-verified.
const PROVISIONING_LABELS={chat:'Chat',vision:'Vision & reading',speech:'Voice (recognition & speaking)',image:'Image generation',embeddings:'Embeddings / memory'};
let provisioningPlanData=null,provisioningBusy=false,provisioningDownloadEl=null;
function provisioningGB(n){return typeof n==='number'&&n>0?(n/(1024**3)).toFixed(1)+' GiB':'size unknown';}
function provisioningSize(n){if(typeof n!=='number'||n<0)return '?';if(n>=1024**3)return (n/1024**3).toFixed(2)+' GiB';if(n>=1024**2)return (n/1024**2).toFixed(1)+' MiB';return Math.max(1,Math.round(n/1024))+' KiB';}
function provisioningEta(s){if(typeof s!=='number'||!Number.isFinite(s)||s<0)return '';if(s<60)return s+' sec left';const m=Math.round(s/60);if(m<60)return m+' min left';const h=Math.floor(m/60);return h+' h '+(m%60)+' min left';}
function clearProvisioningProgress(){if(provisioningDownloadEl){provisioningDownloadEl.remove();provisioningDownloadEl=null;}}
function renderProvisioningProgress(data){
  const section=$('setup-capabilities');if(!section)return;
  if(!provisioningDownloadEl){
    provisioningDownloadEl=el('div','provisioning-progress');
    const bar=el('progress');bar.max=100;bar.value=0;
    const text=el('p','muted','Preparing download…');
    provisioningDownloadEl.append(bar,text);
    const status=$('setup-capabilities-status');
    if(status&&status.parentNode)status.parentNode.insertBefore(provisioningDownloadEl,status);else section.append(provisioningDownloadEl);
  }
  const bar=provisioningDownloadEl.querySelector('progress'),text=provisioningDownloadEl.querySelector('p');
  const d=data&&typeof data==='object'?data:{};
  const pct=typeof d.percent==='number'?d.percent:0;
  bar.value=pct;
  const parts=[];
  if(typeof d.bytes==='number'&&typeof d.total==='number')parts.push(provisioningSize(d.bytes)+' of '+provisioningSize(d.total));
  parts.push(pct+'%');
  if(typeof d.mbPerSec==='number'&&d.mbPerSec>0)parts.push(d.mbPerSec.toFixed(1)+' MB/s');
  if(typeof d.etaSeconds==='number')parts.push(provisioningEta(d.etaSeconds));
  text.textContent='Downloading… '+parts.join(' · ');
}
async function refreshProvisioningPlan(){try{provisioningPlanData=await action('provisioning-plan');}catch(e){provisioningPlanData=null;}return provisioningPlanData;}
function provisioningRow(rec){
  const row=el('div','form-row');
  const label=el('label','check');
  const box=el('input');box.type='checkbox';box.dataset.provisionCapability=rec.capability;
  const gapNote=rec.gap==='present'?'already on this computer':rec.gap==='insufficient-hardware'?"does not meet this machine's minimum requirements":rec.gap==='hardware-unknown'?'hardware evidence incomplete':'minimal model: '+((rec.minimum&&rec.minimum.name)||rec.capability)+' · '+provisioningGB(rec.requiredBytes)+(rec.estimate&&rec.estimate.label?' · '+rec.estimate.label+' at 10 Mbps':'');
  label.append(box,el('span',null,PROVISIONING_LABELS[rec.capability]||rec.capability),el('small','muted',' — '+gapNote));
  box.disabled=rec.gap!=='provision'||provisioningBusy;
  if(rec.gap==='present')box.checked=true;
  row.append(label);
  return row;
}
function renderProvisioning(){
  if(!provisioningBusy)clearProvisioningProgress();
  const questionnaire=$('setup-capabilities'),panel=$('provisioning-panel');
  if(!questionnaire&&!panel)return;
  const approved=!!state.environment?.approved,desktop=!api.remote;
  if(!approved||!desktop){questionnaire.hidden=true;if(panel)panel.hidden=true;return;}
  if(!provisioningPlanData){refreshProvisioningPlan().then(renderProvisioning);return;}
  const records=(provisioningPlanData.records||[]).filter(r=>r&&r.capability);
  const refusals=new Set((provisioningPlanData.refusals||[]).map(r=>r&&r.capability));
  // Install-time questionnaire: the user's answer IS the consent to choose.
  questionnaire.hidden=false;
  const list=$('setup-capability-list');
  if(list){
    list.replaceChildren();
    for(const rec of records)list.append(provisioningRow(rec));
    const go=$('setup-capabilities-go'),status=$('setup-capabilities-status');
    const boxes=()=>[...list.querySelectorAll('input[data-provision-capability]')];
    const update=()=>{if(go)go.disabled=provisioningBusy||!boxes().some(b=>b.checked&&!b.disabled);};
    for(const box of boxes())box.onchange=update;
    update();
    if(go)go.onclick=async()=>{
      const selected=boxes().filter(b=>b.checked&&!b.disabled).map(b=>b.dataset.provisionCapability);
      if(!selected.length)return;
      provisioningBusy=true;update();
      if(status)status.textContent='Saving choices…';
      try{
        await action('provisioning-select',{selected});
        for(const capability of selected){
          if(status)status.textContent='Preparing '+capability+'…';
          const result=await action('provisioning-provision',{capability});
          if(result&&result.cancelled){if(status)status.textContent=capability+': cancelled. Nothing was changed.';continue;}
          if(result&&result.receipt&&status)status.textContent=capability+': ready'+(result.receipt.reused?' (already on disk)':' (downloaded and verified)')+'.';
        }
        await refreshProvisioningPlan();
      }catch(e){if(status)status.textContent=e.message;}
      finally{provisioningBusy=false;renderProvisioning();}
    };
  }
  // After-the-fact prompt: any capability still missing (and not refused) gets
  // "model not available — download minimal and set up now?". Refusals persist.
  if(panel){
    const missing=records.filter(r=>r.gap==='provision'&&!refusals.has(r.capability));
    panel.hidden=!missing.length;
    if(missing.length){
      panel.replaceChildren(el('h3',null,'Model provisioning'));
      for(const rec of missing){
        const row=el('p');
        row.append(el('strong',null,(PROVISIONING_LABELS[rec.capability]||rec.capability)+': '),'model not available — download '+((rec.minimum&&rec.minimum.name)||'the minimal model')+' and set up now?');
        const yes=el('button',null,'Download minimal');yes.type='button';yes.disabled=provisioningBusy;
        yes.onclick=async()=>{provisioningBusy=true;renderProvisioning();try{const result=await action('provisioning-provision',{capability:rec.capability});if(result&&result.cancelled)notice(rec.capability+': cancelled.');await refreshProvisioningPlan();}catch(e){notice(e.message);}finally{provisioningBusy=false;renderProvisioning();}};
        const no=el('button',null,'Not now');no.type='button';no.disabled=provisioningBusy;
        no.onclick=async()=>{try{await action('provisioning-refuse',{capability:rec.capability});await refreshProvisioningPlan();}catch(e){notice(e.message);}renderProvisioning();};
        row.append(yes,no);
        panel.append(row);
      }
      panel.append(el('p','muted','Nothing downloads without your choice. Refusals are remembered.'));
    }
  }
}
function render(){renderProtectedStorage();window.InferintAutomations?.render({state,chatId,call:action,notice,openChat:async id=>{state=await action('bootstrap',{chatId:id});chatId=id;render();setView('chat');}});const storageNotice=$('storage-recovery-notice');if(storageNotice){storageNotice.hidden=!state.storageIssues?.length;storageNotice.textContent=state.storageIssues?.length?'Some saved updates need review. The last full checkpoint remains available. '+(api.remote?'Ask the person running Inferint to inspect preserved update files.':'Open the data folder to inspect the preserved update files.'):'';}window.InferintWorkflows?.render({state,chatId,call:action,notice,refresh:async()=>{state=await action('bootstrap');render();return state;}});window.InferintProjectChecks?.update(state.projectEvidenceStatus||{});window.InferintProjectMemory?.update(state.projectMemoryStatus||{});window.InferintProjectCode?.update(state.projectCodeStatus||{});window.InferintSprite?.selectionChanged();window.InferintBackup?.render(state.backupDestination,{eligible:!!state.environment?.approved||!!state.connections?.length});window.InferintConversationVoice?.selection({view,chatId,model:chat()?.model,connectionId:chat()?.connectionId});const visionIdentity=JSON.stringify([chatId,chat()?.connectionId,chat()?.model,state.connections.find(c=>c.id===chat()?.connectionId)?.base]);if(view==='speech'&&visionIdentity!==lastSpeechIdentity){lastSpeechIdentity=visionIdentity;window.InferintSpeech?.refresh();}if(view==='vision'&&visionIdentity!==lastVisionIdentity){lastVisionIdentity=visionIdentity;window.InferintVision?.refresh();}if(window.InferintMemory)InferintMemory.render($('memory-panel'),{runtime:state.capabilityRuntime,chatId,call:action,refresh:async()=>{state=await action('bootstrap');render();}});if(window.InferintWeb)InferintWeb.render($('web-research-panel'),{runtime:state.capabilityRuntime,chatId,call:action,refresh:async()=>{state=await action('bootstrap');render();},openChat:id=>{chatId=id;connectionId=chat()?.connectionId||connectionId;render();setView('chat');}});if($('execution-background'))$('execution-background').checked=!!state.executionBackground;if($('yolo-mode'))$('yolo-mode').checked=!!state.yolo;if($('yolo-status'))$('yolo-status').hidden=!state.yolo;if(composeOwner!==chatId){flushDraft();composeOwner=chatId;$('input').value=chat()?.composeDraft?.text||'';}window.InferintQueuedInput?.render({state,chatId,working:!!state.busyChatIds?.includes(chatId),call:action,notice});if(window.InferintChannels)window.InferintChannels.render($('channels-panel'),{call:action,notice,chats:state.chats||[]});if(window.InferintSources)window.InferintSources.render($('sources-panel'),{notice});if(window.InferintJourney)InferintJourney.render($('journey-panel'),{call:action,goToView:v=>setView(v),openLifecycle:()=>InferintLifecycle.open({call:action,profiles:state.profiles,refresh:async()=>{state=await action('bootstrap');render();}}).catch(e=>notice(e.message)),openAutomations:()=>{const b=document.getElementById('automations-open');if(b)b.click();}});const waiting=(state.taskAttention||[]).find(x=>x.chatId===chatId&&!x.retry);$('send').textContent=waiting?'Reply and resume':'Send ↑';$('compose-hint').textContent=waiting?'Your reply will continue this paused task':'Enter to send · Shift + Enter for a new line';working=!!state.busyChatIds?.includes(chatId);$('stop').hidden=!working;applyEnvironmentLayout();renderSelectors();renderEnvironmentStatus();renderHistory();renderTaskAttention();renderQueuedRun();renderMessages();renderRecovery();InferintSessions.render($('conversation-state'),chat(),state.sessionStates,action);InferintTasks.render($('task-record'),chat(),{call:action,working,workspace:state.taskWorkspaces?.[chat()?.taskRecord?.id],repository:state.taskRepositories?.[chat()?.taskRecord?.id],refresh:async()=>{state=await action('bootstrap');render();}});$('save-state').disabled=!chatId||working;$('export-session').disabled=!chatId||working;$('saved-states').disabled=!chatId;renderServers();renderProfiles();renderLogs();InferintCapabilityControls.render($('capability-controls'),{runtime:state.capabilityRuntime,call:action,openSource:id=>{if(!state.chats.some(c=>c.id===id))return;chatId=id;connectionId=chat()?.connectionId||connectionId;render();setView('chat');},refresh:async()=>{state=await action('bootstrap');render();}});InferintCapabilities.render($('capability-registry'),{entries:state.capabilities||[],connections:state.connections,call:action,refresh:async()=>{state=await action('bootstrap');render();}});$('toggle-files').textContent=state.extensions.files?'Disable files':'Enable files';$('toggle-web').textContent=state.extensions.web?'Disable web research':'Enable web research';$('platform-line').textContent=(state.platform?.os||'')+' · '+(state.platform?.arch||'');window.InferintComposer?.render();renderProvisioning();if(view==='health')renderHealth();}

$('lifecycle-setup').onclick=()=>InferintLifecycle.open({call:action,profiles:state.profiles,refresh:async()=>{state=await action('bootstrap');render();}}).catch(e=>notice(e.message));

// Phase 4 model swap routes (docs/plans/2026-12-28-model-provisioning.md):
// browse to a local model file and assess it before choosing, or jump to the
// currency research for recommendations. Desktop only; nothing is replaced
// without an explicit choice.
const modelSwapBtn=$('model-swap');
if(modelSwapBtn){
  modelSwapBtn.hidden=!!api.remote;
  modelSwapBtn.onclick=()=>{const panel=$('model-swap-panel');panel.hidden=!panel.hidden;};
  $('model-swap-browse').onclick=async()=>{
    const out=$('model-swap-assessment');
    try{
      out.textContent='Choosing a model file…';
      const file=await action('pick-runner-model');
      if(!file){out.textContent='';return;}
      out.textContent='Assessing…';
      const a=await action('provisioning-assess-file',{file});
      const fitText=a.memoryOK===null?'fit unknown':a.memoryOK?'fits this machine':'does not fit this machine';
      out.textContent=(a.format==='gguf'?'GGUF model':'Unknown format ('+a.format+')')+(a.architecture?' · architecture '+a.architecture:'')+' · '+provisioningGB(a.sizeBytes)+' · '+fitText+'. '+a.arithmetic+(a.capabilityGuess?' · likely '+a.capabilityGuess.capability+' (general knowledge)':'')+(a.headerError?' · header: '+a.headerError:'')+'. To use it with a managed runner, open Model servers and set it as the launch model.';
    }catch(e){out.textContent=e.message;}
  };
  $('model-swap-recommend').onclick=()=>{
    $('model-swap-panel').hidden=true;
    setView('health');
    notice('Choose a capability scope under Model currency to research current models and adopt a verified pick.');
  };
}

function bindSuggestions(){for(const b of document.querySelectorAll('[data-prompt]'))b.onclick=()=>{$('input').value=b.dataset.prompt;$('input').focus();};}

// A model choice applies to this thread and the shared primary selection.
// Keep the composer owner stable so drafts, attachments and project links survive.
async function switchModel(targetConnectionId,model){
 if(api.remote||modelSwitching)return;
 const owner=chatId,voiceWasActive=!!window.InferintConversationVoice?.state?.()?.active;
 if(working){notice('Finish or stop the active work before changing models.');renderSelectors();return;}
 modelSwitching=true;renderSelectors();notice('Switching to '+model+'…');
 try{
  await window.InferintConversationVoice?.stop();
  await window.InferintSpeech?.stopPlayback();
  await action('primary-select',{connectionId:targetConnectionId,model,...(owner?{chatId:owner}:{})});
  if(chatId===owner)connectionId=targetConnectionId;state=await action('bootstrap');
  notice('Using '+model+'. Conversation retained.'+(voiceWasActive?' Voice paused; start voice again when ready.':''));
 }catch(error){notice(error.message.replace(/^Error invoking remote method '[^']+': Error: /,''));}finally{modelSwitching=false;render();}
}
$('connection').onchange=()=>{const id=$('connection').value,c=availableConnections().find(c=>c.id===id);if(c?.models[0])switchModel(id,c.models[0].id);else renderSelectors();};
$('model').onchange=()=>{const c=connection();if(c)switchModel(c.id,$('model').value);};
$('mode-pin').onchange=async()=>{if(!chatId)return;try{await action('chat-mode-pin',{chatId,modePin:$('mode-pin').value});state=await action('bootstrap');render();}catch(e){notice(e.message);render();}};

$('new-chat').onclick=async()=>{if(modelSwitching)return;const c=connection();if(!c){setView('servers');notice('Discover a running server or add its URL first.');return;}try{chatId=await action('new-chat',{connectionId:c.id,model:$('model').value||c.models[0]?.id});setView('chat');state=await action('bootstrap');render();$('input').focus();}catch{}};

function imageDraftPrompt(imageMode){return imageMode==='ocr'?'Extract all text from this image verbatim. If it contains no text, describe what the image shows.':'Describe this image in detail. If the image contains text, transcribe it, then explain what it shows.';}
function isVisionBlockage(message){return /vision|resident|gemma|staged|qualified|image input/i.test(String(message||''));}
function showVisionActivation(reason){const box=$('vision-activation');if(!box)return;notice('');box.replaceChildren();
 box.append(el('strong',null,'Vision is not ready for this image'));
 box.append(el('p',null,String(reason||'The vision sidecar, model or adapter is not active.')));
 const how=el('p','muted');how.textContent='How to enable: run a resident model with image input — it activates automatically. Or enable local vision to use the on-device sidecar, or import a compatible vision profile under Images & reading. Your message stays ready in the composer; press Send again once vision is active.';
 box.append(how);
 box.append(el('p','muted','Declining is completely fine — vision simply stays off and nothing is lost. You can enable it any time under Images & reading.'));
 const enable=el('button',null,'Enable local vision');enable.type='button';enable.onclick=async()=>{try{await action('vision-enable',true);state=await action('bootstrap');render();notice('Local vision enabled. Press Send again to analyze the image. If assets are not staged yet, open Images & reading to import a vision model.');box.hidden=true;}catch(e2){notice(e2.message);}};
 const open=el('button',null,'Open image settings');open.type='button';open.onclick=()=>{box.hidden=true;setView('vision');};
 const dismiss=el('button',null,'No thanks — keep vision off');dismiss.type='button';dismiss.onclick=()=>{box.hidden=true;};
 box.append(enable,open,dismiss);box.hidden=false;}
const speechModes={auto:'Auto · conversational by default',dictation:'Transcription / dictation',conversation:'Conversational speech','read-aloud':'Read answers aloud'};
function showSpeechSetup(reason){const box=$('speech-activation');if(!box)return;box.replaceChildren();
 box.append(el('strong',null,'Speech setup needed'));
 box.append(el('p',null,String(reason||'Speech has not been set up on this machine yet. Enable it and prepare the local speech sources to use conversational speech, transcription and read-aloud.')));
 box.append(el('p','muted','Hardware selection is automatic: recognition and speaking models are matched to this machine (GPU headroom and memory are checked before loading), and preparation stages the compatible local candidates. Sources, devices and model profiles live under Voice & audio.'));
 box.append(el('p','muted','Declining is completely fine — speech simply stays off and nothing is lost. You can enable it any time under Voice & audio.'));
 const row=el('div','form-row'),label=el('label',null,'Preferred voice mode'),select=el('select');
 for(const [id,name] of Object.entries(speechModes)){const option=el('option',null,name);option.value=id;select.append(option);}
 const wanted=(state.uiPrefs||{}).voiceMode||'auto';
 for(const option of select.options)if(option.value===wanted)option.selected=true;
 select.onchange=()=>{const value=[...select.options].find(o=>o.selected)?.value||'auto';action('ui-prefs-set',{voiceMode:value}).then(prefs=>{state.uiPrefs=prefs;}).catch(e2=>notice(e2.message));};
 row.append(label,select);box.append(row);
 const prepare=el('button',null,'Enable and prepare speech');prepare.type='button';prepare.onclick=async()=>{try{await action('speech-enable',true);await action('speech-prepare',{chatId:null});state=await action('bootstrap');render();box.hidden=true;notice('Speech sources prepared. Voice conversation, dictation and read-aloud are ready.');}catch(e2){showSpeechSetup(e2.message);}};
 const open=el('button',null,'Open speech settings');open.type='button';open.onclick=()=>{box.hidden=true;setView('speech');};
 const dismiss=el('button',null,'No thanks — keep speech off');dismiss.type='button';dismiss.onclick=()=>{box.hidden=true;};
 box.append(prepare,open,dismiss);box.hidden=false;}
$('composer').onsubmit=async e=>{
 e.preventDefault();let text=$('input').value.trim();const hasImage=(window.InferintComposer?.attachmentIds()||[]).some(id=>chat()?.attachments?.find(a=>a.id===id)?.kind==='image');if(!text&&hasImage)text=imageDraftPrompt(window.InferintComposer?.imageMode()||'describe');if(!text||modelSwitching)return;$('vision-activation').hidden=true;let owner=chatId;
 if(working){try{if(window.InferintComposer?.attachmentIds().length)throw Error('Queued input currently supports text only; keep attachments for a new request');const kind=$('active-input-kind').value;if(kind==='adjust'&&chat()?.lastExecutionMode==='autonomous'&&!confirm('This correction must keep the accepted task scope, checks and permissions. Continue?'))return;const p={id:crypto.randomUUID(),chatId,kind,text,scopeUnchanged:true};await action('chat-input-add',p);$('input').value='';queueDraft();notice(kind==='adjust'?'Correction saved for the next safe boundary.':'Next request saved. It will start after the current work settles.');}catch(e){notice(e.message);}return;}
 try{
  const capture=window.InferintSpeech?.captureState();if(capture?.active||capture?.pending||capture?.finishing)throw Error('Finish or cancel dictation before sending');
  if(!chatId && state.secureStorage?.restartRequired){
   notice('Unlock your operating system password store, then use Retry and reopen before sending. No conversation was created.');
   $('protected-storage-retry')?.focus();
   return;
  }
  if(!chatId){const c=connection();if(!c)throw Error('Connect a model server first.');chatId=await action('new-chat',{connectionId:c.id,model:$('model').value||c.models[0]?.id});}
  owner=chatId;const attachmentIds=window.InferintComposer?.attachmentIds()||[],requestedMode="auto",imageMode=window.InferintComposer?.imageMode()||"describe";clearTimeout(draftTimer);queuedDraft=null;await persistDraft(draftPayload());working=true;$('send').disabled=true;
  const attention=!attachmentIds.length&&(state.taskAttention||[]).find(x=>x.chatId===owner&&!x.retry);
  if(attention?.pending&&requestedMode!=='chat'){working=false;render();InferintTasks.reply({chat:chat(),item:attention,initialAnswer:text,call:action,refresh:async()=>{state=await action('bootstrap');render();}});return;}
  const route=attention&&requestedMode!=='chat'?await action('task-answer',{chatId:owner,taskId:attention.taskId,attentionId:attention.id,answer:text}):await action('send',{id:owner,text,mode:requestedMode,attachmentIds,imageMode,sourceTools:!!window.InferintComposer?.sourceTools()});
  if(route.saved&&!route.started)notice('Reply saved. '+route.error);if(route.codingNote)notice(route.codingNote);
  if(route.kind==='research'&&route.reason)notice(route.reason);
  if(route.kind==='startup-setup'){working=false;await InferintLifecycle.open({call:action,profiles:state.profiles,refresh:async()=>{state=await action('bootstrap');render();}});
  }else if(['coding-setup','route-choice'].includes(route.kind)){
   state=await action('bootstrap');render();notice(route.kind==='route-choice'?'Choose Chat or Coding. Your request is saved.':'Coding setup is required. Your request is saved.');
   await InferintTasks.fromPrompt({chatId:owner,requestId:route.requestId,call:action,refresh:async()=>{state=await action('bootstrap');render();},onStarted:()=>{if(chatId===owner&&$('input').value.trim()===text)$('input').value='';}});
  }else{if(chatId===owner&&$('input').value.trim()===text){$('input').value='';await persistDraft(draftPayload());}state=await action('bootstrap');render();}
 }catch(error){working=false;if(hasImage&&isVisionBlockage(error?.message))showVisionActivation(error?.message);else notice(error.message);renderSelectors();window.InferintComposer?.render();}
};
// Speech invoked without setup opens the inline quick-setup card instead of
// only failing inside the Voice & audio panel.
window.addEventListener('inferint-speech-setup',event=>showSpeechSetup(event.detail&&event.detail.reason));
// Drag and drop attaches images/documents straight into the open conversation
// — the same pipeline as the picker, without leaving the chat.
window.addEventListener('dragenter',e=>{e.preventDefault();document.body?.classList.add('drag-drop');});
window.addEventListener('dragover',e=>{e.preventDefault();});
window.addEventListener('dragleave',e=>{if(!e.relatedTarget)document.body?.classList.remove('drag-drop');});
window.addEventListener('drop',async e=>{
 e.preventDefault();document.body?.classList.remove('drag-drop');
 const files=[...(e.dataTransfer?.files||[])];if(!files.length)return;
 try{
  if(!chatId){const c=connection();if(!c)throw Error('Connect a model server first.');chatId=await action('new-chat',{connectionId:c.id,model:$('model').value||c.models[0]?.id});setView('chat');}
  for(const file of files){const p=api.getPathForFile?.(file);if(!p)throw Error('The dropped file has no local path');await action('chat-attachment-add-file',{chatId,path:p});}
  state=await action('bootstrap');render();window.InferintComposer?.render();
 }catch(error){notice(error.message);}
});

document.addEventListener('coding-request-started',event=>{if(event.detail.chatId===chatId&&$('input').value.trim()===event.detail.text){$('input').value='';queueDraft();}});
$('input').addEventListener('input',queueDraft);
$('input').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('composer').requestSubmit();}};

$('stop').onclick=()=>action('stop',chatId).catch(()=>{});

$('rescan').onclick=()=>{discoveryReview=true;applyEnvironmentLayout();showSetup('existing');discoverEnvironment();};

$('connect-form').onsubmit=async e=>{e.preventDefault();try{connectionId=await action('connect',{base:$('base-url').value,key:$('api-key').value,protocol:$('server-protocol').value,modelHint:$('server-model-hint').value.trim()||undefined,compatibilityMode:$('server-fit-mode').value});$('api-key').value='';state=await action('bootstrap');render();}catch{}};

$('compact').onclick=async()=>{if(!chatId||working)return;try{await action('compact',chatId);}catch{};};

async function activateSession(result){state=await action('bootstrap');chatId=result.chatId;connectionId=chat()?.connectionId||connectionId;working=!!state.busyChatIds?.includes(chatId);render();setView('chat');notice(result.message||'Conversation restored.');}
async function openConversation(id){await InferintSessions.open({chatId:id,call:action,activate:activateSession});}
$('saved-states').onclick=()=>chatId&&openConversation(chatId);
$('save-state').onclick=()=>{if(!chat()||working)return;InferintSessions.save({chat:chat(),call:action,refresh:async result=>{state=await action('bootstrap');render();notice(result.native.status==='saved'?'Conversation and native state saved.':'Conversation saved. '+result.native.reason);},configure:async enabled=>{setView('health');if(enabled){const c=connection(),model=chat()?.model||$('model').value;controlDraft={session_cache_enabled:true};controlDirty=true;await reviewControl(c.base,model,'apply');}else notice('Enable or refresh scoped runner controls, then review Native conversation state storage.');}});};
$('export-session').onclick=()=>{if(!chat()||working)return;InferintSessions.export({chat,call:action,done:result=>notice('Session exported.'+(result.warnings.length?' '+result.warnings.join(' '):''))});};
$('import-session').onclick=async()=>{const c=connection();if(!c){notice('Select a destination connection before importing.');return;}try{const result=await action('session-import',{connectionId:c.id});if(result.cancelled)return;state=await action('bootstrap');render();await InferintSessions.open({chatId:result.chatId,call:action,activate:activateSession,fromBundle:true,importWarnings:result.warnings});}catch{}};
$('export').onclick=()=>chatId&&action('save-transcript',chatId).catch(()=>{});

$('open-data').onclick=()=>action('open-data').catch(()=>{});

// Conversation sorting + search. The chosen order persists via ui-prefs-set.
$('history-sort').onchange=async event=>{
 const value=event.target.value;
 state.uiPrefs={...(state.uiPrefs||{}),conversationSort:value};
 renderHistory();
 try{await action('ui-prefs-set',{conversationSort:value});}catch(e){notice(e.message);}
};
$('history-search').oninput=()=>renderHistory();

for(const name of ['files','web'])$('toggle-'+name).onclick=async()=>{const b=$('toggle-'+name);b.disabled=true;try{await action('extension',{name,enabled:!state.extensions[name]});}catch{}finally{b.disabled=false;}};
$('open-studio').onclick=()=>setView('studio');

$('pick-runner').onclick=async()=>{try{const p=await action('pick-executable');if(p)$('profile-command').value=p;}catch{}};

let runnerSetupDialog=null,runnerSetupBusy=false;
function runnerSetupNotice(message){if(runnerSetupDialog)runnerSetupDialog.querySelector('[role=status]').textContent=message;else notice(message);}
async function runProfile(profile,actionName){
 try{
  const setup=!!runnerSetupDialog;
  if(setup&&actionName==='start')runnerSetupNotice('Waiting for the server to load the model and answer a test prompt…');
  const result=await action('runner',{id:profile.id,action:actionName,setup});
  if(actionName==='stop'){runnerSetupNotice('Managed server stopped.');return;}
  if(result?.cancelled){runnerSetupNotice('Start cancelled. Your saved setup is retained.');return;}
  if(result?.started&&!state.environment?.approved){
   automaticDiscoveryPort=Number(new URL(result.base||profile.base).port);discoveryHasCandidates=false;
   runnerSetupDialog?.close();
   showSetup('existing');
   await discoverEnvironment(automaticDiscoveryPort);
   if(result.verified)$('discovery-state').textContent='Test reply from '+result.verified.model+' · '+result.verified.answer+' — '+$('discovery-state').textContent;
  }else if(result?.verified)runnerSetupNotice('Test reply · '+result.verified.answer);
 }catch(e){runnerSetupNotice(e.message);}
}
// Reuse the same profile editor and Start operation from ordinary first-run setup.
// Moving these nodes preserves one form and one source of launch authority.
api.onEvent(event=>{
 if(event.type==='setup-model-progress'){const d=event.data,pct=d&&typeof d==='object'?d.percent:d;if(runnerSetupDialog)runnerSetupNotice('Downloading model… '+pct+'%');else if(provisioningBusy)renderProvisioningProgress(d);}
 // Guided runtime install (master doc item 2, step 1): surface real progress
 // instead of a silent wait. Percent never leads the bytes actually written.
 if(event.type==='setup-install-runtime-progress'&&setupPage==='local'&&!runnerSetupDialog){
  const p=event.data||{};
  const label=p.phase==='download'?('Downloading server… '+p.percent+'%')
   :p.phase==='extract'?'Extracting server…'
   :p.phase==='verify'?'Verifying server files…'
   :p.phase==='install'?'Finishing install…'
   :p.phase==='done'?'Server verified and ready.':'';
  if(label)$('discovery-state').textContent=label;
 }
});
async function setupRunner(installedCommand){
 if(runnerSetupBusy||runnerSetupDialog)return;runnerSetupBusy=true;
 try{
  const command=installedCommand||await action('pick-executable');if(!command)return;
  const name=command.split(/[\\/]/).at(-1).replace(/\.exe$/i,''),cpp=/^llama[-_]?server$/i.test(name),ollama=/^ollama$/i.test(name);
  const dialog=el('dialog','session-dialog'),close=el('button',null,'Close'),status=el('p');status.setAttribute('role','status');dialog.id='runner-setup-dialog';
  dialog.append(el('h2',null,'Set up your inference server'),el('p',null,'Review the executable, endpoint and launch arguments. Some servers need a model or configuration file. The endpoint must match the server’s launch settings. Save the setup, then choose Start to review launching it.'),close,status);
  runnerSetupDialog=dialog;document.body.append(dialog);
  const advanced=$('profile-advanced'),wasOpen=advanced.open;
  advanced.open=!installedCommand;
  const nodes=[$('profile-list'),$('profile-form')],anchors=nodes.map(n=>{const a=document.createComment('runner setup home');n.before(a);return a;});
  nodes.forEach(n=>dialog.append(n));
  const model=el('button',null,'Choose GGUF model…');model.type='button';
  const chooser=el('section'),select=el('select'),info=el('p'),review=el('button',null,'Review or reuse model…'),cancel=el('button',null,'Cancel download');
  select.id='setup-model';select.setAttribute('aria-label','GGUF model');review.id='setup-model-review';
  review.disabled=cancel.hidden=true;
  chooser.append(model,select,info,review,cancel);
  dialog.insertBefore(chooser,$('profile-form'));
  let installing=false;
  const updateModel=()=>{chooser.hidden=$('profile-kind').value!=='llama.cpp';};
  const previousChange=$('profile-kind').onchange;$('profile-kind').onchange=updateModel;
  api.call('setup-model-list').then(list=>{
   for(const m of list){const option=el('option',null,m.name);option.value=m.id;select.append(option);}
   select.value=(list.find(m=>m.memoryOK&&m.diskOK)||list.at(-1)).id;
   select.onchange=()=>{
    const m=list.find(x=>x.id===select.value);
    info.textContent=[m.repo,'Q4_K_M',(m.downloadBytes/1048576).toFixed(1)+' MiB',m.license,m.fit,m.diskOK?'Disk space available':'Check free space before downloading'].join(' · ');
   };
   select.onchange();review.disabled=false;
  }).catch(e=>{info.textContent=e.message;});
  review.onclick=async()=>{
   installing=true;cancel.hidden=false;
   model.disabled=review.disabled=select.disabled=$('profile-form').inert=$('profile-list').inert=true;
   status.textContent='Checking for a verified local copy…';
   try{
    const result=await api.call('setup-install-model',select.value);
    if(!dialog.open)return;
    if(result.cancelled){status.textContent='No model changes made.';return;}
    setModel(result.file);
    status.textContent=(result.reused?'Reused':'Downloaded')+' verified model. Review and save your setup.';
   }catch(e){status.textContent=e.message;}
   finally{
    installing=false;cancel.hidden=true;
    if(dialog.open)model.disabled=review.disabled=select.disabled=$('profile-form').inert=$('profile-list').inert=false;
   }
  };
  cancel.onclick=()=>api.call('setup-cancel');
  const setModel=file=>{let args=JSON.parse($('profile-args').value||'[]');if(!Array.isArray(args)||args.some(x=>typeof x!=='string'))throw Error('Launch arguments must be a list of strings');const next=[];for(let i=0;i<args.length;i++){if(['--model','-m'].includes(args[i])){i++;continue;}if(!args[i].startsWith('--model=')&&!args[i].startsWith('-m='))next.push(args[i]);}$('profile-args').value=JSON.stringify(['--model',file,...next],null,2);};
  model.onclick=async()=>{try{const file=await action('pick-runner-model');if(file&&dialog.open)setModel(file);}catch(e){runnerSetupNotice(e.message);}};
  $('profile-form').reset();$('profile-command').value=command;$('profile-name').value=name;
  $('profile-kind').value=cpp?'llama.cpp':ollama?'ollama':'auto';
  $('profile-base').value=ollama?'http://127.0.0.1:11434':'http://127.0.0.1:8080';
  $('profile-args').value=JSON.stringify(cpp?['--host','127.0.0.1','--port','8080','--ctx-size','8192','--parallel','1']:ollama?['serve']:[],null,2);
  $('profile-environment').value=JSON.stringify(ollama?{OLLAMA_HOST:'127.0.0.1:11434'}:{},null,2);updateModel();
  // Restore the shared editor even when a hidden window delays the close event.
  const restore=()=>{
   if(dialog.open||runnerSetupDialog!==dialog)return;
   observer.disconnect();
   if(installing)api.call('setup-cancel');
   advanced.open=wasOpen;
   nodes.forEach(node=>node.inert=false);
   $('profile-form').reset();
   nodes.forEach((node,i)=>anchors[i].replaceWith(node));
   $('profile-kind').onchange=previousChange;
   runnerSetupDialog=null;
   dialog.remove();
   renderProfiles();
  };
  const observer=new MutationObserver(restore);
  observer.observe(dialog,{attributes:true,attributeFilter:['open']});
  dialog.addEventListener('close',restore,{once:true});
  close.onclick=()=>dialog.close();renderProfiles();dialog.showModal();
 }catch(e){$('discovery-state').textContent=e.message;}finally{runnerSetupBusy=false;}
}
$('setup-runner').onclick=()=>setupRunner();
let installingRuntime=false;
$('setup-install').onclick=async()=>{
 if(installingRuntime||runnerSetupBusy||runnerSetupDialog)return;
 installingRuntime=true;
 const revision=fitRevision;
 $('setup-runner').disabled=$('setup-install').disabled=true;
 $('discovery-state').textContent='Review the installation. After approval Inferint downloads and verifies the server…';
 try{
  const result=await api.call('setup-install-runtime');
  if(revision!==fitRevision||setupPage!=='local')return;
  if(result.cancelled){$('discovery-state').textContent='Installation cancelled.';return;}
  $('setup-install').textContent='Use installed llama.cpp';
  $('discovery-state').textContent='Verified llama.cpp is ready. Choose a GGUF model to continue.';
  // Guided upgrade/rollback (item 2): older verified runtimes are kept beside
  // the new one; name them so the rollback path is visible, never hidden.
  try{
   const inv=await api.call('setup-runtime-list');
   const kept=(inv.installed||[]).filter(r=>r.version!==inv.target.version);
   if(kept.length)$('discovery-state').textContent+=' Older runtimes kept for rollback: '+kept.map(r=>r.version+(r.verified===true?' (verified)':r.verified===false?' (damaged: '+r.reason+')':' (structure OK)')).join(', ')+'.';
  }catch{}
  await setupRunner(result.executable);
 }catch(e){
  if(revision===fitRevision){
   $('setup-install').textContent='Retry installation…';
   $('discovery-state').textContent=e.message.replace(/^Error invoking remote method '[^']+': Error: /,'');
  }
 }finally{
  installingRuntime=false;
  $('setup-runner').disabled=$('setup-install').disabled=false;
 }
};
$('profile-form').onsubmit=async e=>{e.preventDefault();try{const args=JSON.parse($('profile-args').value||'[]'),environment=JSON.parse($('profile-environment').value||'{}');await action('save-profile',{name:$('profile-name').value,command:$('profile-command').value,base:$('profile-base').value,runnerKind:$('profile-kind').value,args,environment,recover:$('profile-recover').checked});$('profile-form').reset();state=await action('bootstrap');render();runnerSetupNotice('Launch profile saved. Choose Start above when ready.');}catch(e){runnerSetupNotice(e.message);}};

let frame=null;api.onEvent(event=>{if(event.type==='task-attention-open'){openTaskAttention(event.data).catch(e=>notice(e.message));return;}if(event.type==='state'){state=event.data;const c=chat();if(c&&!state.busyChatIds?.includes(c.id)){working=false;$('stop').hidden=true;}render();}if(event.type==='environment'){state.environment=event.data;applyEnvironmentLayout();renderEnvironmentStatus();renderSelectors();if(view==='health')renderHealth();}if(event.type==='chat-update'){if(state.chats.some(c=>c.id===event.data.chat.id)){InferintChatState.messages(state,event.data);if(chatId===event.data.chat.id)renderMessages();}return;}if(event.type==='delta'){const c=state.chats.find(c=>c.id===event.data.chatId),m=c?.messages.find(m=>m.id===event.data.id);if(m){if(event.data.text)m.content+=event.data.text;if(event.data.reasoning)m.reasoning=(m.reasoning||'')+event.data.reasoning;}if(event.data.chatId===chatId&&!frame)frame=requestAnimationFrame(()=>{frame=null;renderMessages();});}if(event.type==='error'){working=false;$('stop').hidden=true;notice(event.data.message);renderSelectors();}if(event.type==='logs'){state.logs=event.data;if(view==='logs')renderLogs();}if(event.type==='settings-progress'){showSettingsStage(event.data);renderTransactionHistory();}if(event.type==='progress'){if(view==='health')contextPanel.refresh();$('compression').hidden=false;$('progress-label').textContent=event.data.label;$('progress').value=event.data.percent;}});

function initialSelection(s){
 const primary=s.primarySelection;
 const selected=api.remote?s.chats[0]:primary?s.chats.find(c=>c.connectionId===primary.connectionId&&c.model===primary.model):s.chats[0];
 return {chatId:selected?.id||null,connectionId:primary?.connectionId||selected?.connectionId||s.connections[0]?.id||null};
}
action('bootstrap').then(s=>{state=s;({chatId,connectionId}=initialSelection(s));window.InferintTheme?.init(action,s.uiPrefs||{});syncThemeSelect();render();}).catch(()=>{});
function syncThemeSelect(){const select=$('theme-mode');if(select&&window.InferintTheme)select.value=window.InferintTheme.mode;}
$('theme-mode')?.addEventListener('change',event=>{window.InferintTheme?.set(event.target.value).catch(()=>{});});





let settingsEditing=null,settingsPreview=null;

function showSettingsStage(data){let panel=$('settings-stage');if(!panel){panel=el('div','advice');panel.id='settings-stage';$('settings-editor').prepend(panel);}panel.textContent='Transaction: '+data.stage+(data.error?' — '+data.error:'');}

async function openRunnerSettings(id){try{const schema=await action('runner-schema',id);settingsEditing={id,schema,controls:new Map()};settingsPreview=null;const panel=$('settings-editor');panel.hidden=false;panel.replaceChildren(el('h3',null,'Runner settings'),el('p',null,'Adapter: '+schema.kind+' · runner version: '+(schema.runnerVersion==null?'unknown':typeof schema.runnerVersion==='string'?schema.runnerVersion:JSON.stringify(schema.runnerVersion))+' · '+schema.schemaVersion));panel.append(el('p','muted',schema.owned?'Changes are archived, applied to this owned runner, verified, and rolled back on failure.':'Read-only preview. Start this Inferint-managed profile before applying changes.'));

for(const f of schema.settings){const row=el('div','setting-row');const definition=InferintSettingHelp.decorate({...f,scope:'reload',observedLabel:f.source?.runtime||f.source?.configuration||'Runtime value unknown',rangeSource:f.validRange?.source,available:f.editable!==false,compatibility:{status:'conditional',reason:f.support||'Adapter-defined setting; startup verification required'}});row.append(el('strong',null,definition.label),InferintSettingTooltips.button(definition,()=>({value:settingsEditing?.controls.get(f.id)?.toggle.checked?Number(settingsEditing.controls.get(f.id).input.value):f.current,readOnly:!schema.owned})),el('small',null,f.id+' · '+f.provenance));const values=el('div','setting-values');for(const [label,value]of [['Observed',f.current],['Configured',f.configured],['Inferred default',f.inferredDefault],['User override',f.userOverride]])values.append(el('span',null,label+': '+(value==null?'unknown / unset':String(value))));row.append(values);

if(f.editable){let input;if(f.type==='enum'){input=el('select');const unknown=el('option',null,'Unknown — leave unchanged');unknown.value='';input.append(unknown,...f.validRange.options.map(value=>{const o=el('option',null,value);o.value=value;return o;}));}else{input=el('input');input.type='number';input.min=f.validRange.min;input.max=f.validRange.max;input.step=1;input.placeholder='Unknown — leave unchanged';}if(f.effective!=null)input.value=f.effective;const toggle=el('input');toggle.type='checkbox';toggle.disabled=!schema.owned;input.disabled=!schema.owned;const label=el('label','check');label.append(toggle,el('span',null,'Change this setting'));row.append(label,input,el('small',null,f.validationRule+' · '+(f.validRange.source||'')),el('p','muted',f.resourceEstimate.description));settingsEditing.controls.set(f.id,{toggle,input,type:f.type});}

const details=el('details');details.append(el('summary',null,'Source and verification details'),el('pre',null,JSON.stringify({source:f.source,runnerVersion:f.runnerVersion,restartScope:f.restartScope,support:f.support,resourceEstimate:f.resourceEstimate},null,2)));row.append(details);panel.append(row);}

const preview=el('button','primary','Review changes');preview.disabled=!schema.owned||!schema.settings.some(s=>s.editable);preview.onclick=previewRunnerSettings;panel.append(preview);panel.scrollIntoView({behavior:'smooth',block:'start'});}catch{}}

async function previewRunnerSettings(){if(!settingsEditing)return;const patch={};for(const [id,c]of settingsEditing.controls)if(c.toggle.checked){if(c.input.value===''){notice('Choose a value for each checked setting.');return;}patch[id]=c.type==='integer'?Number(c.input.value):c.input.value;}try{settingsPreview=await action('preview-settings',{id:settingsEditing.id,patch});let box=$('settings-review');if(!box){box=el('div','card');box.id='settings-review';$('settings-editor').append(box);}box.replaceChildren(el('h3',null,'Review before restart'));for(const change of settingsPreview.changes)box.append(el('p',null,change.label+': '+(change.from??'unknown')+' → '+change.to));for(const warning of settingsPreview.warnings)box.append(el('div','advice warning',warning));box.append(el('p','muted','Validate → archive → stop owned process → launch → verify health and model identity → commit. Failure restores the archived version.'));const apply=el('button','primary','Apply and restart…');apply.onclick=async()=>{apply.disabled=true;try{const result=await action('apply-settings',settingsPreview.token);if(!result.cancelled){notice('Settings committed after verification.');await openRunnerSettings(settingsEditing.id);}}catch{}finally{apply.disabled=false;}};box.append(apply);}catch(e){notice(e.message);}}

function renderTransactionHistory(){const rows=state.transactions||[];const box=$('settings-history');box.hidden=!rows.length;if(!rows.length)return;box.replaceChildren(el('h3',null,'Settings transactions'));for(const t of rows){const row=el('div','setting-row');row.append(el('strong',null,t.stage),el('small',null,t.id+' · '+(t.updated||'')));if(t.error)row.append(el('p',null,t.error));if(t.rollbackError)row.append(el('p',null,'Rollback: '+t.rollbackError));box.append(row);}}



let setupPage='choices',setupSaving=false;
let fitRevision=0;
async function showHardwareFit(){
 const revision=++fitRevision,panel=$('setup-fit');
 panel.textContent='Checking available memory and disk space…';
 const size=n=>n==null?'unknown':n>=1073741824?(n/1073741824).toFixed(1)+' GiB':Math.ceil(n/1048576)+' MiB';
 try{
  const info=await api.call('setup-hardware-fit');
  if(revision!==fitRevision||setupPage!=='local')return;
  const model=info.options[0];
  const help={unknown:'Some hardware or storage details are unavailable. Choose an installed server manually and check its requirements.',disk:'Low disk space. Free space on the profile drive or choose a server with an existing model.',memory:'Available memory is low. Close other apps or connect to a running server.'};
  const capacity=[size(info.ram)+' RAM available',size(info.disk)+' free on profile drive'];
  if(info.topology==='dedicated')capacity.push(size(info.vram)+' dedicated GPU memory free');
  if(info.topology==='shared')capacity.push('GPU shares system memory');
  panel.replaceChildren(el('strong',null,model?'Suggested model · '+model.name:'Manual setup'),el('p','muted',capacity.join(' · ')));
  if(model){
  const description=m=>'Q4_K_M · '+size(m.downloadBytes)+' model download · about '+size(m.memoryBytes)+(m.device==='gpu'?' GPU memory':' RAM');
  panel.append(el('p',null,description(model)));
  const details=el('details');
  details.append(el('summary',null,'Hardware and other options'));
  details.append(el('p',null,info.cpu+' · '+info.arch));
  details.append(el('p',null,model.device==='gpu'?'Use a llama.cpp build with support for your '+model.vendor+' GPU. Accelerator support still needs verification.':'Start with llama.cpp on CPU. GPU support depends on your server build.'));
  details.append(el('p','muted','Estimates assume GGUF Q4_K_M, one chat and 8,192 tokens of context. Larger contexts need more memory. Server downloads are separate.'));
  for(const other of info.options.slice(1))details.append(el('p',null,other.name+' · '+description(other)));
  panel.append(details);
  }else panel.append(el('p',null,help[info.reason]));
  if(Array.isArray(info.capabilities)&&info.capabilities.length){
  const caps=el('details');
  caps.append(el('summary',null,'What fits per capability'));
  caps.append(el('p','muted','One representative model per capability, sized against the memory and disk above. These are advisory estimates that improve as Inferint measures this machine — never a hard limit.'));
  for(const c of info.capabilities)caps.append(el('p',null,c.scope+': '+c.name+' · '+size(c.sizeBytes)+(c.speedClass?' · '+c.speedClass:'')+' · '+(c.status==='fits'?'fits here':c.status==='too-large'?'too large here':'unknown')));
  panel.append(caps);
  }
 }catch{
  if(revision===fitRevision&&setupPage==='local')panel.textContent='Hardware check unavailable. Choose an installed server manually.';
 }
}
function showSetup(page){
 if(setupSaving&&page!=='choices')return;
 if((setupPage==='existing' && page!=='existing')||setupSaving||installingRuntime)action('setup-cancel').catch(()=>{});
 setupPage=page;
 if(page==='local')showHardwareFit();else fitRevision++;
 $('setup-remote-page').reset();
 $('setup-api-options').open=false;
 $('setup-key').value='';
 $('port-form').reset();
 $('discovery-state').textContent='';
 $('setup-options').open=false;
 $('setup-choices').hidden=page!=='choices';
 $('setup-options').hidden=page!=='choices';
 $('setup-nav').hidden=page==='choices';
 for(const mode of ['local','existing','remote'])$('setup-'+mode+'-page').hidden=mode!==page;
 $('setup-title').textContent={choices:'Welcome to Inferint',local:'Set up AI on this computer',existing:'Find a running server',remote:'Connect to a remote server'}[page];
 $('onboarding').scrollTop=0;
 $('setup-title').focus();
 if(page==='remote')$('setup-address').focus();
 if(page!=='existing'){
  automaticDiscoveryPort=undefined;
  $('discovery-results').replaceChildren();
 }
}
$('setup-local').onclick=$('setup-existing-local').onclick=()=>showSetup('local');
$('setup-existing').onclick=()=>{showSetup('existing');discoverEnvironment();};
$('setup-remote').onclick=()=>showSetup('remote');
$('setup-back').onclick=$('setup-cancel').onclick=()=>{if(discoveryReview)$('cancel-discovery').click();else showSetup('choices');};
$('setup-remote-page').onsubmit=async e=>{
 e.preventDefault();
 if(setupSaving||setupPage!=='remote')return;
 const base=$('setup-address').value.trim();
 if(!/^https:\/\//i.test(base)){ $('discovery-state').textContent='Enter an HTTPS server address.';return; }
 let retryField=null;
 setupSaving=true;
 const controls=[...e.currentTarget.elements];
 controls.forEach(n=>n.disabled=true);
 $('discovery-state').textContent='Checking server…';
 try{
  const saved=await action('connect',{base,key:$('setup-key').value,protocol:$('setup-protocol').value,modelHint:$('setup-model-hint').value.trim()||undefined,firstRun:true});
  if(!saved)return;
  if(saved.problem){
   if(setupPage==='remote'){
    $('discovery-state').textContent=saved.message;
    if(saved.problem==='protocol'||saved.problem==='model'){
     $('setup-api-options').open=true;
     retryField=saved.problem==='model'?'setup-model-hint':'setup-protocol';
    }else retryField=saved.problem==='key'?'setup-key':'setup-address';
   }
   return;
  }
  connectionId=saved;
  chatId=null;discoveryReview=false;
  state=await action('bootstrap');render();setView('chat');
 }catch(error){if(setupPage==='remote')$('discovery-state').textContent=error.message.replace(/^Error invoking remote method '[^']+': Error: /,'');}
 finally{$('setup-key').value='';controls.forEach(n=>n.disabled=false);setupSaving=false;if(retryField)$(retryField).focus();}
};
let discoveryReview=false,discoveryBusy=false,discoveryHasCandidates=false,automaticDiscoveryPort;

function applyEnvironmentLayout(){const approved=!!state.environment?.approved;const remotePending=(state.capabilities||[]).some(c=>c.pendingCall?.status==='needs_review')||(state.executionOwnership||[]).some(item=>!item.running)||!!state.capabilityRuntime?.recovery?.blocked||!!state.capabilityRuntime?.queues?.attention?.length||!!state.capabilityRuntime?.web?.jobs?.some(j=>j.pending.length||j.resumeReady);const onboarding=(!approved&&!state.taskAttention?.length&&!remotePending)||discoveryReview;document.body.dataset.onboarding=String(onboarding);$('onboarding').hidden=!onboarding;$('cancel-discovery').hidden=!approved;for(const n of document.querySelectorAll('nav button[data-view]')){const item=n.closest('.nav-item')||n;item.hidden=!state.advancedMode&&!['chat','servers','health','web','memory','speech','vision','cowork','settings'].includes(n.dataset.view)&&!navPins.includes(n.dataset.view);}$('advanced-toggle').textContent=state.advancedMode?'Hide advanced settings':'Show advanced settings';$('new-chat').hidden=!approved;if(!state.advancedMode&&!['chat','servers','health','web','memory','speech','vision','cowork','settings'].includes(view)&&!navPins.includes(view))setView('chat');}

function renderEnvironmentStatus(){const env=state.environment,stage=env?.connectionState||'unapproved';$('connection-status').textContent=stage==='connected'?'Environment connected':stage==='needs-review'?'Model changed — confirm environment':stage==='offline'?'Model server offline':'No environment approved';$('connection-status').classList.toggle('offline',['offline','needs-review'].includes(stage));}

async function discoverEnvironment(port){if(discoveryBusy)return;if(setupPage!=='existing')showSetup('existing');automaticDiscoveryPort=port;discoveryBusy=true;discoveryHasCandidates=false;$('port-form').querySelector('button').disabled=true;$('discover-environment').disabled=true;$('discovery-results').replaceChildren();$('discovery-state').textContent='Looking for running inference servers and inspecting hardware…';try{const result=await action('discover',port===undefined?{}:{port});if(setupPage==='existing')showDiscoveryResults(result);}catch(e){if(setupPage!=='existing')return;$('discovery-state').textContent=e.message;$('port-form').hidden=false;}finally{discoveryBusy=false;$('port-form').querySelector('button').disabled=false;$('discover-environment').disabled=false;}}

function showDiscoveryResults(result){discoveryHasCandidates=result.candidates.some(c=>c.runner.models.length);$('discovery-state').textContent=(result.candidates.length?'Server detected. Review and confirm the environment.':'No running inference server found yet. Set up a local server or check a specific port. We will check again automatically.')+(result.limited?' Some listening endpoints were outside this bounded check; enter a port to check one directly.':'');$('port-form').hidden=false;$('discovery-results').replaceChildren();for(const c of result.candidates){const card=el('article','card');card.append(el('h3',null,c.runner.kind+' · '+c.endpoint.base),el('p',null,c.runner.models.length?'Model: '+c.runner.models.map(m=>m.id).join(', '):'Server found; no model is listed yet. Load or select a model in the server, then Inferint will check again.'));const availability=c.process.arguments.value===null?'Process metadata is unavailable. You can connect read-only; launch flags will remain unknown.':'Process launch metadata captured; credentials redacted.';card.append(el('p','muted',availability));const detail=el('details');detail.append(el('summary',null,'Review captured process, configuration, hardware and sources'),el('pre',null,JSON.stringify({runner:c.runner,process:c.process,configuration:c.configuration,hardware:c.hardware,verification:c.verification,management:c.management},null,2)));card.append(detail);const approve=el('button','primary','Confirm this environment');approve.disabled=!c.runner.models.length;approve.onclick=async()=>{approve.disabled=true;try{const environment=await action('approve-environment',c.id);state=await action('bootstrap');state.environment=environment;discoveryReview=false;const connection=state.connections.find(x=>x.base===environment.approved.endpoint.base);connectionId=connection?.id;chatId=state.chats.find(x=>x.connectionId===connectionId)?.id||null;render();setView('chat');notice('Read-only environment approved. Inferint has not been granted process control.');}catch(e){if(setupPage==='existing')$('discovery-state').textContent=e.message;}finally{approve.disabled=false;}};card.append(approve);$('discovery-results').append(card);}}

// Retry only while first-run setup is waiting. Preserve candidates during review
// and leave an approved environment and its conversations on their chosen server.
setInterval(()=>{if(setupPage==='existing'&&!document.hidden&&!state.environment?.approved&&!discoveryBusy&&!discoveryHasCandidates&&!runnerSetupBusy&&!runnerSetupDialog)discoverEnvironment(automaticDiscoveryPort);},15000);

$('discover-environment').onclick=()=>discoverEnvironment();$('port-form').onsubmit=e=>{e.preventDefault();discoverEnvironment(Number($('runner-port').value));};$('cancel-discovery').onclick=()=>{showSetup('choices');discoveryReview=false;applyEnvironmentLayout();};$('advanced-toggle').onclick=async()=>{const turningOn=!state.advancedMode;try{await action('advanced-mode',turningOn);if(turningOn)setView('journey');}catch{}};



let controlEpoch=0,controlReviewId=0;
let controlInvalid=new Set(),controlDraft={},controlPanelKey=null,controlDirty=false,controlRevision=null;

function modelReport(c,model,view){
 const entry=c.models?.find(m=>m.id===model);
 const props=c.kind==='llama.cpp'&&entry&&(c.props?.model_alias?c.props.model_alias===model:c.models.length===1)?c.props:null;
 const profile=entry?.profile;
 const details=el('details','model-report');
 const facts=[];
 const add=(label,value)=>{if(value!=null)facts.push(el('p','muted',label+' · '+value));};
 add('Server build',c.version);
 if(entry?.lmstudio){
  add('LM Studio API','v1');
  add('Model key',entry.lmstudio.key);
  add('Instance',entry.lmstudio.instance);
  add('State',lmStatus(entry));
 }
 if(entry?.ollama){
  const info=entry.ollama;
  add('Ollama',ollamaStatus(entry));
  add('Architecture',info.architecture);
  add('Quantization',info.quantization);
  add('Model context limit',info.modelLimit);
  add('Reported capabilities',info.capabilities?.join(', '));
  if(info.loadedBytes!=null)add('Loaded memory',Math.round(info.loadedBytes/1048576)+' MiB');
  if(info.vramBytes!=null)add('VRAM',Math.round(info.vramBytes/1048576)+' MiB');
  for(const [key,value] of Object.entries(info.configured||{}))add('Configured '+key,value);
 }
 add('Model context limit reported',entry?.advertised?.max_context_length??entry?.advertised?.max_model_len??entry?.advertised?.context_length);
 add('Output token limit reported',entry?.advertised?.max_output_tokens);
 const supported=entry?.advertised?.supported_parameters;
 if(Array.isArray(supported))add('Advertised request parameters',supported.filter(x=>typeof x==='string').join(', '));
 add('Active context per slot',view?.observation?.captured?.context??entry?.context??props?.default_generation_settings?.n_ctx);
 add('Concurrent slots',view?.observation?.captured?.values?.parallel??props?.total_slots);
 add('Training context (model metadata)',entry?.metadata?.n_ctx_train);
 add('Parameters',entry?.metadata?.n_params);
 add('Vocabulary',entry?.metadata?.n_vocab);
 add('Quantization',entry?.metadata?.ftype);
 add('Tool support reported',profile?.tools);
 for(const [source,fields] of [['Input',props?.modalities],['Chat template',props?.chat_template_caps]]){
  for(const [name,value] of Object.entries(fields||{})){
   if(typeof value==='boolean')add(source+' · '+name.replace(/^supports_/,'').replaceAll('_',' '),value?'Yes':'No');
   if(name==='reasoning_effort_levels'&&Array.isArray(value)&&value.length)add('Reasoning levels',value.join(', '));
  }
 }
 const params=props?.default_generation_settings?.params||{};
 const defaults=Object.entries(params);
 if(!facts.length&&!defaults.length)return null;
 details.append(el('summary',null,'Model capabilities and server defaults · '+model),...facts);
 if(defaults.length){
  details.append(el('h3',null,'Reported generation defaults'));
  for(const [id,value] of defaults){
   const field=view?.settings?.find(d=>d.id===id&&d.scope==='next-request');
   const scope=field?.available===false?field.compatibility?.reason||'Unavailable':field?'Next request':'Reported only';
   const shown=typeof value==='number'||typeof value==='boolean'?String(value):id==='samplers'&&Array.isArray(value)?value.join(', '):'Reported';
   details.append(el('p','muted',id+' · '+shown+' · '+scope));
  }
 }
 return details;
}

function renderControlPanel(){const c=connection(),model=chat()?.model||$('model').value,panel=$('runner-control-panel');const key=c&&model?c.base+'|'+model:null;
if(key!==controlPanelKey){
 controlEpoch++;
 panel.resourceController?.stop();
 panel.resourceController=null;
 panel.nativeSettingsController?.stop();
 panel.nativeSettingsController=null;
controlDraft={};controlInvalid.clear();controlDirty=false;controlPanelKey=key;controlRevision=null;}
if(!key){panel.hidden=true;return;}
panel.hidden=false;
const epoch=controlEpoch;
const v=(state.runnerControls||[]).find(v=>v.base===c.base&&v.model===model)??(state.runnerControls||[]).find(v=>v.base===c.base&&(v.observation?.captured?.instanceId===model||v.observation?.captured?.modelKey===model));const revision=JSON.stringify({control:v?{...v,observation:{...v.observation,at:undefined}}:{key},staging:c.adapter?.staging,defaults:c.props?.default_generation_settings,model:c.models?.find(m=>m.id===model)?.profile,ollama:c.models?.find(m=>m.id===model)?.ollama});const status=v?.locked?'Applying — new requests paused':v?.observation?.online===false?'Offline / stale':v?.observation?.conflicts?.length?'External changes detected':v?.observation?.captured?.loaded===false?'Model unloaded — saved configuration retained':v?.status||'Read-only';if($('control-status'))$('control-status').textContent=status;InferintControlWidgets.setLocked(panel,!!v?.locked||v?.observation?.online===false);if(revision===controlRevision||controlDirty||panel.nativeSettingsController?.target===key&&panel.nativeSettingsController.dirty)return;controlRevision=revision;const reportOpen=!!panel.querySelector('.model-report')?.open;panel.replaceChildren(el('h2',null,'Runner controls'));const line=el('p','muted',status);line.id='control-status';panel.append(line);
const report=modelReport(c,model,v);
if(report){report.open=reportOpen;panel.append(report);}
const local=['localhost','127.0.0.1','[::1]'].includes(new URL(c.base).hostname);
const canManage=local&&state.environment?.approved?.endpoint?.base===c.base;
function accessButton(label,requestOnly){
 const button=el('button',requestOnly?'primary':null,label);
 button.onclick=async()=>{
  button.disabled=true;
  try{
   const result=await action('control-enable',{base:c.base,model,requestOnly});
   if(result?.cancelled||epoch!==controlEpoch)return;
   const next=await action('bootstrap');
   if(epoch!==controlEpoch)return;
   state=next;controlRevision=null;controlDirty=false;controlDraft={};controlInvalid.clear();render();
  }catch(e){if(epoch===controlEpoch)notice(e.message);}
  finally{button.disabled=false;}
 };
 return button;
}

panel.nativeSettingsController?.stop();if(c.adapter?.staging&&window.InferintResources?.mountNative){const native=el('section','card');panel.append(native);panel.nativeSettingsController=InferintResources.mountNative(native,{call:action,base:c.base,model,catalog:c.adapter.staging});}
if(!v?.authorized){
 panel.append(el('p','muted','Tune this model for your next message. Server defaults stay unchanged.'),accessButton('Tune requests',true));
 if(canManage)panel.append(accessButton('Enable scoped controls',false));
 return;
}
if(v.requestOnly&&canManage)panel.append(accessButton('Enable local runner controls',false));
if(!v.requestOnly&&v.observation?.online===false)panel.append(accessButton('Re-authorize current runner…',false));
panel.append(el('p','muted',v.scope+' · '+v.cachePolicy));if(v.observation?.error)panel.append(el('div','advice warning',v.observation.error));if(v.observation?.conflicts?.length)panel.append(el('div','advice warning','Outside changes differ from your last requested values. Refresh and review before applying.'));

const defaults=c.kind==='ollama'?c.models.find(m=>m.id===model)?.ollama?.configured||{}:c.kind==='llama.cpp'&&(c.props?.model_alias?c.props.model_alias!==model:c.models.length!==1)?{}:c.props?.default_generation_settings?.params||c.props?.default_generation_settings||{};panel.append(InferintControlWidgets.render(v.settings,{reloadScope:v.scope,overrides:v.overrides,values:v.observation?.captured?.values,defaults,locked:!!v.locked||v.observation?.online===false,onChange:(id,value,{valid})=>{if(valid)controlInvalid.delete(id);else controlInvalid.add(id);if(value===undefined)delete controlDraft[id];else controlDraft[id]=value;controlDirty=Object.keys(controlDraft).length>0||controlInvalid.size>0;panel.resourceController?.schedule();}}));const buttons=el('div','profile-actions');const review=el('button','primary','Review selected changes');review.disabled=v.locked;review.onclick=()=>reviewControl(c.base,model,'apply');buttons.append(review);for(const actionName of v.actions){
 if(c.kind==='ollama'){
  const resident=v.observation?.captured?.loaded;
  if(!v.observation?.online||typeof resident!=='boolean'||(actionName==='load')===resident)continue;
 }
 const b=el('button',null,actionName==='reload'?(c.kind==='ollama'?'Reload model':'Reload / restart model'):actionName==='unload'?'Unload model':'Load model');b.disabled=v.locked;b.onclick=()=>reviewControl(c.base,model,actionName);buttons.append(b);}if(!v.requestOnly&&canManage)buttons.append(accessButton('Re-authorize after review',false));const refresh=el('button',null,'Refresh / discard draft');refresh.onclick=async()=>{controlDirty=false;controlDraft={};controlInvalid.clear();controlRevision=null;await action('control-refresh');if(epoch!==controlEpoch)return;const next=await action('bootstrap');if(epoch!==controlEpoch)return;state=next;render();};buttons.append(refresh);panel.append(buttons);const reviewBox=el('div');reviewBox.id='control-review';panel.append(reviewBox);if(!v.requestOnly&&window.InferintResources){panel.resourceController?.stop();const resources=el('section');panel.append(resources);panel.resourceController=InferintResources.mount(resources,{call:action,base:c.base,model,chatId,getPatch:()=>({...controlDraft}),controls:panel,onResult:r=>{review.disabled=!!v.locked||r.feasibility==='infeasible';}});}}

async function reviewControl(base,model,actionName){
 const epoch=controlEpoch,reviewId=++controlReviewId;
 const current=()=>epoch===controlEpoch&&reviewId===controlReviewId&&controlPanelKey===base+'|'+model;
 const refresh=async()=>{
  if(!current())return;
  const next=await action('bootstrap');
  if(current()){state=next;render();}
 };
 try{const requested=InferintControlActions.preview(actionName,controlDraft,controlInvalid.size);const p=await action('control-preview',{base,model,...requested});if(!current())return;const box=$('control-review');if(!box)return;box.replaceChildren(el('h3',null,'Review '+actionName),el('p','muted',p.scope+' · '+p.conversationCount+' conversations will be checkpointed'),el('pre',null,JSON.stringify({'Next request':p.generation,...(p.disruptive?{[p.scope]:p.changes}:{}),before:p.before,warnings:p.warnings},null,2)),el('p','muted',p.note));const apply=el('button','primary',p.disruptive?'Confirm checkpoint and '+actionName:'Apply request overrides');apply.onclick=async()=>{if(!current())return;apply.disabled=true;try{await action('control-apply',p.token);if(!current())return;controlDirty=false;controlDraft={};controlInvalid.clear();controlRevision=null;await refresh();if(!current())return;notice(p.disruptive?'Server change verified. Conversation history retained.':'Request settings saved for the next message. Server defaults are unchanged.');}catch{await refresh();}finally{apply.disabled=false;}};box.append(apply);}catch(e){if(current())notice(e.message);}}



const contextPanel=InferintContextPanel.mount($('context-panel'),{call:(name,payload)=>api.call(name,payload),selection:()=>({connectionId:connection()?.id,chatId:chat()?.id,model:chat()?.model||$('model').value,draft:$('input').value}),stage:patch=>{for(const [id,value]of Object.entries(patch)){const input=document.querySelector('[data-setting-input="'+id+'"]');if(!input){notice('Enable runner controls before staging KV settings.');return;}if(input.classList.contains('setting-toggle')){if(input.dataset.value!==String(value))input.click();}else if(input.type==='checkbox'){input.checked=value;input.dispatchEvent(new Event('change'));}else{input.value=value;input.dispatchEvent(new Event(input.tagName==='SELECT'?'change':'input'));input.dispatchEvent(new Event('change'));}}notice('Settings staged. Review the runner changes below before applying.');}});

setInterval(()=>{if(view==='health')contextPanel.refresh();},5000);


$('worker-settings').onclick=()=>InferintWorkerSettings.open(action).catch(e=>notice(e.message));

document.addEventListener('task-reply-saved',e=>notice('Reply saved. '+e.detail.error));

api.onEvent(event=>{if(event.type==='capability-attention-open')setView('extensions');if(event.type==='sprite')window.InferintImageStudio?.event(event.data);});

$('execution-background').onchange=async event=>{try{await action('execution-background',event.target.checked);}catch(e){notice(e.message);render();}};
$('yolo-mode').onchange=async event=>{try{await action('yolo-set',event.target.checked);}catch(e){notice(e.message);render();}};

InferintVision.init();
InferintSpeech.init();
window.InferintImageStudio?.init({call:action,notice});
window.InferintComposer?.init({
 call:action,error:notice,
 selection:()=>({chat:chat(),view,features:state.capabilityRuntime?.features||[],busy:!!state.busyChatIds?.includes(chatId),canSend:state.recoveryReports?.[chatId]?.canContinue!==false&&!!connection()&&(state.advancedMode||state.environment?.connectionState==='connected')}),
 ensureChat:async()=>{if(!chatId){const c=connection();if(!c)throw Error('Connect a model server first.');chatId=await action('new-chat',{connectionId:c.id,model:$('model').value||c.models[0]?.id});state=await action('bootstrap');render();}return chatId;},
 refresh:async()=>{state=await action('bootstrap');render();},saveDraft:()=>persistDraft(draftPayload()),
 openImageStudio:()=>setView('studio')
});

InferintConversationVoice.init({selection:()=>({view,chatId,model:chat()?.model,connectionId:chat()?.connectionId}),settings:()=>setView('speech'),review:route=>InferintTasks.fromPrompt({chatId:route.chatId,requestId:route.requestId,call:action,refresh:async()=>{state=await action('bootstrap');render();}})});

window.InferintSprite?.init({selection:()=>({view,chatId}),snapshot:()=>state});

$('onboarding-lifecycle').onclick=()=>InferintLifecycle.open({call:action,profiles:state.profiles,refresh:async()=>{state=await action('bootstrap');render();}}).catch(e=>notice(e.message));
for(const id of ['onboarding-availability','availability-settings'])$(id).onclick=()=>InferintAvailability.open({call:action,profiles:state.profiles,refresh:async()=>{state=await action('bootstrap');render();}}).catch(e=>notice(e.message));

window.InferintShortcuts?.init({view:setView,newChat:()=>document.getElementById('new-chat')?.click(),toggleHelp:()=>{const h=window.InferintUIHelp;if(h&&typeof h.setEnabled==='function')h.setEnabled(!h.enabled());}});
