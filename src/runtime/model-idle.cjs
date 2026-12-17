'use strict';
const {randomUUID}=require('node:crypto');
// Eviction priority under memory pressure: lower evicts first. Background and
// batch work (sprite generation, memory embeddings, speech) yields before
// interactive vision; the chat model a user is waiting on evicts last.
const OWNER_PRIORITY=Object.freeze({sprite:0,memory:1,speech:2,vision:3,chat:4});
const priorityOf=owner=>Number.isFinite(OWNER_PRIORITY[owner])?OWNER_PRIORITY[owner]:99;
// Owns idle leases only. Never receives a resident runner or an active request.
class ModelIdle{
 constructor({idleMs=30000,responseMs=60000,notify=()=>{},now=Date.now,setTimer=setTimeout,clearTimer=clearTimeout,memoryContext=null}={}){Object.assign(this,{idleMs,responseMs,notify,now,setTimer,clearTimer,memoryContext});this.entries=new Map();}
 status(){return [...this.entries.values()].map(({id,key,owner,label,phase,promptAt,expiresAt})=>({id,key,owner,label,phase,promptAt,expiresAt}));}
 // Every idle notification carries the live memory-budget context (or null) so
 // the user sees system resource state — including floor/OOM risk — when asked
 // to unload or keep an idle model.
 changed(){this.notify({type:'model-idle-event',data:{entries:this.status(),memory:this.memoryContext?this.memoryContext():null}});}
 active(key){const row=this.entries.get(key);if(!row)return;this.clearTimer(row.timer);this.entries.delete(key);this.changed();}
 idle(key,{owner,label,unload,isBusy=()=>false,idleMs=this.idleMs}){this.active(key);const row={id:randomUUID(),key,owner,label,unload,isBusy,phase:'idle',promptAt:this.now()+idleMs,expiresAt:null};this.entries.set(key,row);this.schedule(row,idleMs,()=>this.prompt(row));this.changed();}
 schedule(row,ms,fn){this.clearTimer(row.timer);row.timer=this.setTimer(()=>{if(this.entries.get(row.key)===row)fn();},ms);row.timer?.unref?.();}
 prompt(row){if(row.isBusy()){this.schedule(row,100,()=>this.prompt(row));return;}row.phase='waiting';row.promptAt=this.now();row.expiresAt=this.now()+this.responseMs;this.schedule(row,this.responseMs,()=>this.release(row));this.changed();}
 release(row){if(this.entries.get(row.key)!==row)return false;if(row.isBusy()){this.active(row.key);return false;}this.active(row.key);row.unload();return true;}
 respond({id,choice}){if(!['unload','keep'].includes(choice))throw Error('Choose unload or keep until needed');const row=[...this.entries.values()].find(r=>r.id===id&&r.phase==='waiting');if(!row)throw Error('This idle model prompt has expired or the worker is active');if(row.isBusy()){this.active(row.key);throw Error('The worker is active');}if(choice==='unload')this.release(row);else{this.clearTimer(row.timer);row.phase='kept';row.expiresAt=null;this.changed();}return this.status();}
 need(owner){let released=0;for(const row of [...this.entries.values()])if(row.owner!==owner&&this.release(row))released++;return {released};}
 // Release the lowest-priority idle lease (busy models are never touched). Used
 // by the memory budget under RAM pressure; returns what was released or null.
 evictLowestPriority(){const rows=[...this.entries.values()].sort((a,b)=>priorityOf(a.owner)-priorityOf(b.owner));for(const row of rows){if(row.isBusy())continue;if(this.release(row))return {owner:row.owner,key:row.key,label:row.label};}return null;}
 close(){for(const row of this.entries.values())this.clearTimer(row.timer);this.entries.clear();}
}
function forRuntime(runtime){return runtime.modelIdle??=new ModelIdle();}
module.exports={ModelIdle,forRuntime,OWNER_PRIORITY,priorityOf};
