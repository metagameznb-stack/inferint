'use strict';
importScripts('common.js');
const H=InferintWebHelper,watches=new Map(),active=new Set(),checking=new Set(),checkedAt=new Map();let writes=Promise.resolve();
const loaded=chrome.storage.session.get('watches').then(s=>{for(const w of s.watches||[])if(w.expires>Date.now())watches.set(w.tabId,w);});
function save(){writes=writes.then(()=>chrome.storage.session.set({watches:[...watches.values()]}));return writes;}
async function call(route,body){const {port,code}=await chrome.storage.session.get(['port','code']);if(!/^\d{1,5}$/.test(port)||+port<1024||+port>65535||!/^[\w-]{32}$/.test(code||''))throw Error('Pair this browser with Inferint first');const r=await fetch('http://127.0.0.1:'+port+route,{method:'POST',headers:{Authorization:'Bearer '+code,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});const value=await r.json();if(!r.ok)throw Error(value.error||'Browser assistance stopped');return value;}
async function badge(id,text,title){await Promise.allSettled([chrome.action.setBadgeText({tabId:id,text}),chrome.action.setTitle({tabId:id,title})]);}
async function stop(id,reason='Browser watch stopped'){const w=watches.get(id);if(!w)return;watches.delete(id);await save();await chrome.tabs.sendMessage(id,{type:'stop-watch',token:w.token}).catch(()=>{});await call('/watch/stop',{token:w.token}).catch(()=>{});await badge(id,'!',reason+' — open Inferint Page Share to re-arm.');}
async function inject(w){if(w.expires<=Date.now())return stop(w.tabId,'Browser watch expired');const tab=await chrome.tabs.get(w.tabId);if(!tab.url||new URL(tab.url).origin!==new URL(w.url).origin)return stop(w.tabId,'The tab left the approved site');if(!H.samePage(tab.url,w.url)){await badge(w.tabId,'…','Waiting to return to the exact requested page');return;}await chrome.scripting.executeScript({target:{tabId:w.tabId},world:'ISOLATED',files:['common.js','watch.js']});await chrome.tabs.sendMessage(w.tabId,{type:'start-watch',watch:w});await badge(w.tabId,'…','Watching this requested page; complete login or verification yourself');}
async function message(m,sender){await loaded;if(sender.id!==chrome.runtime.id)throw Error('Extension sender required');
 if(['start-watch','stop-watch','watch-info'].includes(m.type)){if(sender.tab||sender.url!==chrome.runtime.getURL('popup.html'))throw Error('Open the helper popup to grant page access');const [tab]=await chrome.tabs.query({active:true,currentWindow:true});if(!tab)throw Error('Select the requested page');
  if(m.type==='watch-info')return {watching:watches.has(tab.id)};
  if(m.type==='stop-watch'){await stop(tab.id);return {stopped:true};}
  if(!H.samePage(tab.url,m.url))throw Error('The selected page changed');if(watches.has(tab.id))await stop(tab.id);if(watches.size>=4)throw Error('Stop another watch first');const result=await call('/watch',{handoffId:m.handoffId,url:tab.url}),w={...result.watch,tabId:tab.id};watches.set(tab.id,w);await save();try{await inject(w);}catch(e){await stop(tab.id,e.message);throw e;}return {watching:true,expires:w.expires};
 }
 const w=watches.get(sender.tab?.id);if(!w||m.token!==w.token||sender.frameId!==0||!H.samePage(sender.url,w.url))throw Error('This page is not being watched');
 if(m.type==='watch-expired'){await stop(w.tabId,'Browser watch expired');return {stopped:true};}
 if(m.type==='watch-check'){if(checking.has(w.tabId)||Date.now()-(checkedAt.get(w.tabId)||0)<10000)return {watching:true};checking.add(w.tabId);try{if(w.expires<Date.now())throw Error('Browser watch expired');await call('/watch/check',{token:w.token});checkedAt.set(w.tabId,Date.now());return {watching:true};}catch(e){await stop(w.tabId,e.message);throw e;}finally{checking.delete(w.tabId);}}
 if(m.type!=='watch-candidate'||!H.samePage(m.page?.url,w.url))throw Error('Invalid watched page');if(active.has(w.tabId))return {status:'waiting'};active.add(w.tabId);
 try{if(w.expires<Date.now())throw Error('Browser watch expired');const result=await call('/watch/share',{token:w.token,page:m.page});if(result.status==='ok'){watches.delete(w.tabId);await save();await badge(w.tabId,'✓','Page received — Inferint can continue the original research');}return result;}
 catch(e){await stop(w.tabId,e.message);throw e;}finally{active.delete(w.tabId);}
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{message(m,sender).then(reply,e=>reply({error:e.message}));return true;});
chrome.tabs.onUpdated.addListener((id,change,tab)=>{loaded.then(async()=>{const w=watches.get(id);if(!w)return;if(tab.url&&new URL(tab.url).origin!==new URL(w.url).origin)return stop(id,'Login/navigation left the approved site');if(change.status==='complete'||change.url&&H.samePage(tab.url,w.url))await inject(w);}).catch(e=>stop(id,e.message));});
chrome.tabs.onRemoved.addListener(id=>{loaded.then(()=>stop(id,'The watched tab was closed'));});
