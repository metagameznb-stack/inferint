'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {StateNotifier}=require('../src/state-notifier.cjs');
function fixture(){
 let next=0,value=0,snapshots=0;const timers=new Map(),events=[];
 const notifier=new StateNotifier({snapshot:()=>{snapshots++;return value;},publish:s=>events.push(s),setTimer:fn=>{const id=next++;timers.set(id,fn);return id;},clearTimer:id=>timers.delete(id)});
 return {notifier,timers,events,set:valueToSet=>{value=valueToSet;},get snapshots(){return snapshots;},tick:()=>{for(const [id,fn] of [...timers]){timers.delete(id);fn();}}};
}
test('a burst publishes one latest snapshot and a flush precedes the next ordered event',()=>{
 const f=fixture();for(let i=0;i<20;i++){f.set(i);f.notifier.request();}
 assert.equal(f.snapshots,0);assert.equal(f.timers.size,1);f.notifier.flush();f.events.push('delta');
 assert.deepEqual(f.events,[19,'delta']);assert.equal(f.snapshots,1);assert.equal(f.timers.size,0);f.tick();assert.equal(f.snapshots,1);
});
test('timer delivery, reentrant changes and shutdown never lose or revive pending state',()=>{
 const f=fixture();f.notifier.request();f.tick();assert.deepEqual(f.events,[0]);
 const publish=f.notifier.publish;f.notifier.publish=s=>{publish(s);f.notifier.request();};
 f.set(1);f.notifier.request();f.tick();assert.equal(f.timers.size,1);
 f.notifier.dispose();f.tick();f.notifier.request();f.notifier.flush();assert.deepEqual(f.events,[0,1]);assert.equal(f.timers.size,0);
});
