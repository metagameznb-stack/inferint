'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),crypto=require('node:crypto');
const turn=()=>new Promise(setImmediate);
function fixture({catalogDelay=false}={}){const elements=new Map(),listeners=new Map(),requests=[],deferred=[],audioSources=[],contexts=[];let receive,selectedVoice=0,resolveCatalog;
 class Option{constructor(text,value){this.textContent=text;this.value=value;}}
 const element=id=>{if(!elements.has(id))elements.set(id,{value:'',dataset:{},options:[],textContent:'',hidden:false,disabled:false,replaceChildren(...items){this.options=items;},focus(){},dispatchEvent(){},setAttribute(){},showModal(){this.open=true;},close(){this.open=false;this.onclose?.();}});return elements.get(id);};
 const document={hidden:false,body:{append(){}},createElement:()=>element('voice-picker'),getElementById:element,addEventListener:(n,fn)=>listeners.set('document:'+n,fn)};
 class Context{constructor(){this.currentTime=0;this.destination={};this.closed=false;contexts.push(this);}async resume(){}async close(){this.closed=true;}createBuffer(_channels,length){const data=new Float32Array(length);return {duration:length/16000,getChannelData:()=>data};}createBufferSource(){const source={playbackRate:{value:1},connect(){},start(){this.started=true;},stop(){this.stopped=true;}};audioSources.push(source);return source;}}
 const api={onEvent:fn=>receive=fn,call:async(method,p)=>{requests.push({method,p});if(['speech-speak','speech-preview','speech-speak-cowork'].includes(method))return new Promise((resolve,reject)=>deferred.push({method,p,resolve,reject}));if(method==='speech-voices'){const catalog={voiceKey:'tts-model',label:'Test speaking model',selected:selectedVoice,voices:[{index:0,label:'Alto'},{index:1,label:'Tenor'}]};return catalogDelay?new Promise(r=>resolveCatalog=()=>r(catalog)):catalog;}if(method==='speech-voice'){selectedVoice=p.index;return {};}if(method==='speech-status')return {available:true,profiles:[],selected:{},routes:{},busy:false};if(method==='capability-controls-status')return {features:[]};return {};}};
 const window={inferint:api,InferintSpeechChat:()=> 'chat',addEventListener:(n,fn)=>listeners.set('window:'+n,fn),dispatchEvent:e=>listeners.get('window:'+e.type)?.(e)};
 const context=vm.createContext({window,document,navigator:{mediaDevices:{enumerateDevices:async()=>[],addEventListener(){}}},AudioContext:Context,Option,CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}},Event:class{},crypto:{randomUUID:()=>crypto.randomUUID()},atob:s=>Buffer.from(s,'base64').toString('binary'),btoa:s=>Buffer.from(s,'binary').toString('base64'),setTimeout,clearTimeout,Uint8Array,Float32Array,Promise});
 vm.runInContext(fs.readFileSync(require.resolve('../src/renderer/speech-panel.js'),'utf8'),context);window.InferintSpeech.init();
 return {speech:window.InferintSpeech,resolveCatalog:()=>resolveCatalog?.(),requests,deferred,audioSources,contexts,document,elements,async emit(row){receive({type:'speech',data:row});await turn();},async pending(){while(!deferred.length)await turn();return deferred.at(-1);},hide(){document.hidden=true;listeners.get('document:visibilitychange')();}};
}
test('renderer Stop during setup rejects late metadata and audio without reviving playback',async()=>{const f=fixture(),playing=f.speech.playCowork({kind:'observation',id:'answer'}),pending=await f.pending();assert.equal(f.speech.playbackState().pending,true);await f.speech.stopPlayback('cowork');await f.emit({type:'segment-start',id:'old',index:0,requestId:pending.p.requestId});await f.emit({type:'audio',id:'old',index:0,sequence:0,requestId:pending.p.requestId,sampleRate:16000,data:'AAAAAA=='});pending.resolve({id:'old',spokenText:'Late answer'});await playing;assert.equal(f.speech.playbackState().active,false);assert.equal(f.speech.playbackState().pending,false);assert.equal(f.audioSources.length,0);assert.ok(f.contexts.every(c=>c.closed));});
test('renderer binds streamed audio to its current request, acknowledges played audio, and stops sources',async()=>{const f=fixture();let playing=f.speech.playCowork({kind:'observation',id:'one'}),first=await f.pending();first.resolve({id:'one',spokenText:'First answer'});await playing;await f.speech.stopPlayback();playing=f.speech.playCowork({kind:'video',id:'two'});while(f.deferred.length<2)await turn();const second=f.deferred.at(-1);second.resolve({id:'two',spokenText:'Second answer',caption:'Clip @ 1s'});await playing;
 await f.emit({type:'segment-start',id:'one',index:0,requestId:first.p.requestId});await f.emit({type:'audio',id:'one',index:0,sequence:0,requestId:first.p.requestId,sampleRate:16000,data:'AAAAAA=='});assert.equal(f.audioSources.length,0);
 await f.emit({type:'segment-start',id:'two',index:0,requestId:second.p.requestId});await f.emit({type:'audio',id:'two',index:0,sequence:0,requestId:second.p.requestId,sampleRate:16000,data:'AAAAAA=='});await f.emit({type:'segment-done',id:'two',index:0,requestId:second.p.requestId});assert.equal(f.audioSources.length,1);assert.equal(f.requests.some(r=>r.method==='speech-played'),false);f.audioSources[0].onended();await turn();assert.equal(f.requests.filter(r=>r.method==='speech-played').length,1);await f.emit({type:'segment-start',id:'two',index:1,requestId:second.p.requestId});await f.emit({type:'audio',id:'two',index:1,sequence:0,requestId:second.p.requestId,sampleRate:16000,data:'AAAAAA=='});await f.speech.stopPlayback();assert.equal(f.audioSources[1].stopped,true);assert.equal(f.speech.playbackState().scope,null);
});
test('hiding the renderer during setup cancels playback and ignores the eventual response',async()=>{const f=fixture(),playing=f.speech.playCowork({kind:'observation',id:'answer'}),pending=await f.pending();f.hide();pending.resolve({id:'hidden',spokenText:'Hidden answer'});await playing;assert.equal(f.speech.playbackState().active,false);assert.equal(f.speech.playbackState().pending,false);assert.ok(f.requests.some(r=>r.method==='speech-stop-playback'));assert.ok(f.contexts.every(c=>c.closed));});

test('chat voice picker loads voices without microphone capture and selects before sampling',async()=>{
 const f=fixture();await f.speech.chooseVoice();assert.equal(f.elements.get('voice-picker').open,true);assert.equal(f.elements.get('voice-choice').options[1].textContent,'Tenor');assert.equal(f.requests.some(r=>/capture|speech-prepare/.test(r.method)),false);
 f.elements.get('voice-choice').value='1';await f.elements.get('voice-choice').onchange();assert.deepEqual(JSON.parse(JSON.stringify(f.requests.find(r=>r.method==='speech-voice').p)),{index:1,voiceKey:'tts-model'});
 const playing=f.elements.get('voice-sample').onclick(),pending=await f.pending();assert.equal(pending.method,'speech-preview');assert.equal(pending.p.voiceKey,'tts-model');assert.equal(pending.p.voiceIndex,1);pending.resolve({id:'sample',spokenText:'Voice sample'});await playing;assert.equal(f.speech.playbackState().active,true);
 f.elements.get('voice-picker').close();await turn();assert.equal(f.speech.playbackState().active,false);assert.equal(f.requests.at(-1).method,'speech-stop-playback');
});
test('closing the voice picker while loading ignores its eventual catalog',async()=>{
 const f=fixture({catalogDelay:true}),opening=f.speech.chooseVoice();while(!f.requests.some(r=>r.method==='speech-voices'))await turn();f.elements.get('voice-picker').close();f.resolveCatalog();await opening;assert.equal(f.elements.get('voice-picker').open,false);assert.equal(f.elements.get('voice-choice').options.length,0);assert.equal(f.requests.some(r=>r.method==='speech-voice'),false);
});

test('Speech-page voice selection snapshots the intended voice before asynchronous refresh',async()=>{const f=fixture();const selector=f.document.getElementById('speech-voice');selector.value='1';const changing=selector.onchange();selector.value='0';await changing;assert.equal(f.requests.find(r=>r.method==='speech-voice').p.index,1);});
test('Done stops the sample before closing and does not issue a later duplicate stop',async()=>{const f=fixture();await f.speech.chooseVoice();const before=f.requests.filter(r=>r.method==='speech-stop-playback').length;await f.elements.get('voice-picker-close').onclick();await turn();assert.equal(f.elements.get('voice-picker').open,false);assert.equal(f.requests.filter(r=>r.method==='speech-stop-playback').length,before+1);});

test('hiding an idle text chat sends no speech stop requests',async()=>{
 const f=fixture();await turn();f.hide();await turn();
 assert(!f.requests.some(r=>r.method.startsWith('speech-stop')));
});
test('preferred voice mode syncs from stored prefs and persists a new choice from settings',async()=>{
 const f=fixture();await turn();await turn();
 const mode=f.document.getElementById('speech-voice-mode');
 assert.equal(mode.value,'auto');
 mode.value='dictation';
 await mode.onchange();
 const call=f.requests.find(r=>r.method==='ui-prefs-set');
 assert.ok(call,'ui-prefs-set invoked');
 assert.equal(call.p.voiceMode,'dictation');
 assert.match(f.document.getElementById('speech-status').textContent,/Preferred voice mode saved/);
 assert.match(f.document.getElementById('speech-status').textContent,/dictation/i);
});
