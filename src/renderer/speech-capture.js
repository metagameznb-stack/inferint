'use strict';
class InferintCapture extends AudioWorkletProcessor {
 constructor(){super();this.samples=[];this.position=0;this.buffer=[];this.stopped=false;this.port.onmessage=event=>{if(event.data==='stop'){this.stopped=true;this.flush();this.port.postMessage({type:'stopped'});}};}
 flush(){if(!this.samples.length)return;const pcm=new Int16Array(this.samples.length);for(let i=0;i<pcm.length;i++)pcm[i]=Math.round(Math.max(-1,Math.min(1,this.samples[i]))*32767);this.samples=[];this.port.postMessage({type:'frame',buffer:pcm.buffer},[pcm.buffer]);}
 process(inputs){if(this.stopped)return true;const input=inputs[0]?.[0];if(!input)return true;for(let i=0;i<input.length;i++)this.buffer.push(input[i]);const step=sampleRate/16000;while(this.position+1<this.buffer.length){const at=Math.floor(this.position),fraction=this.position-at;this.samples.push(this.buffer[at]*(1-fraction)+this.buffer[at+1]*fraction);this.position+=step;if(this.samples.length>=1600)this.flush();}const consumed=Math.floor(this.position);this.buffer.splice(0,consumed);this.position-=consumed;return true;}
}
registerProcessor('inferint-capture',InferintCapture);
