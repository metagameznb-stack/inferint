'use strict';
// The encrypted research job holds the grant/claim. This scheduler never replays a claim.
class WebContinuation {
  constructor({controls,store,busy,resume,onError=()=>{}}){Object.assign(this,{controls,store,busy,resume,onError});this.closed=false;this.running=false;}
  kick(){if(this.closed||this.running||this.timer||!this.controls.snapshot.web?.jobs?.some(j=>j.automatic?.state==='ready'&&j.resumeReady&&!j.pending.length))return;this.timer=setTimeout(()=>{this.timer=null;this.pump().catch(this.onError);},100);this.timer.unref?.();}
  async pump(){if(this.closed||this.running)return;this.running=true;let waiting=false;try{
    if(!this.controls.feature('web')?.effective||this.controls.feature('web').provider!=='web.public')return;
    await this.controls.refresh();
    for(const job of this.controls.snapshot.web?.jobs||[]){if(this.closed)break;if(job.automatic?.state!=='ready'||!job.resumeReady||job.pending.length)continue;
      const chat=this.store.state.chats.find(c=>c.id===job.chatId);if(chat&&this.busy(chat.id)){waiting=true;continue;}
      try{await this.resume({jobId:job.id,expectedSequence:job.sequence,automaticGrant:job.automatic.grantId});}
      catch(error){if(error.code==='WEB_BUSY'){waiting=true;continue;}await this.controls.client.call('webAutoPause',{jobId:job.id,grantId:job.automatic.grantId,reason:error.message}).catch(()=>{});this.onError(error);}
    }
  }finally{this.running=false;if(waiting&&!this.closed){this.timer=setTimeout(()=>{this.timer=null;this.kick();},1000);this.timer.unref?.();}}}
  close(){this.closed=true;clearTimeout(this.timer);this.timer=null;}
}
function assertOriginalTurn(chat,job,store){if(!chat)throw Error('Open the saved research evidence; its conversation is unavailable');if(store){const route=job.automatic?.route,connection=store.state.connections.find(c=>c.id===chat.connectionId),credentialHash=require('node:crypto').createHash('sha256').update(store.credentialStore?store.credentialStore.identity(connection):(connection?.secret||'')).digest('hex');if(!route||route.connectionId!==chat.connectionId||route.model!==chat.model||route.mode!==(chat.lastExecutionMode||'chat')||route.base!==connection?.base||route.credentialHash!==credentialHash)throw Error('The model, connection or account changed; review the saved evidence');}if(chat.lastExecutionMode==='autonomous'){if(chat.taskRecord?.id!==job.turnId||chat.taskRecord.status!=='blocked'||chat.taskRecord.blocker?.reason!=='Browser assistance requested')throw Error('The original coding task changed; review the saved evidence');}else{const last=chat.messages.filter(m=>m.role==='user'&&!m.hostContinuation).at(-1);if(last?.id!==job.turnId||chat.webWait?.jobId!==job.id)throw Error('The original conversation changed; resume its research explicitly');}}
module.exports={WebContinuation,assertOriginalTurn};
