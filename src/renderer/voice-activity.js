'use strict';
// Small local audio-activity gate. It is deliberately not a language/intent
// classifier: the existing recognizer must still produce the actual transcript.
class VoiceActivity {
 constructor({silenceMs=1400,maxMs=45000}={}){this.silenceMs=silenceMs;this.maxMs=maxMs;this.noise=.002;this.reset();}
 reset(){this.active=false;this.attack=0;this.quiet=0;this.duration=0;this.voiced=0;}
 accept(pcm,{blocked=false}={}){
  if(blocked){this.reset();return {level:0};}
  let energy=0,crossings=0;for(let i=0;i<pcm.length;i++){const v=pcm[i]/32768;energy+=v*v;if(i&&((pcm[i]<0)!==(pcm[i-1]<0)))crossings++;}
  const rms=Math.sqrt(energy/Math.max(1,pcm.length)),ms=pcm.length/16,zcr=crossings/Math.max(1,pcm.length);
  const speech=rms>=Math.max(this.active ? .006 : .009,this.noise*(this.active?2:3))&&zcr>=.008&&zcr<=.38;
  if(!this.active&&!speech){this.noise=Math.max(.001,Math.min(.02,this.noise*.97+rms*.03));}
  const result={level:Math.min(1,rms*8),speech};
  if(!this.active){this.attack=speech?this.attack+ms:0;if(this.attack>=180){this.active=true;this.duration=this.attack;this.voiced=this.attack;this.quiet=0;result.start=true;}}
  else{this.duration+=ms;if(speech){this.voiced+=ms;this.quiet=0;}else this.quiet+=ms;
   if(this.quiet>=this.silenceMs||this.duration>=this.maxMs){result.end=true;result.reason=this.duration>=this.maxMs?'limit':'silence';result.voicedMs=this.voiced;this.reset();}}
  return result;
 }
}
if(typeof module==='object'&&module.exports)module.exports={VoiceActivity};
else window.InferintVoiceActivity=VoiceActivity;
