'use strict';
const {VisionCompute}=require('../vision/compute.cjs');
class SpeechCompute extends VisionCompute{
 constructor(options={}){super({...options,label:'Speech'});}
 async chooseSpeech(profile,preference,bundle,loaded=false){
  if(profile.engine==='kokoro'){if(preference==='cuda')throw Error('Kokoro uses CPU; select another model for GPU speech');return {profile,runtime:bundle.runtimes[profile.runtime],compute:'cpu',reason:'Kokoro uses its CPU adapter.'};}
  const bytes=[...new Map((profile.modelPins||[]).map(p=>[p.path,p])).values()].reduce((n,p)=>n+p.bytes,0),choice=await this.choose({model:{bytes}},preference,{runtime:bundle.runtimes.cpu,cudaRuntime:bundle.runtimes.cuda},loaded);
  return {...choice,profile:{...profile,label:profile.label?.replace(/ · (CPU|CUDA|GPU)$/,'')+' · '+(choice.compute==='cuda'?'GPU':'CPU'),compute:choice.compute,runtime:choice.compute}};
 }
}
module.exports={SpeechCompute};
