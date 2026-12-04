'use strict';
(() => {
 const api=window.inferint,now=()=>performance.now();
 let epoch=0,sessionId=null,stream=null,context=null,node=null,running=false,starting=false,heartbeat=null,pingPending=false,sessionTimer=null,leaseDeadline=0;
 let voice={phase:'off'},playback=false,interruptions=false,cooldown=0,settling=false,quietMs=0,vad=null,ring=[],turn=null,pump=null,turnSequence=0,status='Microphone off.',level=0,echoCancellation=false;
 const clean=e=>String(e?.message||e).replace(/^Error invoking remote method '[^']+': Error: /,'');
 function state(){return {running,starting,recording:!!turn,status,level,echoCancellation,interruptions};}
 function changed(text){if(text)status=text;window.dispatchEvent(new CustomEvent('inferint-handsfree-state',{detail:state()}));}
 function stop(){epoch++;running=false;starting=false;sessionId=null;turn=null;ring=[];settling=false;quietMs=0;vad?.reset();clearInterval(heartbeat);clearTimeout(sessionTimer);heartbeat=null;pingPending=false;sessionTimer=null;
  stream?.getTracks().forEach(t=>{t.onended=null;t.stop();});stream=null;node?.disconnect();node=null;context?.close().catch(()=>{});context=null;pump=null;level=0;changed('Microphone off.');}
 function fail(error){const old=sessionId;stop();if(old)api.call('voice-stop').catch(()=>{});window.dispatchEvent(new CustomEvent('inferint-handsfree-failed',{detail:{message:clean(error)}}));}
 async function ping(ticket){if(pingPending)return;pingPending=true;let timeout;try{const r=await Promise.race([api.call('voice-listen-ping',{sessionId}),new Promise((_,reject)=>timeout=setTimeout(()=>reject(Error('Hands-free connection lost')),8000))]);if(ticket===epoch)leaseDeadline=now()+Math.min(14000,r.remainingMs);}
  catch(error){if(ticket===epoch)fail(error);}finally{clearTimeout(timeout);if(ticket===epoch)pingPending=false;}}
 async function start({sessionId:id,deviceId,allowInterruptions=false}){
  stop();const ticket=epoch;sessionId=id;starting=true;interruptions=allowInterruptions;vad=new window.InferintVoiceActivity();changed('Preparing hands-free recognition…');
  try{const lease=await api.call('voice-listen-start',{sessionId:id});if(ticket!==epoch)return;leaseDeadline=now()+14000;heartbeat=setInterval(()=>ping(ticket),5000);
   const opened=await navigator.mediaDevices.getUserMedia({audio:{...(deviceId?{deviceId:{exact:deviceId}}:{}),channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
   if(ticket!==epoch||document.hidden){opened.getTracks().forEach(t=>t.stop());if(ticket===epoch)throw Error('Hands-free start cancelled');return;}
   stream=opened;echoCancellation=opened.getAudioTracks()[0]?.getSettings?.().echoCancellation===true;
   stream.getTracks().forEach(t=>t.onended=()=>{if(ticket===epoch)fail(Error('Microphone disconnected'));});
   context=new AudioContext();await context.audioWorklet.addModule('speech-capture.js');if(ticket!==epoch)return;
   node=new AudioWorkletNode(context,'inferint-capture');node.port.onmessage=e=>{if(ticket===epoch&&e.data.type==='frame')frame(new Int16Array(e.data.buffer));};
   context.createMediaStreamSource(stream).connect(node);node.connect(context.destination);await context.resume();if(ticket!==epoch)return;
   starting=false;running=true;cooldown=now()+200;changed('Listening hands-free. Pause briefly to send; Stop voice turns the microphone off.');
   sessionTimer=setTimeout(()=>{if(ticket===epoch)fail(Error('Hands-free session reached its ten-minute limit'));},Math.min(600000,lease.maxSeconds*1000));
  }catch(error){if(ticket===epoch){fail(error);throw error;}}
 }
 function allowed(){return running&&now()<leaseDeadline&&!document.hidden&&!['off','error','needs-setup','transcribing','preparing'].includes(voice.phase)&&(!playback||interruptions)&&now()>=cooldown;}
 function setVoice(value){voice=value;if(!value.active){if(running||starting)stop();return;}if(value.phase==='error'||value.phase==='needs-setup'){if(running||starting)stop();return;}
  if(turn?.capture&&value.phase==='ready'&&!value.turnId){turn=null;ring=[];vad?.reset();}if(running&&!turn)changed(playback&&!interruptions?'Replying · microphone on; detection paused to prevent speaker feedback.':value.phase==='thinking'||value.phase==='observing'?'Working · speak to interrupt.':'Listening hands-free. Pause briefly to send.');}
 function setPlayback(value){const active=value.active||value.pending;if(playback&&!active&&!turn){cooldown=now()+650;settling=!interruptions;quietMs=0;ring=[];vad?.reset();}playback=active;if(playback&&!interruptions&&!turn){ring=[];vad?.reset();}if(running&&!turn)changed(playback&&!interruptions?'Replying · microphone on; detection paused to prevent speaker feedback.':'Listening hands-free.');}
 function frame(pcm){
  if(!running)return;if(now()>=leaseDeadline)return fail(Error('Hands-free microphone lease expired'));
  // A fixed delay alone is insufficient in a reverberant room. Speaker mode
  // requires a quiet interval as well before another utterance may start.
  if(settling&&!turn){let e=0;for(const sample of pcm)e+=(sample/32768)**2;const rms=Math.sqrt(e/Math.max(1,pcm.length));quietMs=rms<Math.max(.006,vad.noise*2)?quietMs+pcm.length/16:0;
   if(now()<cooldown||quietMs<400){ring=[];vad.reset();if(status!=='Waiting for quiet after the reply · microphone on.')changed('Waiting for quiet after the reply · microphone on.');return;}
   settling=false;changed('Listening hands-free. Pause briefly to send.');}
  const blocked=!allowed()&&!turn,result=vad.accept(pcm,{blocked});level=result.level;
  window.dispatchEvent(new CustomEvent('inferint-handsfree-level',{detail:{level}}));
  if(blocked){ring=[];return;}
  if(!turn){ring.push(pcm);if(ring.length>5)ring.shift();if(result.start)beginTurn(ring.slice());}
  else if(!turn.ending){turn.frames.push(pcm);if(turn.frames.length>80)return fail(Error('Recognition startup or processing fell behind; this utterance was discarded'));drain(turn);if(result.end){turn.ending=true;finishTurn(turn);}}
 }
 async function beginTurn(preRoll){
  const ticket=epoch,t={id:++turnSequence,frames:preRoll,sequence:0,capture:null,ending:false,finishing:false};turn=t;ring=[];changed(playback?'Interrupting reply…':'Listening · pause briefly to send.');
  try{await window.InferintSpeech.stopPlayback();if(ticket!==epoch||turn!==t)return;
   const cap=await api.call('voice-capture-start',{sessionId});if(ticket!==epoch||turn!==t)return;t.capture=cap;drain(t);if(t.ending)finishTurn(t);
  }catch(error){if(ticket===epoch&&turn===t)fail(error);}
 }
 function drain(t){if(pump||!t.capture||turn!==t)return;const ticket=epoch;
  pump=(async()=>{while(ticket===epoch&&turn===t&&t.frames.length){let pcm=t.frames.shift();if(t.frames.length&&pcm.length===1600&&t.frames[0].length===1600){const merged=new Int16Array(3200);merged.set(pcm);merged.set(t.frames.shift(),1600);pcm=merged;}const bytes=new Uint8Array(pcm.buffer,pcm.byteOffset,pcm.byteLength);await api.call('speech-frame',{id:t.capture.id,sequence:t.sequence++,data:btoa(String.fromCharCode(...bytes))});await new Promise(r=>setTimeout(r,20));}})();
  const active=pump;pump.then(()=>{if(pump===active)pump=null;if(ticket===epoch&&turn===t){if(t.frames.length)drain(t);else if(t.ending)finishTurn(t);}},error=>{if(pump===active)pump=null;if(ticket===epoch&&turn===t)fail(error);});
 }
 async function finishTurn(t){if(t.finishing||!t.capture||t.frames.length||pump||turn!==t)return;t.finishing=true;const ticket=epoch;changed('Finalizing your words · microphone on; detection paused.');
  try{await api.call('voice-capture-finish',{id:t.capture.id,sessionId,turnId:t.capture.turnId});if(ticket!==epoch||turn!==t)return;turn=null;ring=[];vad.reset();cooldown=now()+200;changed('Working · speak to interrupt.');}
  catch(error){if(ticket===epoch&&turn===t)fail(error);}
 }
 window.InferintHandsFree={start,stop,state,setVoice,setPlayback};
 window.addEventListener('blur',()=>{if(running||starting)fail(Error('Hands-free stopped when the window lost focus'));});
 document.addEventListener('visibilitychange',()=>{if(document.hidden&&(running||starting))fail(Error('Hands-free stopped when the page was hidden'));});
 window.addEventListener('beforeunload',()=>stop());
})();
