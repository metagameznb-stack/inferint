'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../src/renderer/shortcuts.js');

const evt=o=>Object.assign({key:'',altKey:false,ctrlKey:false,metaKey:false,shiftKey:false,target:{tagName:'BODY'}},o);

test('the shortcut registry is well-formed: unique ids, parseable combos, known run targets',()=>{
 const ids=new Set();
 const runs=new Set(['view','newChat','toggleHelp','help']);
 assert.ok(S.REGISTRY.length>=10,'expected a meaningful shortcut set');
 for(const e of S.REGISTRY){
  assert.ok(e.id&&typeof e.id==='string');
  assert.ok(!ids.has(e.id),'duplicate id '+e.id);ids.add(e.id);
  assert.match(e.combo,/^(?:(?:Alt|Ctrl|Shift)\+)+[A-Za-z0-9?/]$/,'malformed combo: '+e.combo);
  assert.ok(runs.has(e.run),'unknown run target '+e.run);
  assert.ok(e.label&&typeof e.label==='string','every shortcut needs a plain-language label');
  if(e.run==='view')assert.ok(e.arg,'view shortcut must name a view');
 }
});

test('parse reads modifiers and the literal key',()=>{
 assert.deepEqual(S.parse('Alt+1'),{key:'1',alt:true,ctrl:false,shift:false});
 assert.deepEqual(S.parse('Ctrl+Shift+N'),{key:'n',alt:false,ctrl:true,shift:true});
 assert.deepEqual(S.parse('Ctrl+/'),{key:'/',alt:false,ctrl:true,shift:false});
 assert.deepEqual(S.parse('Shift+?'),{key:'?',alt:false,ctrl:false,shift:true});
});

test('match fires the right entry for each registered combo',()=>{
 assert.equal(S.match(evt({key:'1',altKey:true})).id,'view-chat');
 assert.equal(S.match(evt({key:'2',altKey:true})).id,'view-servers');
 assert.equal(S.match(evt({key:'3',altKey:true})).id,'view-health');
 assert.equal(S.match(evt({key:'n',ctrlKey:true,shiftKey:true})).id,'new-chat');
 assert.equal(S.match(evt({key:'/',ctrlKey:true})).id,'toggle-tooltips');
 assert.equal(S.match(evt({key:'?',shiftKey:true})).id,'shortcut-help');
 // Cmd is treated as Ctrl (Mac)
 assert.equal(S.match(evt({key:'n',metaKey:true,shiftKey:true})).id,'new-chat');
});

test('match never hijacks typing or a wrong/absent modifier',()=>{
 // editable fields suppress every shortcut
 assert.equal(S.match(evt({key:'1',altKey:true,target:{tagName:'INPUT'}})),null);
 assert.equal(S.match(evt({key:'/',ctrlKey:true,target:{tagName:'TEXTAREA'}})),null);
 assert.equal(S.match(evt({key:'n',ctrlKey:true,shiftKey:true,target:{isContentEditable:true}})),null); // contentEditable counts as typing
 // wrong or missing modifiers do not match
 assert.equal(S.match(evt({key:'1'})),null);                       // Alt+1 without Alt
 assert.equal(S.match(evt({key:'1',ctrlKey:true})),null);          // Alt+1 with Ctrl instead
 assert.equal(S.match(evt({key:'n',ctrlKey:true})),null);          // Ctrl+Shift+N without Shift
 assert.equal(S.match(evt({key:'n',shiftKey:true})),null);         // without Ctrl
 assert.equal(S.match(evt({key:'/',ctrlKey:true,shiftKey:true})),null); // Ctrl+/ with extra Shift
 assert.equal(S.match(evt({key:'a',altKey:true})),null);           // unregistered key
 assert.equal(S.match(evt({key:'?'})),null);                       // '?' without Shift
 assert.equal(S.match(null),null);
});

test('list exposes the registry as data for a shared help surface',()=>{
 const l=S.list();
 assert.equal(l.length,S.REGISTRY.length);
 assert.ok(l.every(e=>e.id&&e.combo&&e.label));
 assert.ok(l.some(e=>e.id==='view-chat'&&e.combo==='Alt+1'));
});

test('init installs one keydown handler that dispatches to the supplied callbacks',()=>{
 let captured=null;const removed=[];
 globalThis.document={addEventListener:(t,h)=>{if(t==='keydown')captured=h;},removeEventListener:(t,h)=>removed.push(h),getElementById:()=>null,createElement:()=>({style:{},append(){},addEventListener(){}}),body:{append(){}}};
 const calls=[];
 S.init({view:a=>calls.push(['view',a]),newChat:()=>calls.push(['newChat']),toggleHelp:()=>calls.push(['toggleHelp'])});
 assert.equal(typeof captured,'function','a keydown handler was installed');
 let prevented=0;
 const fire=e=>captured(Object.assign({preventDefault:()=>{prevented++;}},e));
 fire(evt({key:'1',altKey:true}));
 assert.deepEqual(calls,[['view','chat']]);
 assert.equal(prevented,1,'preventDefault called on a match');
 fire(evt({key:'a',altKey:true}));                 // no match -> no dispatch, no prevent
 assert.equal(calls.length,1);
 assert.equal(prevented,1);
 fire(evt({key:'/',ctrlKey:true}));
 assert.deepEqual(calls.at(-1),['toggleHelp']);
 // a second init() is a no-op (single handler, never double-wired)
 S.init({view:()=>calls.push('again')});
 fire(evt({key:'2',altKey:true}));
 assert.equal(calls.filter(c=>c==='again').length,0,'init must not install a second handler');
 delete globalThis.document;
});

test('init refuses a wiring whose handler keys do not cover the registry runs',()=>{
 globalThis.document={addEventListener:()=>{},removeEventListener:()=>{},getElementById:()=>null,createElement:()=>({style:{},append(){},addEventListener(){}}),body:{append(){}}};
 // Fresh module instance: the earlier init test already set its installed flag.
 const modulePath = require.resolve('../src/renderer/shortcuts.js');
 delete require.cache[modulePath];
 const S2 = require('../src/renderer/shortcuts.js');
 // The historical bug: passing the view switcher under the wrong key ('setView'
 // instead of the registry's run name 'view') silently disabled every view
 // shortcut. init() must throw instead of installing a dead handler.
 assert.throws(()=>S2.init({setView:()=>{},newChat:()=>{},toggleHelp:()=>{}}),/no handler for run "view"/);
 // A complete wiring passes the same contract.
 assert.doesNotThrow(()=>S2.init({view:()=>{},newChat:()=>{},toggleHelp:()=>{}}));
 delete globalThis.document;
});