'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),{parseHTML}=require('linkedom');
const copy=require('../src/renderer/ui-help.js'),mount=require('../src/renderer/ui-tooltips.js');
function fixture({off=false,blocked=false}={}){
 const {window,document}=parseHTML('<!doctype html><html><body><button data-ui-help-toggle></button><section id="view-speech" class="view"><h2>Speech</h2><label for="speech-speed">Speed</label><select id="speech-speed" title="Playback speed"><option>1x</option></select><button id="speech-preview" disabled>Preview voice</button></section></body></html>');
 const make=document.createElement.bind(document);document.createElement=tag=>{const n=make(tag);n.focus=()=>{};if(tag==='dialog'){n.showModal=()=>{n.open=true;};n.close=()=>{n.open=false;};}return n;};
 const saved=new Map([["inferint.ui.tooltips.v1",off?'off':'on']]);window.InferintUIHelpText=copy;window.InferintSettingTooltips={hide(){}};window.localStorage={getItem:k=>{if(blocked)throw Error('blocked');return saved.get(k);},setItem:(k,v)=>{if(blocked)throw Error('blocked');saved.set(k,v);}};
 window.innerWidth=800;window.innerHeight=600;for(const n of document.querySelectorAll('*'))n.getBoundingClientRect=()=>({left:20,top:30,bottom:50});const help=mount(window);return {window,document,help,saved};
}
test('help covers all static controls and explains advanced slider bounds without inventing server support',()=>{
 const {document}=parseHTML(fs.readFileSync('src/renderer/index.html','utf8'));const {window}=parseHTML('<html><body></body></html>');window.document.body.append(...[...document.body.children].map(n=>n.cloneNode(true)));window.InferintUIHelpText=copy;window.localStorage={getItem(){},setItem(){}};const help=mount(window),a=help.audit();assert.ok(a.controls>=145);assert.equal(a.controls,a.covered);assert.deepEqual(a.uncovered,[]);
 const d=copy.explain({label:'A server option',kind:'input',type:'range',min:1,max:8,step:1});assert.match(d.text,/Minimum: 1/);assert.match(d.text,/Maximum: 8/);assert.match(d.text,/Apply/);assert.match(copy.explain({id:'profile-args'}).text,/JSON list/);
});
test('on/off controls suppress help and native titles, and preference survives another mount',()=>{
 const f=fixture();assert.equal(f.help.audit().covered,2);assert.equal(f.document.getElementById('speech-speed').getAttribute('title'),null);f.help.show(f.document.getElementById('speech-speed'));assert.equal(f.document.getElementById('ui-help-tooltip').hidden,false);f.help.setEnabled(false);f.help.show(f.document.getElementById('speech-speed'));assert.equal(f.document.getElementById('ui-help-tooltip').hidden,true);assert.equal(f.saved.get('inferint.ui.tooltips.v1'),'off');assert.equal(f.document.querySelector('[data-ui-help-toggle]').getAttribute('aria-pressed'),'false');const second=fixture({off:true});assert.equal(second.help.enabled(),false);
});
test('dynamic controls and disabled controls receive help without changing their values or labels',async()=>{
 const f=fixture(),card=f.document.createElement('section');card.className='card';card.innerHTML='<h3>Avatar</h3><label>Opacity<input id="opacity-test" type="range" min="0" max="1" step="0.1" value="0.4"></label>';f.document.body.append(card);await new Promise(r=>setTimeout(r,130));const input=f.document.getElementById('opacity-test');assert.equal(input.dataset.uiHelp,'catalog');assert.equal(input.getAttribute('value'),'0.4');assert.equal(f.help.labelFor(input),'Opacity');assert.match(f.help.description(f.document.getElementById('speech-preview')).detail,/Unavailable/);assert.ok(card.querySelector('.ui-panel-help'));
});
test('hiding help preserves existing descriptions and storage failure does not disable the interface',()=>{
 const f=fixture({blocked:true}),n=f.document.getElementById('speech-speed');n.setAttribute('aria-describedby','existing-note');f.help.show(n);assert.match(n.getAttribute('aria-describedby'),/existing-note/);f.help.hide();assert.equal(n.getAttribute('aria-describedby'),'existing-note');assert.doesNotThrow(()=>f.help.setEnabled(false));assert.equal(f.help.enabled(),false);
});
test('plain wording changes display terms without changing setting identifiers',()=>{
 assert.equal(copy.plain('Context allocation (tokens)'),'Conversation space (tokens)');assert.equal(copy.explain({id:'model',label:'Model'}).source,'catalog');assert.match(copy.explain({id:'model'}).text,/desktop/);assert.ok(Object.keys(copy.panels).filter(id=>id.startsWith('view-')).length===12);
});
test('panel help remains functional after a screen is cloned and does not add duplicate buttons',async()=>{
 const f=fixture(),original=f.document.getElementById('view-speech'),clone=original.cloneNode(true);original.remove();f.document.body.append(clone);await new Promise(r=>setTimeout(r,130));f.help.refresh();assert.equal(clone.querySelectorAll('.ui-panel-help').length,1);clone.querySelector('.ui-panel-help').click();const guide=f.document.getElementById('ui-help-guide');assert.equal(guide.open,true);assert.match(guide.textContent,/Unavailable/);f.help.setEnabled(false);assert.equal(f.document.getElementById('ui-help-guide'),null);
});
test('a keyboard focus event opens help after its delay and Escape dismisses it',async()=>{
 const f=fixture(),n=f.document.getElementById('speech-speed');n.dispatchEvent(new f.window.Event('focusin',{bubbles:true}));await new Promise(r=>setTimeout(r,400));assert.equal(f.document.getElementById('ui-help-tooltip').hidden,false);const e=new f.window.Event('keydown',{bubbles:true});e.key='Escape';f.document.dispatchEvent(e);assert.equal(f.document.getElementById('ui-help-tooltip').hidden,true);
});
test('a batched panel update describes nested controls once instead of rescanning each child',async()=>{
 const f=fixture(),panel=f.document.createElement('section');panel.className='card';f.document.body.append(panel);panel.append(f.document.createElement('h3'));let reads=0;
 for(let i=0;i<100;i++){const label=f.document.createElement('label');label.textContent='Field '+i;const n=f.document.createElement('input');n.type='number';n.min='0';n.max='100';const read=n.getAttribute.bind(n);n.getAttribute=k=>{if(k==='min')reads++;return read(k);};label.append(n);panel.append(label);}
 await new Promise(r=>setTimeout(r,150));assert.equal(reads,100);
});
test('native label associations avoid document-wide label searches on each control',()=>{
 const f=fixture(),n=f.document.getElementById('speech-speed'),label=f.document.querySelector('label');Object.defineProperty(n,'labels',{value:[label]});const query=f.document.querySelectorAll.bind(f.document);let globalLookups=0;f.document.querySelectorAll=s=>{if(s==='label[for]')globalLookups++;return query(s);};assert.equal(f.help.labelFor(n),'Speed');assert.equal(globalLookups,0);
});
test('dialog help is placed above its backdrop and can return to the main screen afterward',()=>{
 const f=fixture(),dialog=f.document.createElement('dialog'),field=f.document.createElement('input');dialog.setAttribute('open','');field.setAttribute('aria-label','Example field');field.getBoundingClientRect=()=>({left:20,top:30,bottom:50});dialog.append(field);f.document.body.append(dialog);f.help.show(field);const popup=f.document.getElementById('ui-help-tooltip');assert.equal(popup.parentElement,dialog);dialog.remove();f.help.show(f.document.getElementById('speech-speed'));assert.equal(popup.parentElement,f.document.body);assert.equal(popup.hidden,false);
});
