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

const names={cowork:'Visual help',vision:'Images & reading',speech:'Voice & audio',memory:'Memory Spaces',web:'Web research',coding:'Coding settings',chat:'Chat',servers:'Connections',health:'Dashboard',runners:'Model servers',extensions:'Tools & features',logs:'Activity log',projects:'Projects',artifacts:'Artifacts'};

function el(tag,cls,text){const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;}

function notice(message){$('notice').textContent=message;$('notice').hidden=!message;}

async function action(name,payload){try{notice('');return await api.call(name,payload);}catch(e){notice(e.message.replace(/^Error invoking remote method '[^']+': Error: /,''));throw e;}}

function availableConnections(){if(api.remote&&state.primarySelection)return state.connections.filter(c=>c.id===state.primarySelection.connectionId);const base=state.environment?.approved?.endpoint.base;return state.advancedMode?state.connections:state.connections.filter(c=>c.base===base||(chat()?.lastExecutionMode==='autonomous'&&c.id===chat()?.connectionId));}

function connection(){const list=availableConnections();return list.find(c=>c.id===connectionId)||list[0];}

function chat(){return state.chats.find(c=>c.id===chatId);}

function setView(name){view=name;window.InferintConversationVoice?.selection({view,chatId,model:chat()?.model,connectionId:chat()?.connectionId});if(name==='cowork')window.InferintCowork?.refresh();if(name==='vision')window.InferintVision?.refresh();if(name==='speech')window.InferintSpeech?.refresh();if(name==='projects'||name==='artifacts')window.InferintWorkspacePanels?.show(name,{state,call:action,refresh:async()=>{state=await action('bootstrap');render();},openChat:async id=>{state=await action('bootstrap',{chatId:id});chatId=id;render();setView('chat');}}).catch(e=>notice(e.message));for(const n of document.querySelectorAll('.view'))n.hidden=n.id!=='view-'+name;for(const n of document.querySelectorAll('nav button'))n.classList.toggle('active',n.dataset.view===name);$('view-title').textContent=names[name];$('section-label').textContent='WORKSPACE / '+name.toUpperCase();if(name==='health')renderHealth();}

for(const button of document.querySelectorAll('nav button'))button.onclick=()=>setView(button.dataset.view);

function renderSelectors(){const c=connection();if(c)connectionId=c.id;$('connection').replaceChildren(...availableConnections().map(c=>{const n=el('option',null,c.kind+' · '+new URL(c.base).host);n.value=c.id;return n;}));if(c)$('connection').value=c.id;const previous=api.remote?state.primarySelection?.model:chat()?.model||state.primarySelection?.model||$('model').value;$('model').replaceChildren(...(c?.models||[]).map(m=>{const n=el('option',null,m.id);n.value=m.id;return n;}));if(c?.models?.some(m=>m.id===previous))$('model').value=previous;$('connection').disabled=!!api.remote||modelSwitching||working;$('model').disabled=!!api.remote||modelSwitching||working;$('context-label').textContent=c?.context?Math.round(c.context/1024)+'K context':'Context not reported';$('server-count').textContent=availableConnections().length;renderEnvironmentStatus();$('send').disabled=!c||modelSwitching||(!state.advancedMode&&state.environment?.connectionState!=='connected');}

function renderTaskAttention(){if(window.InferintWeb)InferintWeb.attention($('web-chat-status'),{jobs:state.capabilityRuntime?.web?.jobs||[],chatId,open:()=>setView('web')});const panel=$('task-attention');panel.replaceChildren();const items=state.taskAttention||[],remote=(state.capabilities||[]).filter(c=>c.pendingCall?.status==='needs_review');const capabilityAttention=[...(state.capabilityRuntime?.attention||[]),...(state.capabilityRuntime?.queues?.attention||[]).map(item=>({...item,reason:'Saved reply delivery needs review; no automatic resend.'}))];const ownership=(state.executionOwnership||[]).filter(item=>!item.running);panel.hidden=!items.length&&!remote.length&&!capabilityAttention.length&&!ownership.length;for(const item of ownership){const row=el('div','task-attention-item');row.append(el('strong',null,'Runtime checkpoint needs review'),el('p',null,item.reason||'Execution ownership could not be handed back safely. Recover the checkpoint before continuing.'));const button=el('button',null,'Review runtime checkpoint');button.onclick=async()=>{try{await action('execution-recover',{chatId:item.chatId});state=await action('bootstrap');render();}catch(e){notice(e.message);}};row.append(button);panel.append(row);}for(const item of capabilityAttention){const row=el('div','task-attention-item');row.append(el('strong',null,'Capability needs review: '+item.feature),el('p',null,item.state+' · '+item.reason));const button=el('button',null,'Review capability operation');button.onclick=()=>setView('extensions');row.append(button);panel.append(row);}for(const item of remote){const row=el('div','task-attention-item');row.append(el('strong',null,'Remote MCP outcome needs review: '+item.name),el('p',null,'Inspect remote state and reconcile the call in Capabilities before retrying.'));const button=el('button',null,'Review remote MCP call');button.onclick=()=>setView('extensions');row.append(button);panel.append(row);}if(items.length&&state.notificationStatus?.available===false&&state.notificationStatus.reason)panel.append(el('p',null,'Desktop alerts unavailable: '+state.notificationStatus.reason+'. Your task stays listed here.'));for(const item of items){const row=el('div','task-attention-item');row.append(el('strong',null,'Needs your input: '+item.objective),el('p',null,item.question||item.reason));const button=el('button',null,item.repositoryReview?'Review Git operation':item.retry?'Resume task':'Review and reply');button.disabled=!!state.busyChatIds?.includes(item.chatId);button.onclick=()=>openTaskAttention(item);row.append(button);panel.append(row);}}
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

function buildMessage(m,c){const n=el('article','message '+m.role);n.dataset.messageId=m.id;n.append(el('div','role',m.role==='tool'?'TOOL RESULT':m.role.toUpperCase()),el('div','content',m.content||(m.status==='writing'?'Working…':'')));if(m.role==='assistant'&&m.status==='complete'&&m.content&&window.InferintSpeech){const read=el('button','speech-read','Read aloud');read.type='button';read.onclick=()=>{InferintSpeech.play({chatId:c.id,messageId:m.id});};n.append(read);}if(m.reasoning){const d=el('details');d.append(el('summary',null,'Reasoning'),el('pre',null,m.reasoning));n.append(d);}if(m.error)n.append(el('div','error',m.error));if(m.status==='interrupted')n.append(el('div','meta','Interrupted — saved output retained. Send a new message to continue.'));if(m.usage)n.append(el('div','meta',(m.usage.total_tokens||0).toLocaleString()+' tokens'));return n;}
const messageList=InferintMessageList({container:$('messages'),welcome,build:buildMessage,
 update:(node,m)=>{const content=node.querySelector('.content'),reason=node.querySelector('details pre');if(!content||m.reasoning&&!reason)return false;content.textContent=m.content||'Working…';if(reason)reason.textContent=m.reasoning||'';return true;},
 summary:text=>{const n=el('details','card');n.append(el('summary',null,'Earlier context summarized · original retained in archives'),el('pre',null,text));return n;},
 decorate:(node,c)=>{window.InferintMemory?.citations(node,{call:action});window.InferintConversationCitations?.citations(node,{chat:c});},
 loadPage:async c=>{const before=c.messageWindow.before;const page=await action('chat-page',{chatId:c.id,before});const current=state.chats.find(x=>x.id===c.id);if(!current)return c;if(current.messageWindow.headId!==page.messageWindow.headId||current.messageWindow.before!==before)throw Error('History changed; reopen this conversation');const ids=new Set(current.messages.map(m=>m.id));current.messages=[...page.messages.filter(m=>!ids.has(m.id)),...current.messages];current.messageWindow={...current.messageWindow,before:page.messageWindow.before};return current;},
 onError:error=>notice(error.message)});
function renderMessages(){if(api.remote&&chat()?.messageWindow?.total&&chat().messageWindow.start===undefined)api.syncChat?.(chatId);messageList.render(chat());if(!chat()?.messages.length)bindSuggestions();}

function renderServers(){
 const scrollTop=$('view-servers').scrollTop;
 const credTag=c=>c.credentialState==='protected'?'Key protected by OS vault':c.credentialState==='locked'?'Keystore locked — key unavailable':c.authenticated?'Key held for this session':'No key stored';
 const list=$('server-list');const existing=new Map([...list.querySelectorAll('.compatibility-panel')].map(n=>[n.dataset.connectionId,n]));
 list.replaceChildren(...state.connections.map(c=>{const card=el('article','card'),head=el('div','server-head'),title=el('div');title.append(el('h3',null,c.kind),el('small',null,c.base+' · '+(c.protocol||'openai')));const update=el('button',null,'Refresh');update.onclick=()=>action('refresh',c.id).catch(()=>{});head.append(title,update);card.append(head,el('div','server-models',(c.models||[]).map(m=>m.id).join(' · ')||'No model listed'),el('span','tag',credTag(c)));const details=el('details');details.append(el('summary',null,'Runner-reported flags, properties, and capabilities'),el('pre',null,JSON.stringify({capabilities:c.capabilities,properties:c.props,status:c.status,slots:c.slots},null,2)));card.append(details);if(window.InferintServerCompatibility){const panel=existing.get(c.id)||el('section');card.append(panel);if(existing.has(c.id))panel.compatibilityController?.update(c);else panel.compatibilityController=InferintServerCompatibility.mount(panel,{connection:c,connections:state.connections,call:action,openWeb:()=>setView('web'),refresh:async()=>{state=await action('bootstrap');render();}});}return card;}));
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

async function renderHealth(){

 renderControlPanel();renderRunnerDashboard();contextPanel.refresh();InferintBackendPanel.render($('backend-compatibility-panel'),state.environment?.backendCompatibility);

 const env=state.environment,obs=env?.observation||env?.approved,t=env?.telemetry,gpu=t?.gpus?.[0],hardware=obs?.hardware;

 const gib=n=>(n/1024**3).toFixed(1),read=e=>e?.value??null;

 const cpu=read(t?.cpuPercent),available=read(t?.ramAvailableBytes),total=read(t?.ramTotalBytes),gpuUse=read(gpu?.utilizationPercent),used=read(gpu?.memoryUsedBytes),gpuTotal=read(gpu?.memoryTotalBytes);

 $('health-grid').replaceChildren(metric('CPU utilization',cpu==null?'Unavailable':cpu.toFixed(1)+'%',cpu==null?t?.cpuPercent?.reason||'Waiting for sample':hardware?.cpu?.value||'OS CPU counters'),metric('Available RAM',available==null?'Unavailable':gib(available)+' GiB',total==null?'OS memory reading unavailable':'of '+gib(total)+' GiB total'),metric('GPU utilization',gpuUse==null?'Unavailable':gpuUse.toFixed(0)+'%',gpu?.name?.value||gpu?.id||t?.gpuReason||'No accessible GPU provider'),metric('GPU memory used',used==null?'Unavailable':gib(used)+' GiB',gpuTotal==null?'Total GPU memory not reported':'of '+gib(gpuTotal)+' GiB reported; shared RAM excluded'));

 $('environment-health-status').textContent=(env?.connectionState||'unapproved')+' · Host sample: '+(t?.at?new Date(t.at).toLocaleTimeString():'unavailable')+(t?.stale?' — STALE; last known values, not live':'')+(obs?.stale?' · Runner observations are stale':'')+(env?.error?' · '+env.error:'');

 const inventory=el('details');inventory.append(el('summary',null,'Hardware inventory and provider sources'),el('pre',null,JSON.stringify({inventory:hardware,live:t},null,2)));const panel=$('discovered-evidence');panel.replaceChildren(el('h3',null,'Read-only environment evidence'));

 if(obs){for(const [label,value,source]of [['Endpoint',obs.endpoint.base,'Approved loopback API'],['Runner / version',obs.runner.kind+' / '+(obs.runner.version.value??'unknown'),obs.runner.version.source],['Model IDs',obs.runner.models.map(m=>m.id).join(', '),'Runner model list; not a weight-file checksum'],['Listening PID',obs.process.pid.value,obs.process.pid.reason||obs.process.pid.source],['Executable',obs.process.executable.value,obs.process.executable.reason||obs.process.executable.source],['Process launch arguments',obs.process.arguments.value?JSON.stringify(obs.process.arguments.value):null,'Observed command line; credentials redacted'],['Model path',obs.configuration.modelPath.value,obs.configuration.modelPath.reason||obs.configuration.modelPath.source],['Configuration source',obs.configuration.sourcePath.value,obs.configuration.sourcePath.reason||obs.configuration.sourcePath.source]]){const row=el('div','evidence-row');row.append(el('strong',null,label),el('div','evidence-value',value==null?'Unknown / unavailable':String(value)),el('small',null,source));panel.append(row);}panel.append(inventory);const cfg=el('details');cfg.append(el('summary',null,'Requested configuration on disk — not proof of active settings'),el('pre',null,JSON.stringify(obs.configuration.declarations,null,2)));panel.append(cfg);}

 $('health-detail').textContent=JSON.stringify({observedRuntime:obs?.observedRuntime||null,independentVerification:obs?.verification||null,management:obs?.management||null},null,2);

 const notes=[];if(available!=null&&available<8*1024**3)notes.push({level:'warning',text:'Less than 8 GiB of system RAM is available.'});if(used!=null&&gpuTotal!=null&&gpuTotal-used<1024**3)notes.push({level:'warning',text:'Less than 1 GiB of reported dedicated GPU memory is available.'});if(!gpu)notes.push({level:'info',text:'GPU telemetry is unavailable; Inferint is not treating missing readings as zero usage.'});$('recommendations').replaceChildren(...notes.map(n=>el('div','advice '+n.level,n.text)));

}



function renderProfiles(){const select=$('profile-kind');for(const kind of state.runnerAdapterChoices||[])if(![...select.options].some(o=>o.value===kind)){const option=document.createElement('option');option.value=kind;option.textContent=kind+(kind==='openai-compatible'?' (compatible server / custom launch)':['mlx-lm','lmdeploy'].includes(kind)?' (declared launch adapter)':'');select.append(option);}$('profile-list').replaceChildren(...state.profiles.map(p=>{const n=el('article','card');n.append(el('h3',null,p.name),el('small',null,p.command),el('pre',null,JSON.stringify(p.args,null,2)),el('span','tag',p.recover?'Crash recovery enabled':'Manual recovery'));const row=el('div','profile-actions');for(const a of ['start','restart','stop']){const b=el('button',null,a[0].toUpperCase()+a.slice(1));b.onclick=()=>runProfile(p,a);row.append(b);}const settingsButton=el('button',null,'Settings & safe restart');settingsButton.hidden=!!runnerSetupDialog;settingsButton.onclick=()=>openRunnerSettings(p.id);row.append(settingsButton);n.append(row);return n;}));renderTransactionHistory();}

function renderLogs(){$('log-list').replaceChildren(...state.logs.slice().reverse().map(l=>{const n=el('div','log-row');n.append(el('time',null,l.time?new Date(l.time).toLocaleString():'Time unavailable'),el('strong',null,l.action),el('span',null,JSON.stringify(l.detail)));return n;}));}

let composeOwner=null,draftTimer=null,queuedDraft=null;const draftVersions=new Map();
function draftPayload(){if(!chatId)return null;const revision=Math.max(draftVersions.get(chatId)||0,chat()?.composeDraft?.revision||0)+1;draftVersions.set(chatId,revision);return {chatId,text:$('input').value,mode:$('prompt-mode').value,sourceTools:!!window.InferintComposer?.sourceTools(),imageMode:window.InferintComposer?.imageMode()||'describe',revision};}
async function persistDraft(payload){if(payload)try{await api.call('prompt-draft',payload);}catch(e){notice('Draft could not be saved: '+e.message);}}
function flushDraft(){clearTimeout(draftTimer);const payload=queuedDraft;queuedDraft=null;if(payload)persistDraft(payload);}
function queueDraft(){clearTimeout(draftTimer);queuedDraft=draftPayload();draftTimer=setTimeout(flushDraft,300);renderPromptRoute();}
function renderPromptRoute(){const box=$('prompt-route');if(!box||!window.InferintIntent)return;if(window.InferintComposer?.route(box))return;const text=$('input').value,decision=InferintIntent.analyzeIntent(text,$('prompt-mode').value);box.replaceChildren();if(!text.trim()){box.hidden=true;return;}box.hidden=false;const current=chat(),workspace=state.taskWorkspaces?.[current?.taskRecord?.id],ready=workspace?.chatId===chatId&&['planned','needs_review'].includes(current?.taskRecord?.status);const label=decision.route==='choose'?'Choose Chat or Coding':decision.route==='coding'?(ready?'Coding':'Coding setup required'):'Chat';box.append(el('span',null,'Route: '+label+' — '+decision.reason));for(const mode of ['chat','coding']){const button=el('button',null,'Use '+(mode==='chat'?'Chat':'Coding'));button.type='button';button.onclick=()=>{$('prompt-mode').value=mode;queueDraft();};box.append(button);}}
function render(){renderProtectedStorage();window.InferintAutomations?.render({state,chatId,call:action,notice,openChat:async id=>{state=await action('bootstrap',{chatId:id});chatId=id;render();setView('chat');}});const storageNotice=$('storage-recovery-notice');if(storageNotice){storageNotice.hidden=!state.storageIssues?.length;storageNotice.textContent=state.storageIssues?.length?'Some saved updates need review. The last full checkpoint remains available. '+(api.remote?'Ask the person running Inferint to inspect preserved update files.':'Open the data folder to inspect the preserved update files.'):'';}window.InferintWorkflows?.render({state,chatId,call:action,notice,refresh:async()=>{state=await action('bootstrap');render();return state;}});window.InferintProjectChecks?.update(state.projectEvidenceStatus||{});window.InferintProjectMemory?.update(state.projectMemoryStatus||{});window.InferintProjectCode?.update(state.projectCodeStatus||{});window.InferintSprite?.selectionChanged();window.InferintBackup?.render(state.backupDestination,{eligible:!!state.environment?.approved||!!state.connections?.length});window.InferintConversationVoice?.selection({view,chatId,model:chat()?.model,connectionId:chat()?.connectionId});const visionIdentity=JSON.stringify([chatId,chat()?.connectionId,chat()?.model,state.connections.find(c=>c.id===chat()?.connectionId)?.base]);if(view==='speech'&&visionIdentity!==lastSpeechIdentity){lastSpeechIdentity=visionIdentity;window.InferintSpeech?.refresh();}if(view==='vision'&&visionIdentity!==lastVisionIdentity){lastVisionIdentity=visionIdentity;window.InferintVision?.refresh();}if(window.InferintMemory)InferintMemory.render($('memory-panel'),{runtime:state.capabilityRuntime,chatId,call:action,refresh:async()=>{state=await action('bootstrap');render();}});if(window.InferintWeb)InferintWeb.render($('web-research-panel'),{runtime:state.capabilityRuntime,chatId,call:action,refresh:async()=>{state=await action('bootstrap');render();},openChat:id=>{chatId=id;connectionId=chat()?.connectionId||connectionId;render();setView('chat');}});if($('execution-background'))$('execution-background').checked=!!state.executionBackground;if(composeOwner!==chatId){flushDraft();composeOwner=chatId;$('input').value=chat()?.composeDraft?.text||'';$('prompt-mode').value=chat()?.composeDraft?.mode||'auto';}renderPromptRoute();window.InferintQueuedInput?.render({state,chatId,working:!!state.busyChatIds?.includes(chatId),call:action,notice});const waiting=(state.taskAttention||[]).find(x=>x.chatId===chatId&&!x.retry)&&$('prompt-mode').value!=='chat';$('send').textContent=waiting?'Reply and resume':'Send ↑';$('compose-hint').textContent=waiting?'Your reply will continue this paused task':'Enter to send · Shift + Enter for a new line';working=!!state.busyChatIds?.includes(chatId);$('stop').hidden=!working;applyEnvironmentLayout();renderSelectors();renderEnvironmentStatus();renderHistory();renderTaskAttention();renderMessages();renderRecovery();InferintSessions.render($('conversation-state'),chat(),state.sessionStates,action);InferintTasks.render($('task-record'),chat(),{call:action,working,workspace:state.taskWorkspaces?.[chat()?.taskRecord?.id],repository:state.taskRepositories?.[chat()?.taskRecord?.id],refresh:async()=>{state=await action('bootstrap');render();}});$('save-state').disabled=!chatId||working;$('export-session').disabled=!chatId||working;$('saved-states').disabled=!chatId;renderServers();renderProfiles();renderLogs();InferintCapabilityControls.render($('capability-controls'),{runtime:state.capabilityRuntime,call:action,openSource:id=>{if(!state.chats.some(c=>c.id===id))return;chatId=id;connectionId=chat()?.connectionId||connectionId;render();setView('chat');},refresh:async()=>{state=await action('bootstrap');render();}});InferintCapabilities.render($('capability-registry'),{entries:state.capabilities||[],connections:state.connections,call:action,refresh:async()=>{state=await action('bootstrap');render();}});$('toggle-files').textContent=state.extensions.files?'Disable files':'Enable files';$('toggle-web').textContent=state.extensions.web?'Disable web research':'Enable web research';$('platform-line').textContent=(state.platform?.os||'')+' · '+(state.platform?.arch||'');window.InferintComposer?.render();if(view==='health')renderHealth();}

$('lifecycle-setup').onclick=()=>InferintLifecycle.open({call:action,profiles:state.profiles,refresh:async()=>{state=await action('bootstrap');render();}}).catch(e=>notice(e.message));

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

$('new-chat').onclick=async()=>{if(modelSwitching)return;const c=connection();if(!c){setView('servers');notice('Discover a running server or add its URL first.');return;}try{chatId=await action('new-chat',{connectionId:c.id,model:$('model').value||c.models[0]?.id});setView('chat');state=await action('bootstrap');render();$('input').focus();}catch{}};

$('composer').onsubmit=async e=>{
 e.preventDefault();const text=$('input').value.trim();if(!text||modelSwitching)return;let owner=chatId;
 if(working){try{if(window.InferintComposer?.attachmentIds().length)throw Error('Queued input currently supports text only; keep attachments for a new request');const kind=$('active-input-kind').value;if(kind==='adjust'&&chat()?.lastExecutionMode==='autonomous'&&!confirm('This correction must keep the accepted task scope, checks and permissions. Continue?'))return;const p={id:crypto.randomUUID(),chatId,kind,text,scopeUnchanged:true};await action('chat-input-add',p);$('input').value='';queueDraft();notice(kind==='adjust'?'Correction saved for the next safe boundary.':'Next request saved. It will start after the current work settles.');}catch(e){notice(e.message);}return;}
 try{
  const capture=window.InferintSpeech?.captureState();if(capture?.active||capture?.pending||capture?.finishing)throw Error('Finish or cancel dictation before sending');
  if(!chatId){const c=connection();if(!c)throw Error('Connect a model server first.');chatId=await action('new-chat',{connectionId:c.id,model:$('model').value||c.models[0]?.id});}
  owner=chatId;const attachmentIds=window.InferintComposer?.attachmentIds()||[],requestedMode=$("prompt-mode").value,imageMode=window.InferintComposer?.imageMode()||"describe";clearTimeout(draftTimer);queuedDraft=null;await persistDraft(draftPayload());working=true;$('send').disabled=true;
  const attention=!attachmentIds.length&&(state.taskAttention||[]).find(x=>x.chatId===owner&&!x.retry);
  if(attention?.pending&&requestedMode!=='chat'){working=false;render();InferintTasks.reply({chat:chat(),item:attention,initialAnswer:text,call:action,refresh:async()=>{state=await action('bootstrap');render();}});return;}
  const route=attention&&requestedMode!=='chat'?await action('task-answer',{chatId:owner,taskId:attention.taskId,attentionId:attention.id,answer:text}):await action('send',{id:owner,text,mode:requestedMode,attachmentIds,imageMode,sourceTools:!!window.InferintComposer?.sourceTools()});
  if(route.saved&&!route.started)notice('Reply saved. '+route.error);
  if(route.kind==='startup-setup'){working=false;await InferintLifecycle.open({call:action,profiles:state.profiles,refresh:async()=>{state=await action('bootstrap');render();}});
  }else if(['coding-setup','route-choice'].includes(route.kind)){
   state=await action('bootstrap');render();notice(route.kind==='route-choice'?'Choose Chat or Coding. Your request is saved.':'Coding setup is required. Your request is saved.');
   await InferintTasks.fromPrompt({chatId:owner,requestId:route.requestId,call:action,refresh:async()=>{state=await action('bootstrap');render();},onStarted:()=>{if(chatId===owner&&$('input').value.trim()===text)$('input').value='';}});
  }else{if(chatId===owner&&$('input').value.trim()===text){$('input').value='';await persistDraft(draftPayload());}state=await action('bootstrap');render();}
 }catch(error){working=false;notice(error.message);renderSelectors();window.InferintComposer?.render();}
};

document.addEventListener('coding-request-started',event=>{if(event.detail.chatId===chatId&&$('input').value.trim()===event.detail.text){$('input').value='';queueDraft();}});
$('input').addEventListener('input',queueDraft);$('prompt-mode').addEventListener('change',()=>{queueDraft();window.InferintConversationVoice?.stop().catch(()=>{});});
$('input').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();$('composer').requestSubmit();}};

$('stop').onclick=()=>action('stop',chatId).catch(()=>{});

$('rescan').onclick=()=>{discoveryReview=true;applyEnvironmentLayout();discoverEnvironment();};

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

$('pick-runner').onclick=async()=>{try{const p=await action('pick-executable');if(p)$('profile-command').value=p;}catch{}};

let runnerSetupDialog=null,runnerSetupBusy=false;
function runnerSetupNotice(message){if(runnerSetupDialog)runnerSetupDialog.querySelector('[role=status]').textContent=message;else notice(message);}
async function runProfile(profile,actionName){
 try{
  const result=await action('runner',{id:profile.id,action:actionName});
  if(result?.cancelled){runnerSetupNotice('Start cancelled. Your saved setup is retained.');return;}
  if(result?.started&&!state.environment?.approved){
   automaticDiscoveryPort=Number(new URL(profile.base).port);discoveryHasCandidates=false;
   runnerSetupDialog?.close();
   await discoverEnvironment(automaticDiscoveryPort);
  }
 }catch(e){runnerSetupNotice(e.message);}
}
// Reuse the same profile editor and Start operation from ordinary first-run setup.
// Moving these nodes preserves one form and one source of launch authority.
async function setupRunner(){
 if(runnerSetupBusy||runnerSetupDialog)return;runnerSetupBusy=true;
 try{
  const command=await action('pick-executable');if(!command)return;
  const name=command.split(/[\\/]/).at(-1).replace(/\.exe$/i,''),cpp=/^llama[-_]?server$/i.test(name),ollama=/^ollama$/i.test(name);
  const dialog=el('dialog','session-dialog'),close=el('button',null,'Close'),status=el('p');status.setAttribute('role','status');dialog.id='runner-setup-dialog';
  dialog.append(el('h2',null,'Set up your inference server'),el('p',null,'Review the executable, endpoint and launch arguments. Some servers need a model or configuration file. The endpoint must match the server’s launch settings. Save the setup, then choose Start to review launching it.'),close,status);
  runnerSetupDialog=dialog;document.body.append(dialog);
  const nodes=[$('profile-list'),$('profile-form')],anchors=nodes.map(n=>{const a=document.createComment('runner setup home');n.before(a);return a;});
  nodes.forEach(n=>dialog.append(n));
  const model=el('button',null,'Choose GGUF model…');model.type='button';
  const updateModel=()=>{model.hidden=$('profile-kind').value!=='llama.cpp';};
  const previousChange=$('profile-kind').onchange;$('profile-kind').onchange=updateModel;
  dialog.insertBefore(model,$('profile-form'));
  model.onclick=async()=>{try{const file=await action('pick-runner-model');if(!file)return;let args=JSON.parse($('profile-args').value||'[]');if(!Array.isArray(args)||args.some(x=>typeof x!=='string'))throw Error('Launch arguments must be a list of strings');const next=[];for(let i=0;i<args.length;i++){if(['--model','-m'].includes(args[i])){i++;continue;}if(!args[i].startsWith('--model='))next.push(args[i]);}$('profile-args').value=JSON.stringify(['--model',file,...next],null,2);}catch(e){runnerSetupNotice(e.message);}};
  $('profile-form').reset();$('profile-command').value=command;$('profile-name').value=name;
  $('profile-kind').value=cpp?'llama.cpp':ollama?'ollama':'auto';
  $('profile-base').value=ollama?'http://127.0.0.1:11434':'http://127.0.0.1:8080';
  $('profile-args').value=JSON.stringify(cpp?['--host','127.0.0.1','--port','8080','--ctx-size','2048']:ollama?['serve']:[],null,2);
  $('profile-environment').value=JSON.stringify(ollama?{OLLAMA_HOST:'127.0.0.1:11434'}:{},null,2);updateModel();
  dialog.addEventListener('close',()=>{nodes.forEach((n,i)=>anchors[i].replaceWith(n));$('profile-kind').onchange=previousChange;runnerSetupDialog=null;dialog.remove();renderProfiles();});
  close.onclick=()=>dialog.close();renderProfiles();dialog.showModal();
 }catch(e){$('discovery-state').textContent=e.message;}finally{runnerSetupBusy=false;}
}
$('setup-runner').onclick=setupRunner;
$('profile-form').onsubmit=async e=>{e.preventDefault();try{const args=JSON.parse($('profile-args').value||'[]'),environment=JSON.parse($('profile-environment').value||'{}');await action('save-profile',{name:$('profile-name').value,command:$('profile-command').value,base:$('profile-base').value,runnerKind:$('profile-kind').value,args,environment,recover:$('profile-recover').checked});$('profile-form').reset();state=await action('bootstrap');render();runnerSetupNotice('Launch profile saved. Choose Start above when ready.');}catch(e){runnerSetupNotice(e.message);}};

let frame=null;api.onEvent(event=>{if(event.type==='task-attention-open'){openTaskAttention(event.data).catch(e=>notice(e.message));return;}if(event.type==='state'){state=event.data;const c=chat();if(c&&!state.busyChatIds?.includes(c.id)){working=false;$('stop').hidden=true;}render();}if(event.type==='environment'){state.environment=event.data;applyEnvironmentLayout();renderEnvironmentStatus();renderSelectors();if(view==='health')renderHealth();}if(event.type==='chat-update'){if(state.chats.some(c=>c.id===event.data.chat.id)){InferintChatState.messages(state,event.data);if(chatId===event.data.chat.id)renderMessages();}return;}if(event.type==='delta'){const c=state.chats.find(c=>c.id===event.data.chatId),m=c?.messages.find(m=>m.id===event.data.id);if(m){if(event.data.text)m.content+=event.data.text;if(event.data.reasoning)m.reasoning=(m.reasoning||'')+event.data.reasoning;}if(event.data.chatId===chatId&&!frame)frame=requestAnimationFrame(()=>{frame=null;renderMessages();});}if(event.type==='error'){working=false;$('stop').hidden=true;notice(event.data.message);renderSelectors();}if(event.type==='logs'){state.logs=event.data;if(view==='logs')renderLogs();}if(event.type==='settings-progress'){showSettingsStage(event.data);renderTransactionHistory();}if(event.type==='progress'){if(view==='health')contextPanel.refresh();$('compression').hidden=false;$('progress-label').textContent=event.data.label;$('progress').value=event.data.percent;}});

function initialSelection(s){
 const primary=s.primarySelection;
 const selected=api.remote?s.chats[0]:primary?s.chats.find(c=>c.connectionId===primary.connectionId&&c.model===primary.model):s.chats[0];
 return {chatId:selected?.id||null,connectionId:primary?.connectionId||selected?.connectionId||s.connections[0]?.id||null};
}
action('bootstrap').then(s=>{state=s;({chatId,connectionId}=initialSelection(s));window.InferintTheme?.init(action,s.uiPrefs||{});syncThemeSelect();render();if(!api.remote&&!s.environment?.approved)discoverEnvironment();}).catch(()=>{});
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



let discoveryReview=false,discoveryBusy=false,discoveryHasCandidates=false,automaticDiscoveryPort;

function applyEnvironmentLayout(){const approved=!!state.environment?.approved;const remotePending=(state.capabilities||[]).some(c=>c.pendingCall?.status==='needs_review')||(state.executionOwnership||[]).some(item=>!item.running)||!!state.capabilityRuntime?.recovery?.blocked||!!state.capabilityRuntime?.queues?.attention?.length||!!state.capabilityRuntime?.web?.jobs?.some(j=>j.pending.length||j.resumeReady);const onboarding=(!approved&&!state.taskAttention?.length&&!remotePending)||discoveryReview;document.body.dataset.onboarding=String(onboarding);$('onboarding').hidden=!onboarding;$('cancel-discovery').hidden=!approved;for(const n of document.querySelectorAll('nav button[data-view]'))n.hidden=!state.advancedMode&&!['chat','servers','health','coding','web','memory','speech','vision','cowork'].includes(n.dataset.view);$('advanced-toggle').textContent=state.advancedMode?'Hide advanced settings':'Show advanced settings';$('new-chat').hidden=!approved;if(!state.advancedMode&&!['chat','servers','health','coding','web','memory','speech','vision','cowork'].includes(view))setView('chat');}

function renderEnvironmentStatus(){const env=state.environment,stage=env?.connectionState||'unapproved';$('connection-status').textContent=stage==='connected'?'Environment connected':stage==='needs-review'?'Model changed — confirm environment':stage==='offline'?'Model server offline':'No environment approved';$('connection-status').classList.toggle('offline',['offline','needs-review'].includes(stage));}

async function discoverEnvironment(port){if(discoveryBusy)return;automaticDiscoveryPort=port;discoveryBusy=true;$('discover-environment').disabled=true;$('discovery-results').replaceChildren();$('discovery-state').textContent='Looking for running inference servers and inspecting hardware…';try{const result=await action('discover',port===undefined?{}:{port});showDiscoveryResults(result);}catch(e){$('discovery-state').textContent=e.message;$('port-form').hidden=false;}finally{discoveryBusy=false;$('discover-environment').disabled=false;}}

function showDiscoveryResults(result){discoveryHasCandidates=result.candidates.some(c=>c.runner.models.length);$('discovery-state').textContent=(result.candidates.length?'Server detected. Review and confirm the environment.':'No running inference server found yet. Choose its executable below or check a specific port. We will check again automatically.')+(result.limited?' Some listening endpoints were outside this bounded check; enter a port to check one directly.':'');$('port-form').hidden=!!result.candidates.length;$('discovery-results').replaceChildren();for(const c of result.candidates){const card=el('article','card');card.append(el('h3',null,c.runner.kind+' · '+c.endpoint.base),el('p',null,c.runner.models.length?'Model: '+c.runner.models.map(m=>m.id).join(', '):'Server found; no model is listed yet. Load or select a model in the server, then Inferint will check again.'));const availability=c.process.arguments.value===null?'Process metadata is unavailable. You can connect read-only; launch flags will remain unknown.':'Process launch metadata captured; credentials redacted.';card.append(el('p','muted',availability));const detail=el('details');detail.append(el('summary',null,'Review captured process, configuration, hardware and sources'),el('pre',null,JSON.stringify({runner:c.runner,process:c.process,configuration:c.configuration,hardware:c.hardware,verification:c.verification,management:c.management},null,2)));card.append(detail);const approve=el('button','primary','Confirm this environment');approve.disabled=!c.runner.models.length;approve.onclick=async()=>{approve.disabled=true;try{const environment=await action('approve-environment',c.id);state=await action('bootstrap');state.environment=environment;discoveryReview=false;const connection=state.connections.find(x=>x.base===environment.approved.endpoint.base);connectionId=connection?.id;chatId=state.chats.find(x=>x.connectionId===connectionId)?.id||null;render();setView('chat');notice('Read-only environment approved. Inferint has not been granted process control.');}catch(e){$('discovery-state').textContent=e.message;}finally{approve.disabled=false;}};card.append(approve);$('discovery-results').append(card);}}

// Retry only while first-run setup is waiting. Preserve candidates during review
// and leave an approved environment and its conversations on their chosen server.
setInterval(()=>{if(!document.hidden&&!state.environment?.approved&&!discoveryBusy&&!discoveryHasCandidates&&!runnerSetupBusy&&!runnerSetupDialog)discoverEnvironment(automaticDiscoveryPort);},15000);

$('discover-environment').onclick=()=>discoverEnvironment();$('port-form').onsubmit=e=>{e.preventDefault();discoverEnvironment(Number($('runner-port').value));};$('cancel-discovery').onclick=()=>{discoveryReview=false;applyEnvironmentLayout();};$('advanced-toggle').onclick=async()=>{try{await action('advanced-mode',!state.advancedMode);}catch{}};



let controlInvalid=new Set(),controlDraft={},controlPanelKey=null,controlDirty=false,controlRevision=null;

function renderControlPanel(){const c=connection(),model=chat()?.model||$('model').value,panel=$('runner-control-panel');if(!c||!model){panel.hidden=true;return;}panel.hidden=false;const key=c.base+'|'+model;if(key!==controlPanelKey){controlDraft={};controlInvalid.clear();controlDirty=false;controlPanelKey=key;controlRevision=null;}const v=(state.runnerControls||[]).find(v=>v.base===c.base&&(v.model===model||v.observation?.captured?.instanceId===model||v.observation?.captured?.modelKey===model));const revision=JSON.stringify({control:v||{key},staging:c.adapter?.staging});const status=v?.locked?'Applying — new requests paused':v?.observation?.online===false?'Offline / stale':v?.observation?.conflicts?.length?'External changes detected':v?.observation?.captured?.loaded===false?'Model unloaded — saved configuration retained':v?.status||'Read-only';if($('control-status'))$('control-status').textContent=status;InferintControlWidgets.setLocked(panel,!!v?.locked||v?.observation?.online===false);if(revision===controlRevision||controlDirty||panel.nativeSettingsController?.target===key&&panel.nativeSettingsController.dirty)return;controlRevision=revision;panel.replaceChildren(el('h2',null,'Runner controls'));const line=el('p','muted',status);line.id='control-status';panel.append(line);

panel.nativeSettingsController?.stop();if(c.adapter?.staging&&window.InferintResources?.mountNative){const native=el('section','card');panel.append(native);panel.nativeSettingsController=InferintResources.mountNative(native,{call:action,base:c.base,model,catalog:c.adapter.staging});if(!v?.authorized)return;}
if(!v?.authorized){panel.append(el('p','muted','Enable controls for this model to review supported changes and reload it with a conversation checkpoint. Discovery alone grants no control.'));const enable=el('button','primary','Enable scoped controls');enable.onclick=async()=>{try{await action('control-enable',{base:c.base,model});state=await action('bootstrap');controlRevision=null;render();}catch{}};panel.append(enable);return;}

if(v.observation?.online===false){const reauthorize=el('button',null,'Re-authorize current runner…');reauthorize.onclick=async()=>{try{await action('control-enable',{base:c.base,model});state=await action('bootstrap');controlRevision=null;controlDirty=false;render();}catch{}};panel.append(reauthorize);}panel.append(el('p','muted',v.scope+' · '+v.cachePolicy));if(v.observation?.error)panel.append(el('div','advice warning',v.observation.error));if(v.observation?.conflicts?.length)panel.append(el('div','advice warning','Outside changes differ from your last requested values. Refresh and review before applying.'));

const defaults=c.props?.default_generation_settings?.params||c.props?.default_generation_settings||{};panel.append(InferintControlWidgets.render(v.settings,{overrides:v.overrides,values:v.observation?.captured?.values,defaults,locked:!!v.locked||v.observation?.online===false,onChange:(id,value,{valid})=>{if(valid)controlInvalid.delete(id);else controlInvalid.add(id);if(value===undefined)delete controlDraft[id];else controlDraft[id]=value;controlDirty=Object.keys(controlDraft).length>0||controlInvalid.size>0;panel.resourceController?.schedule();}}));const buttons=el('div','profile-actions');const review=el('button','primary','Review selected changes');review.disabled=v.locked;review.onclick=()=>reviewControl(c.base,model,'apply');buttons.append(review);for(const actionName of v.actions){const b=el('button',null,actionName==='reload'?'Reload / restart model':actionName==='unload'?'Unload model':'Load model');b.disabled=v.locked;b.onclick=()=>reviewControl(c.base,model,actionName);buttons.append(b);}{const reauthorize=el('button',null,'Re-authorize after review');reauthorize.onclick=async()=>{await action('control-enable',{base:c.base,model});controlDirty=false;controlRevision=null;state=await action('bootstrap');render();};buttons.append(reauthorize);}const refresh=el('button',null,'Refresh / discard draft');refresh.onclick=async()=>{controlDirty=false;controlDraft={};controlInvalid.clear();controlRevision=null;await action('control-refresh');state=await action('bootstrap');render();};buttons.append(refresh);panel.append(buttons);const reviewBox=el('div');reviewBox.id='control-review';panel.append(reviewBox);if(window.InferintResources){panel.resourceController?.stop();const resources=el('section');panel.append(resources);panel.resourceController=InferintResources.mount(resources,{call:action,base:c.base,model,getPatch:()=>({...controlDraft}),controls:panel,onResult:r=>{review.disabled=!!v.locked||r.feasibility==='infeasible';}});}}

async function reviewControl(base,model,actionName){try{const requested=InferintControlActions.preview(actionName,controlDraft,controlInvalid.size);const p=await action('control-preview',{base,model,...requested}),box=$('control-review');box.replaceChildren(el('h3',null,'Review '+actionName),el('p','muted',p.scope+' · '+p.conversationCount+' conversations will be checkpointed'),el('pre',null,JSON.stringify({requested:{...p.generation,...p.changes},before:p.before,warnings:p.warnings},null,2)),el('p','muted',p.note));const apply=el('button','primary',p.disruptive?'Confirm checkpoint and '+actionName:'Apply request overrides');apply.onclick=async()=>{apply.disabled=true;try{await action('control-apply',p.token);controlDirty=false;controlDraft={};controlInvalid.clear();controlRevision=null;state=await action('bootstrap');render();notice('Verified. Conversation history retained; the next request rebuilds KV context as needed.');}catch{state=await action('bootstrap');render();}finally{apply.disabled=false;}};box.append(apply);}catch(e){notice(e.message);}}



const contextPanel=InferintContextPanel.mount($('context-panel'),{call:(name,payload)=>api.call(name,payload),selection:()=>({connectionId:connection()?.id,chatId:chat()?.id,draft:$('input').value}),stage:patch=>{for(const [id,value]of Object.entries(patch)){const input=document.querySelector('[data-setting-input="'+id+'"]');if(!input){notice('Enable runner controls before staging KV settings.');return;}if(input.classList.contains('setting-toggle')){if(input.dataset.value!==String(value))input.click();}else if(input.type==='checkbox'){input.checked=value;input.dispatchEvent(new Event('change'));}else{input.value=value;input.dispatchEvent(new Event(input.tagName==='SELECT'?'change':'input'));input.dispatchEvent(new Event('change'));}}notice('Settings staged. Review the runner changes below before applying.');}});

setInterval(()=>{if(view==='health')contextPanel.refresh();},5000);


$('worker-settings').onclick=()=>InferintWorkerSettings.open(action).catch(e=>notice(e.message));

document.addEventListener('task-reply-saved',e=>notice('Reply saved. '+e.detail.error));

api.onEvent(event=>{if(event.type==='capability-attention-open')setView('extensions');});

$('execution-background').onchange=async event=>{try{await action('execution-background',event.target.checked);}catch(e){notice(e.message);render();}};

InferintVision.init();
InferintSpeech.init();
window.InferintComposer?.init({
 call:action,error:notice,
 selection:()=>({chat:chat(),view,features:state.capabilityRuntime?.features||[],busy:!!state.busyChatIds?.includes(chatId),canSend:state.recoveryReports?.[chatId]?.canContinue!==false&&!!connection()&&(state.advancedMode||state.environment?.connectionState==='connected')}),
 ensureChat:async()=>{if(!chatId){const c=connection();if(!c)throw Error('Connect a model server first.');chatId=await action('new-chat',{connectionId:c.id,model:$('model').value||c.models[0]?.id});state=await action('bootstrap');render();}return chatId;},
 refresh:async()=>{state=await action('bootstrap');render();},saveDraft:()=>persistDraft(draftPayload())
});

InferintConversationVoice.init({selection:()=>({view,chatId,model:chat()?.model,connectionId:chat()?.connectionId}),settings:()=>setView('speech'),review:route=>InferintTasks.fromPrompt({chatId:route.chatId,requestId:route.requestId,call:action,refresh:async()=>{state=await action('bootstrap');render();}})});

window.InferintSprite?.init({selection:()=>({view,chatId}),snapshot:()=>state});

$('onboarding-lifecycle').onclick=()=>InferintLifecycle.open({call:action,profiles:state.profiles,refresh:async()=>{state=await action('bootstrap');render();}}).catch(e=>notice(e.message));
for(const id of ['onboarding-availability','availability-settings'])$(id).onclick=()=>InferintAvailability.open({call:action,profiles:state.profiles,refresh:async()=>{state=await action('bootstrap');render();}}).catch(e=>notice(e.message));
