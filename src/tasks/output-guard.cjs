'use strict';

// Runs in the host, on deltas from the server. No model cooperation required.
// Deliberately conservative: exact sustained textual cycles, not semantic similarity.
class OutputGuard {
 constructor({minimumChars=768,repeats=8,maxPeriod=512,maxBuffer=16384,checkEvery=64}={}){
  Object.assign(this,{minimumChars,repeats,maxPeriod,maxBuffer,checkEvery});this.channels=new Map();
 }
 observe(channel,delta){
  if(typeof delta!=='string'||!delta)return null;
  const state=this.channels.get(channel)||{buffer:'',received:0,checked:0};
  state.buffer=(state.buffer+delta).slice(-this.maxBuffer);state.received+=delta.length;this.channels.set(channel,state);
  if(state.received<this.minimumChars||state.received-state.checked<this.checkEvery)return null;
  state.checked=state.received;
  const data=state.buffer;
  for(let period=24;period<=Math.min(this.maxPeriod,Math.floor(data.length/this.repeats));period++){
   const unit=data.slice(-period),words=unit.match(/[a-zA-Z]{3,}/g)||[];
   // Punctuation, padding, repeated numeric tables and single identifiers are common valid output.
   if(new Set(words.map(w=>w.toLowerCase())).size<4||words.join('').length<24)continue;
   let count=1;
   while(count<this.repeats&&data.slice(-(count+1)*period,-count*period)===unit)count++;
   if(count>=this.repeats)return {kind:'repeated_output',channel,period,repeats:count,received:state.received,message:'Sustained exact repetition detected in '+channel+' output; Inferint interrupted generation.'};
  }
  return null;
 }
}
module.exports={OutputGuard};
