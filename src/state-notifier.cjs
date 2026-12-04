'use strict';
// Batch display-only snapshots. Authority, persistence and cancellation stay
// synchronous at the caller; flush before ordered output and dispose on exit.
class StateNotifier {
  constructor({snapshot,publish,delay=16,setTimer=setTimeout,clearTimer=clearTimeout}) {
    Object.assign(this,{snapshot,publish,delay,setTimer,clearTimer});this.timer=null;this.closed=false;
  }
  request() {
    if(this.closed||this.timer!==null)return;
    this.timer=this.setTimer(()=>{this.timer=null;if(!this.closed)this.publish(this.snapshot());},this.delay);
    this.timer?.unref?.();
  }
  flush() {
    if(this.closed||this.timer===null)return;
    this.clearTimer(this.timer);this.timer=null;this.publish(this.snapshot());
  }
  dispose() {this.closed=true;if(this.timer!==null)this.clearTimer(this.timer);this.timer=null;}
}
module.exports={StateNotifier};
