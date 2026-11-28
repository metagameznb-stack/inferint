'use strict';
const {policy}=require('./constraints.cjs');
function pools(sample){
 const value=o=>o?.value??null,ram={id:'ram',kind:'ram',totalBytes:value(sample?.ramTotalBytes),availableBytes:value(sample?.ramAvailableBytes)};
 const gpu=(sample?.gpus||[]).map(g=>({id:g.id,kind:'vram',totalBytes:value(g.memoryTotalBytes),availableBytes:Number.isFinite(value(g.memoryTotalBytes))&&Number.isFinite(value(g.memoryUsedBytes))?value(g.memoryTotalBytes)-value(g.memoryUsedBytes):null,temperatureC:value(g.temperatureC),driver:value(g.driver),name:value(g.name)}));
 return [ram,...gpu];
}
function inspect(sample,settings,expected,now=Date.now()){
 const p=policy(settings),at=Date.parse(sample?.at);if(!Number.isFinite(at)||now<at||now-at>p.maxSnapshotAgeMs)throw Error('optimization_telemetry_stale');
 const physical=pools(sample);if(!physical.length||physical.some(x=>!Number.isSafeInteger(x.totalBytes)||!Number.isSafeInteger(x.availableBytes)||x.availableBytes<0||x.availableBytes>x.totalBytes))throw Error('optimization_pool_visibility_missing');
 if(expected&&JSON.stringify(physical.map(x=>[x.id,x.totalBytes,x.driver??null,x.name??null]))!==expected)throw Error('optimization_hardware_changed');
 for(const x of physical){const floor=Math.max(x.kind==='vram'?p.gpuFloorBytes:p.ramFloorBytes,Math.ceil(x.totalBytes*p.reserveFraction))+p.growthBytes;if(x.availableBytes<floor)throw Error('optimization_memory_pressure');if(x.kind==='vram'&&(!Number.isFinite(x.temperatureC)||x.temperatureC<0||x.temperatureC>82))throw Error('optimization_thermal_visibility_or_pressure');}
 return {at:Date.parse(sample.at),pools:physical,identity:JSON.stringify(physical.map(x=>[x.id,x.totalBytes,x.driver??null,x.name??null]))};
}
class Watchdog{
 constructor({sample,settings,onTrip,now=Date.now,intervalMs=1000,timeoutMs=5000,onSample=()=>{}}){Object.assign(this,{sample,settings,onTrip,now,intervalMs,timeoutMs,onSample});this.observations=[];this.failure=null;this.closed=false;}
 async check(){if(this.failure)throw this.failure;let deadline;const data=await Promise.race([this.sample(),new Promise((_,reject)=>{deadline=setTimeout(()=>reject(Error('optimization_telemetry_unavailable')),this.timeoutMs);})]).finally(()=>clearTimeout(deadline));const observed=inspect(data,this.settings,this.identity,this.now());this.identity??=observed.identity;this.observations.push(observed);if(this.observations.length>3600)this.observations.shift();this.onSample(observed);return observed;}
 async start(){await this.check();this.timer=setInterval(()=>{if(this.pending)return;this.pending=this.check().catch(error=>{this.failure=error;this.onTrip(error);}).finally(()=>{this.pending=null;});},this.intervalMs);this.timer.unref?.();return this;}
 assert(){if(this.failure)throw this.failure;const last=this.observations.at(-1);if(!last||this.now()-last.at>policy(this.settings).maxSnapshotAgeMs)throw Error('optimization_telemetry_stale');}
 async stop(){this.closed=true;clearInterval(this.timer);await this.pending;}
}
module.exports={Watchdog,pools,inspect};
