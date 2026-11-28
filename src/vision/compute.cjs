'use strict';
const os=require('node:os'),{PlatformAdapter}=require('../platform.cjs');
const GiB=1024**3,RESERVE=2*GiB;
class VisionCompute{
 constructor({platform=new PlatformAdapter(),freeMemory=()=>os.freemem(),label='Vision'}={}){this.platform=platform;this.freeMemory=freeMemory;this.label=label;}
 async choose(profile,preference,bundle,loaded=false){
  const dataBytes=profile.model.bytes+(profile.projector?.bytes||0);if(this.freeMemory()<dataBytes+GiB)throw Error('Insufficient free system memory for this '+this.label.toLowerCase()+' model');
  if(preference==='cpu')return {compute:'cpu',runtime:bundle.runtime,reason:'CPU selected explicitly.'};
  let reason='A verified GPU runtime is not staged.';
  if(bundle.cudaRuntime){const gpu=(await this.platform.gpuReadings()).find(g=>g.id==='nvidia:0'),free=(gpu?.memoryTotalBytes?.value??0)-(gpu?.memoryUsedBytes?.value??0),working=loaded?0:dataBytes+2*GiB;if(gpu&&free-working>=RESERVE)return {compute:'cuda',runtime:bundle.cudaRuntime,reason:'GPU headroom checked with a 2 GiB reserve.'};reason=gpu?'Insufficient GPU headroom for the model and reserved memory.':'GPU memory readings are unavailable.';}
  if(preference==='cuda')throw Error(reason+' Choose CPU or automatic compute.');return {compute:'cpu',runtime:bundle.runtime,reason:reason+' Using CPU.'};
 }
 watch(job,close){let active=true,pending=false;const timer=setInterval(async()=>{if(pending||!active)return;pending=true;try{const gpu=(await this.platform.gpuReadings()).find(g=>g.id==='nvidia:0');if(active&&(!gpu||gpu.memoryTotalBytes.value-gpu.memoryUsedBytes.value<RESERVE)){job.controller.abort(Error(this.label+' stopped because GPU memory reserve is unavailable'));close();}}catch{if(active){job.controller.abort(Error(this.label+' GPU memory check failed'));close();}}finally{pending=false;}},1000);timer.unref?.();return ()=>{active=false;clearInterval(timer);};}
}
module.exports={VisionCompute,RESERVE};
