'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {VoiceActivity}=require('../src/renderer/voice-activity.js');
const turn=()=>new Promise(setImmediate),silence=()=>new Int16Array(1600);
const speech=()=>Int16Array.from({length:1600},(_,i)=>Math.round(Math.sin(i*2*Math.PI*180/16000)*5000));
test('activity gate ignores silence, isolated taps and high-frequency hiss, retaining speech until a real pause',()=>{
 const v=new VoiceActivity();for(let i=0;i<30;i++)assert.equal(v.accept(silence()).start,undefined);
 assert.equal(v.accept(speech()).start,undefined);v.accept(silence());assert.equal(v.active,false);
 const hiss=Int16Array.from({length:1600},(_,i)=>i%2?5000:-5000);for(let i=0;i<20;i++)assert.equal(v.accept(hiss).start,undefined);
 v.noise=.002;let starts=0;for(let i=0;i<8;i++)starts+=!!v.accept(speech()).start;assert.equal(starts,1);
 for(let i=0;i<10;i++)assert.equal(v.accept(silence()).end,undefined);assert.equal(v.active,true);
 v.accept(speech());for(let i=0;i<13;i++)assert.equal(v.accept(silence()).end,undefined);assert.equal(v.accept(silence()).end,true);
});
test('blocking playback resets activity and the utterance duration has an independent ceiling',()=>{const v=new VoiceActivity({maxMs:500});v.accept(speech());v.accept(speech());assert.equal(v.accept(speech(),{blocked:true}).start,undefined);assert.equal(v.active,false);let ended;for(let i=0;i<5;i++)ended=v.accept(speech());assert.equal(ended.end,true);assert.equal(ended.reason,'limit');});
function fixture({deferStart=false,deferFrame=false,interruptions=false}={}){
 const calls=[],events=[],listeners=new Map(),tracks=[],nodes=[];let clock=0,releaseStart,releaseFrame;
 class Context{constructor(){this.audioWorklet={addModule:async()=>{}};this.destination={};}createMediaStreamSource(){return {connect(){}};}async resume(){}async close(){this.closed=true;}}
 class Worklet{constructor(){this.port={onmessage:null};nodes.push(this);}connect(){}disconnect(){}}
 const api={async call(name,p){calls.push({name,p});if(name==='voice-listen-start')return {maxSeconds:600};if(name==='voice-listen-ping')return {remainingMs:500000};if(name==='voice-capture-start'){if(deferStart)await new Promise(r=>releaseStart=r);return {id:'capture-'+calls.filter(c=>c.name==='voice-capture-start').length,turnId:'turn'};}if(name==='speech-frame'&&deferFrame)await new Promise(r=>releaseFrame=r);return {};}};
 const window={inferint:api,InferintVoiceActivity:VoiceActivity,InferintSpeech:{stopPlayback:async()=>{}},dispatchEvent:e=>{events.push({type:e.type,detail:e.detail});listeners.get(e.type)?.(e);},addEventListener:(name,fn)=>listeners.set(name,fn)};
 const document={hidden:false,addEventListener:(n,fn)=>listeners.set('document:'+n,fn)};
 const navigator={mediaDevices:{getUserMedia:async()=>{const t={stopped:false,stop(){this.stopped=true;},getSettings:()=>({echoCancellation:true})};tracks.push(t);return {getTracks:()=>[t],getAudioTracks:()=>[t]};}}};
 vm.runInNewContext(fs.readFileSync('src/renderer/handsfree-voice.js','utf8'),{window,document,navigator,performance:{now:()=>clock},AudioContext:Context,AudioWorkletNode:Worklet,CustomEvent:class{constructor(type,{detail}){this.type=type;this.detail=detail;}},Int16Array,Uint8Array,btoa:s=>Buffer.from(s,'binary').toString('base64'),setTimeout:(fn,ms)=>ms===20?setImmediate(fn):setTimeout(fn,ms),clearTimeout,setInterval,clearInterval});
 const hf=window.InferintHandsFree;hf.setVoice({active:true,phase:'ready'});
 return {hf,calls,events,tracks,nodes,document,listeners,start:()=>hf.start({sessionId:'session',allowInterruptions:interruptions}),releaseStart:()=>releaseStart?.(),releaseFrame:()=>releaseFrame?.(),async frame(pcm){clock+=100;nodes.at(-1).port.onmessage({data:{type:'frame',buffer:pcm.buffer}});await turn();},advance:ms=>clock+=ms};
}
test('hands-free automatically starts, retains pre-roll, ends on silence and can accept another utterance',async t=>{
 const f=fixture();t.after(()=>f.hf.stop());await f.start();for(let i=0;i<5;i++)await f.frame(silence());assert.equal(f.calls.some(c=>c.name==='voice-capture-start'),false);
 for(let i=0;i<7;i++)await f.frame(speech());for(let i=0;i<17;i++)await f.frame(silence());for(let i=0;i<20;i++)await turn();
 assert.equal(f.calls.filter(c=>c.name==='voice-capture-start').length,1);assert.equal(f.calls.filter(c=>c.name==='voice-capture-finish').length,1);
 const frames=f.calls.filter(c=>c.name==='speech-frame');assert.ok(frames.length>=10);assert.ok(frames.every(c=>Buffer.from(c.p.data,'base64').length<=8192));assert.ok(frames.reduce((n,c)=>n+Buffer.from(c.p.data,'base64').length,0)>=20*3200);assert.deepEqual(frames.map(c=>c.p.sequence),frames.map((_,i)=>i));assert.ok(Buffer.from(frames[0].p.data,'base64').every(b=>b===0),'Initial quiet pre-roll is retained');
 f.advance(300);for(let i=0;i<5;i++)await f.frame(speech());assert.equal(f.calls.filter(c=>c.name==='voice-capture-start').length,2);
});
test('speaker playback and its settling interval cannot become a question',async t=>{
 const f=fixture();t.after(()=>f.hf.stop());await f.start();f.hf.setPlayback({active:true});for(let i=0;i<20;i++)await f.frame(speech());assert.equal(f.calls.some(c=>c.name==='voice-capture-start'),false);
 f.hf.setPlayback({active:false});for(let i=0;i<5;i++)await f.frame(speech());assert.equal(f.calls.some(c=>c.name==='voice-capture-start'),false);f.advance(800);for(let i=0;i<5;i++)await f.frame(silence());for(let i=0;i<4;i++)await f.frame(speech());assert.equal(f.calls.filter(c=>c.name==='voice-capture-start').length,1);
});
test('headphones option detects speech during playback and interrupts without a Talk action',async t=>{const f=fixture({interruptions:true});t.after(()=>f.hf.stop());await f.start();f.hf.setVoice({active:true,phase:'speaking'});f.hf.setPlayback({active:true});for(let i=0;i<7;i++)await f.frame(speech());assert.equal(f.calls.filter(c=>c.name==='voice-capture-start').length,1);assert.ok(f.events.some(e=>e.detail?.status==='Interrupting reply…'));});
test('Stop during startup cannot revive a late capture or send buffered speech',async()=>{const f=fixture({deferStart:true});await f.start();for(let i=0;i<6;i++)await f.frame(speech());f.hf.stop();f.releaseStart();await turn();assert.ok(f.tracks.every(t=>t.stopped));assert.equal(f.calls.some(c=>c.name==='speech-frame'),false);assert.equal(f.hf.state().running,false);});
test('recognition backpressure is bounded and closes the microphone rather than queuing indefinitely',async()=>{const f=fixture({deferFrame:true});await f.start();for(let i=0;i<90;i++)await f.frame(speech());assert.equal(f.hf.state().running,false);assert.ok(f.tracks.every(t=>t.stopped));assert.ok(f.events.some(e=>e.type==='inferint-handsfree-failed'&&/fell behind/.test(e.detail.message)));f.releaseFrame();await turn();});
test('expiry, page hiding and microphone disconnection stop local audio without restarting',async()=>{for(const action of ['expiry','hide','device']){const f=fixture();await f.start();if(action==='expiry'){f.advance(16000);await f.frame(speech());}if(action==='hide'){f.document.hidden=true;f.listeners.get('document:visibilitychange')();}if(action==='device')f.tracks[0].onended();assert.equal(f.hf.state().running,false);assert.ok(f.tracks.every(t=>t.stopped));assert.ok(f.calls.some(c=>c.name==='voice-stop'));}});

test('long speaker echo cannot restart capture after the fixed delay without a quiet interval',async t=>{const f=fixture();t.after(()=>f.hf.stop());await f.start();f.hf.setPlayback({active:true});await f.frame(speech());f.hf.setPlayback({active:false});f.advance(1000);for(let i=0;i<20;i++)await f.frame(speech());assert.equal(f.calls.some(c=>c.name==='voice-capture-start'),false);assert.match(f.hf.state().status,/Waiting for quiet/);for(let i=0;i<5;i++)await f.frame(silence());for(let i=0;i<4;i++)await f.frame(speech());assert.equal(f.calls.filter(c=>c.name==='voice-capture-start').length,1);});
