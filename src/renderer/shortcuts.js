/* Plain-language keyboard shortcut layer (master-doc item 20, step 2).
 *
 * The registry below is the single source of truth: a data list keyed by action
 * that both the runtime handler and any help/shortcut surface read from, so the
 * simple and advanced UX layers can never drift apart. `match()` is a pure
 * function (registry in, matching entry out) so it is unit-testable without a
 * DOM. `init()` installs exactly one global keydown handler that dispatches to
 * callbacks supplied by the app. Shortcuts never fire while the user is typing in
 * an editable field, so they can't hijack text input. This is a keyboard *access*
 * layer over the existing controls — it triggers the same actions the buttons do.
 */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.InferintShortcuts=api;})(globalThis,function(){'use strict';

// Data registry: combo -> action. `run` names a handler passed to init(); `arg`
// is an optional parameter (e.g. the view name). Labels are plain language.
const REGISTRY=[
 {id:'view-chat',combo:'Alt+1',run:'view',arg:'chat',label:'Chat'},
 {id:'view-servers',combo:'Alt+2',run:'view',arg:'servers',label:'Connections'},
 {id:'view-health',combo:'Alt+3',run:'view',arg:'health',label:'Dashboard'},
 {id:'view-runners',combo:'Alt+4',run:'view',arg:'runners',label:'Model servers'},
 {id:'view-projects',combo:'Alt+5',run:'view',arg:'projects',label:'Projects'},
 {id:'view-web',combo:'Alt+6',run:'view',arg:'web',label:'Web research'},
 {id:'view-memory',combo:'Alt+7',run:'view',arg:'memory',label:'Memory'},
 {id:'view-extensions',combo:'Alt+8',run:'view',arg:'extensions',label:'Tools & features'},
 {id:'view-logs',combo:'Alt+9',run:'view',arg:'logs',label:'Activity log'},
 {id:'new-chat',combo:'Ctrl+Shift+N',run:'newChat',label:'New conversation'},
 {id:'toggle-tooltips',combo:'Ctrl+/',run:'toggleHelp',label:'Turn tooltips on or off'},
 {id:'shortcut-help',combo:'Shift+?',run:'help',label:'Show keyboard shortcuts'},
];

// "Alt+1" / "Ctrl+Shift+N" / "Shift+?" -> {key,alt,ctrl,shift}. The final token is
// the key; the rest are modifiers.
function parse(combo){const parts=combo.split('+');const key=parts.pop().toLowerCase();return{key,alt:parts.includes('Alt'),ctrl:parts.includes('Ctrl'),shift:parts.includes('Shift')};}

function typing(target){if(!target)return false;const tag=String(target.tagName||'').toLowerCase();return tag==='input'||tag==='textarea'||tag==='select'||target.isContentEditable===true;}

/* Pure matcher: returns the registry entry for a key-event-like object
 * {key,altKey,ctrlKey,metaKey,shiftKey,target}, or null. Ctrl and Cmd are treated
 * alike. Never matches while the user is typing in an editable field. */
function match(evt){
 if(!evt)return null;
 if(typing(evt.target))return null;
 const key=String(evt.key||'').toLowerCase();
 const ctrl=!!(evt.ctrlKey||evt.metaKey);
 const alt=!!evt.altKey;
 const shift=!!evt.shiftKey;
 for(const entry of REGISTRY){
  const spec=parse(entry.combo);
  if(key!==spec.key)continue;
  if(ctrl!==spec.ctrl)continue;
  if(alt!==spec.alt)continue;
  if(spec.key==='?'){if(!shift)continue;}      // '?' already implies Shift
  else if(shift!==spec.shift)continue;
  return entry;
 }
 return null;
}

// The registry as plain data, for a shared help/shortcut surface.
function list(){return REGISTRY.map(e=>({id:e.id,combo:e.combo,label:e.label}));}

let installed=false;
// Install the single global handler. `handlers` maps run->callback:
// { view(name), newChat(), toggleHelp() }. `help` is handled internally.
function init(handlers) {
 handlers = handlers || {};
 if (installed || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
 // Wiring contract: every registry run target (except the internally handled
 // 'help') must be supplied as a function under its exact run name. A missing
 // handler would silently no-op the shortcut — fail loudly at wiring time.
 for (const e of REGISTRY) {
  if (e.run === 'help') continue;
  if (typeof handlers[e.run] !== 'function') throw Error('Shortcut wiring error: no handler for run "' + e.run + '" (action ' + e.id + ')');
 }
 installed = true;
 document.addEventListener('keydown',event=>{
  const entry=match(event);
  if(!entry)return;
  if(typeof event.preventDefault==='function')event.preventDefault();
  if(entry.run==='help'){showGuide();return;}
  const fn=handlers[entry.run];
  if(typeof fn==='function')fn(entry.arg);
 });
}

// A minimal, self-contained shortcut guide. Built from the same registry so it
// can never promise a shortcut that isn't wired.
function showGuide(){
 if(typeof document==='undefined'||!document.body)return;
 let dialog=document.getElementById?document.getElementById('shortcut-guide'):null;
 if(!dialog){
  dialog=document.createElement('dialog');
  dialog.id='shortcut-guide';
  dialog.className='shortcut-guide';
  document.body.append(dialog);
 }
 if(typeof dialog.replaceChildren==='function')dialog.replaceChildren();
 const heading=document.createElement('h2');heading.textContent='Keyboard shortcuts';dialog.append(heading);
 const dl=document.createElement('dl');
 for(const e of REGISTRY){
  const dt=document.createElement('dt');dt.textContent=e.combo;
  const dd=document.createElement('dd');dd.textContent=e.label;
  dl.append(dt,dd);
 }
 dialog.append(dl);
 const close=document.createElement('button');close.type='button';close.textContent='Close';
 close.addEventListener('click',()=>{if(typeof dialog.close==='function')dialog.close();else dialog.open=false;});
 dialog.append(close);
 if(typeof dialog.showModal==='function')dialog.showModal();else dialog.open=true;
}

return{REGISTRY,match,list,init,showGuide,parse};
});