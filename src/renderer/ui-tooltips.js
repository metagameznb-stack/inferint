/* One preference and one help surface for static and dynamically created UI. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory;else root.InferintUIHelp=factory(root);})(globalThis,function(win){
'use strict';
const doc=win.document,copy=win.InferintUIHelpText,key='inferint.ui.tooltips.v1';
const selector='button,input:not([type="hidden"]),select,textarea,summary,progress,meter,[role="slider"],[role="switch"],[role="tab"],[role="button"]';
const panelSelector='.view,.card,.control-module,dialog,[data-help-panel],#onboarding,#conversation-voice,#context-panel,#task-record';
const titles=new WeakMap(),panelButtons=new WeakMap(),queue=new Set();
let on=true,popup=null,guide=null,active=null,showTimer=null,hideTimer=null,scanTimer=null,returnFocus=null;
try{on=win.localStorage.getItem(key)!=='off';}catch{}
const element=(tag,text)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;return n;};
const owned=n=>!!n?.closest?.('#ui-help-tooltip,#ui-help-guide,.ui-panel-help');
function labelFor(n){
 let label=n.dataset.helpLabel||n.getAttribute('aria-label');
 if(!label&&n.getAttribute('aria-labelledby'))label=n.getAttribute('aria-labelledby').split(/\s+/).map(id=>doc.getElementById(id)?.textContent||'').join(' ');
 if(!label){const owner=n.labels?.[0]||n.closest('label')||(!('labels' in n)&&n.id?[...doc.querySelectorAll('label[for]')].find(l=>l.htmlFor===n.id):null);if(owner){const clone=owner.cloneNode(true);clone.querySelectorAll('input,select,textarea,button,.setting-help-trigger').forEach(x=>x.remove());label=clone.textContent;}}
 if(!label&&!['select','input','textarea','progress','meter'].includes(n.localName))label=n.textContent;
 return (label||n.getAttribute('placeholder')||n.id?.replaceAll('-',' ')||'This control').replace(/\s+/g,' ').trim().slice(0,180);
}
function description(n){
 if(n.matches('.ui-panel-help'))return panelDescription(n.closest(panelSelector));
 const settingId=n.dataset.settingInput||n.closest('[data-setting-id]')?.dataset.settingId;
 const setting=settingId&&win.InferintSettingHelp?.catalog[win.InferintSettingHelp.key({id:settingId})];
 const view=n.dataset.view&&'view-'+n.dataset.view;
 const panel=n.dataset.uiPanelHelp||view;
 const d=copy.explain({id:n.id,label:labelFor(n),kind:n.getAttribute('role')||n.localName,type:n.getAttribute('type'),setting,panel,title:titles.get(n)||n.dataset.help||'',min:n.getAttribute('min'),max:n.getAttribute('max'),step:n.getAttribute('step')});
 if(n.disabled)d.detail=[d.detail,'Unavailable right now. Check the section status and required setup.'].filter(Boolean).join(' ');
 return d;
}
function panelDescription(panel){
 const heading=panel.querySelector('h1,h2,h3,summary');
 const d=copy.explain({panel:panel.id,label:heading?.textContent?.replace(/\s*\?\s*$/,'')||panel.getAttribute('aria-label')||'This section',kind:'panel'});
 const view=panel.parentElement?.closest('.view');if(d.source==='context'&&view&&copy.panels[view.id])d.text=copy.panels[view.id][1];
 return d;
}
function hide(){
 clearTimeout(showTimer);clearTimeout(hideTimer);
 if(active){const ids=(active.getAttribute('aria-describedby')||'').split(/\s+/).filter(id=>id&&id!=='ui-help-tooltip');if(ids.length)active.setAttribute('aria-describedby',ids.join(' '));else active.removeAttribute('aria-describedby');}
 active=null;if(popup)popup.hidden=true;
}
function position(){
 if(!active||!popup||popup.hidden)return;
 if(!active.isConnected)return hide();
 const r=active.getBoundingClientRect(),w=popup.offsetWidth,h=popup.offsetHeight;
 if(r.bottom<0||r.top>win.innerHeight)return hide();
 popup.style.left=Math.max(8,Math.min(win.innerWidth-w-8,r.left))+'px';
 popup.style.top=(r.bottom+h+8<win.innerHeight?r.bottom+8:Math.max(8,r.top-h-8))+'px';
}
function show(n){
 if(!on||!n?.isConnected)return;
 hide();win.InferintSettingTooltips?.hide();
 if(!popup){popup=element('aside');popup.id='ui-help-tooltip';popup.className='ui-help-tooltip';popup.setAttribute('role','tooltip');popup.hidden=true;doc.body.append(popup);popup.addEventListener('pointerenter',()=>clearTimeout(hideTimer));popup.addEventListener('pointerleave',scheduleHide);}
 // Native HTML dialogs paint above the document, regardless of z-index.
 // Keep a dialog control's help in the same top-layer container.
 const container=n.closest('dialog[open]')||doc.body;if(popup.parentElement!==container)container.append(popup);
 const d=description(n);popup.replaceChildren(element('strong',d.label),element('p',d.text));if(d.detail)popup.append(element('p',d.detail));
 active=n;const ids=new Set((n.getAttribute('aria-describedby')||'').split(/\s+/).filter(Boolean));ids.add(popup.id);n.setAttribute('aria-describedby',[...ids].join(' '));popup.hidden=false;position();
}
function schedule(n){clearTimeout(showTimer);clearTimeout(hideTimer);if(on)showTimer=setTimeout(()=>show(n),350);}
function scheduleHide(){clearTimeout(showTimer);clearTimeout(hideTimer);hideTimer=setTimeout(hide,160);}
function controlFor(target){const n=target?.closest?.(selector);if(n?.matches('.ui-panel-help'))return n;return n&&!owned(n)&&!n.matches('.setting-help-trigger,[data-ui-help-toggle]')?n:null;}
function closeGuide(){if(!guide)return;if(guide.open)guide.close();guide.remove();guide=null;returnFocus?.focus?.();returnFocus=null;}
function showGuide(panel,trigger){
 if(!on||!panel)return;hide();closeGuide();win.InferintSettingTooltips?.hide();returnFocus=trigger;
 guide=element('dialog');guide.id='ui-help-guide';guide.className='ui-help-guide';guide.setAttribute('aria-labelledby','ui-help-guide-title');
 const d=panelDescription(panel),heading=element('h2',d.label);heading.id='ui-help-guide-title';guide.append(heading,element('p',d.text));
 const close=element('button','Close help');close.type='button';close.addEventListener('click',closeGuide);guide.append(close);
 const list=element('dl');
 for(const n of panel.querySelectorAll(selector)){
  if(owned(n)||n.matches('.setting-help-trigger,[data-ui-help-toggle],input[type="hidden"]'))continue;
  const text=description(n);list.append(element('dt',text.label),element('dd',[text.text,text.detail].filter(Boolean).join(' ')));
 }
 guide.append(list);guide.addEventListener('cancel',()=>{setTimeout(closeGuide,0);});doc.body.append(guide);guide.showModal();close.focus();
}
function panelHelp(panel){
 if(owned(panel)||panel.id==='ui-help-guide'||panelButtons.get(panel)?.isConnected)return;
 const existing=[...panel.querySelectorAll('.ui-panel-help')].find(n=>n.closest(panelSelector)===panel);
 if(existing){panelButtons.set(panel,existing);return;}
 const heading=panel.querySelector('h1,h2,h3');if(!heading||heading.closest(panelSelector)!==panel)return;
 const d=panelDescription(panel),button=element('button','?');button.type='button';button.className='ui-panel-help';button.dataset.uiPanelHelp=panel.id||'section';button.setAttribute('aria-label','Help with '+d.label);button.setAttribute('aria-haspopup','dialog');
 heading.append(button);panelButtons.set(panel,button);
}
function nodes(root,query){return [...(root.matches?.(query)?[root]:[]),...root.querySelectorAll(query)];}
function annotate(root){
 if(!root?.querySelectorAll||owned(root))return;
 for(const n of nodes(root,'[title]')){if(n.getAttribute('title'))titles.set(n,n.getAttribute('title'));n.removeAttribute('title');}
 for(const n of nodes(root,selector))if(!owned(n)&&!n.matches('.setting-help-trigger,[data-ui-help-toggle]'))n.dataset.uiHelp=description(n).source;
 for(const panel of nodes(root,panelSelector))panelHelp(panel);
 for(const button of doc.querySelectorAll('[data-ui-help-toggle]')){const text='Tooltips: '+(on?'on':'off');if(button.textContent!==text)button.textContent=text;button.setAttribute('aria-pressed',String(on));button.setAttribute('aria-label','Turn tooltips '+(on?'off':'on'));}
}
function setEnabled(value,persist=true){
 on=!!value;doc.documentElement.dataset.uiTooltips=on?'on':'off';
 if(!on){hide();closeGuide();win.InferintSettingTooltips?.hide();}
 if(persist)try{win.localStorage.setItem(key,on?'on':'off');}catch{}
 annotate(doc.body);
}
function flush(){
 clearTimeout(scanTimer);scanTimer=null;const roots=new Set(queue);queue.clear();
 // A renderer update can enqueue both a panel and all its new descendants.
 // Visit the outer subtree once instead of describing every control repeatedly.
 for(const n of roots){if(!n.isConnected)continue;let parent=n.parentElement;while(parent&&!roots.has(parent))parent=parent.parentElement;if(!parent)annotate(n);}
 if(active&&!active.isConnected)hide();
}
const observer=new win.MutationObserver(records=>{
 for(const r of records){if(owned(r.target))continue;if(r.type==='attributes')queue.add(r.target);else{for(const n of r.addedNodes){const candidate=n.nodeType===1?n:n.parentElement;if(candidate&&!owned(candidate))queue.add(candidate);}if(r.target?.matches?.(panelSelector))queue.add(r.target);}}
 if(queue.size&&!scanTimer)scanTimer=setTimeout(flush,80);
 if(active&&!active.isConnected)hide();
});
doc.addEventListener('pointerover',e=>{const n=controlFor(e.target);if(n&&!n.contains(e.relatedTarget))schedule(n);});
doc.addEventListener('pointerout',e=>{const n=controlFor(e.target);if(n&&!n.contains(e.relatedTarget))scheduleHide();});
doc.addEventListener('focusin',e=>{const n=controlFor(e.target);if(n)schedule(n);});
doc.addEventListener('focusout',scheduleHide);
doc.addEventListener('input',hide);
doc.addEventListener('pointerdown',e=>{if(!e.target.closest?.('#ui-help-tooltip'))hide();});
doc.addEventListener('keydown',e=>{if(e.key==='Escape')hide();if(e.key==='F1'&&on){const n=controlFor(doc.activeElement),panel=n?.closest(panelSelector);if(panel){e.preventDefault();showGuide(panel,n);}}});
doc.addEventListener('click',e=>{const button=e.target.closest?.('.ui-panel-help');if(button){e.preventDefault();e.stopPropagation();showGuide(button.closest(panelSelector),button);}else if(e.target.closest?.('[data-ui-help-toggle]')){e.preventDefault();setEnabled(!on);}});
win.addEventListener('resize',position);doc.addEventListener('scroll',position,true);
win.addEventListener('storage',e=>{if(e.key===key)setEnabled(e.newValue!=='off',false);});
setEnabled(on,false);observer.observe(doc.body,{childList:true,subtree:true,attributes:true,attributeFilter:['title']});
function audit(){const controls=nodes(doc.body,selector).filter(n=>!owned(n)&&!n.matches('.setting-help-trigger,[data-ui-help-toggle]'));return {enabled:on,controls:controls.length,covered:controls.filter(n=>!!n.dataset.uiHelp).length,panels:doc.querySelectorAll('.ui-panel-help').length,uncovered:controls.filter(n=>!n.dataset.uiHelp).map(n=>({id:n.id,kind:n.localName})),sources:controls.reduce((r,n)=>{const k=n.dataset.uiHelp||'missing';r[k]=(r[k]||0)+1;return r;},{})};}
return {enabled:()=>on,setEnabled,refresh:()=>annotate(doc.body),hide,show,showGuide,description,labelFor,audit};
});
