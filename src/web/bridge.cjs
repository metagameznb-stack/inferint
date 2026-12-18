'use strict';
const crypto = require('node:crypto');
const {TOOLS} = require('./tools.cjs');
class NativeWebBridge {
  constructor({controls, store}) {Object.assign(this,{controls,store});}
  has(name) {return TOOLS.some(t=>t.function.name===name);}
  available() {const feature=this.controls.feature('web');return !!feature?.effective&&feature.provider==='web.public';}
  tools({network=true}={}) {return network&&this.available()?TOOLS:[];}
  async call(name,args,{signal,context={},onDelivery}={}) {
    if(!this.has(name)||!this.available())throw Error('Built-in web research is disabled');
    const chat=this.store.state.chats.find(c=>c.id===context.chatId),turnId=context.turnId||chat?.messages.filter(m=>m.role==='user'&&!m.hostContinuation).at(-1)?.id;
    const rawId=context.callId?crypto.createHash('sha256').update(JSON.stringify([context.chatId,context.callId])).digest('hex').slice(0,32):null,requestId=rawId?[rawId.slice(0,8),rawId.slice(8,12),rawId.slice(12,16),rawId.slice(16,20),rawId.slice(20)].join('-'):crypto.randomUUID(),destination={actorId:'local-owner',audienceId:'private',routeId:context.chatId?'conversation':'preview',...(context.chatId?{chatId:context.chatId}:{}),...(context.taskId?{taskId:context.taskId}:{}),...(context.callId?{callId:context.callId}:{})};
    return this.controls.operation('web','web.public',{name,args:{input:args,context:{...(context.chatId?{chatId:context.chatId}:{}),...(turnId?{turnId}:{} )},requestId}},async(saved,attempt)=>{
      const abort=()=>{this.controls.client.call('webAbortRequest',{requestId}).catch(()=>{});};attempt.signal.addEventListener('abort',abort,{once:true});
      try{return await this.controls.client.call('webTool',{name:saved.name,args:saved.args.input,context:saved.args.context,requestId:saved.args.requestId},{signal:attempt.signal});}finally{attempt.signal.removeEventListener('abort',abort);}
    },{signal,destination,onDelivery,...(context.callId?{sourceKey:context.callId}:{}),effect:'read'});
  }
  async uiTool(name,args,chatId=null) {if(!this.has(name))throw Error('Unsupported web action');return this.controls.client.call('webTool',{name,args,context:{...(chatId?{chatId}:{}),turnId:crypto.randomUUID()},requestId:crypto.randomUUID()});}
  async grantWatch(handoffId){const ref=await this.controls.client.call('webHandoffLink',{id:handoffId}),chat=this.store.state.chats.find(c=>c.id===ref.chatId),connection=this.store.state.connections.find(c=>c.id===chat?.connectionId);const route=chat&&connection?{connectionId:chat.connectionId,model:chat.model,base:connection.base,credentialHash:crypto.createHash('sha256').update(this.store.credentialStore?this.store.credentialStore.identity(connection):(connection.secret||'')).digest('hex'),mode:chat.lastExecutionMode||'chat'}:null;return this.controls.client.call('webWatchGrant',{handoffId,route});}
  async share(handoffId,page,grantId) {
    const bytes=Buffer.from(JSON.stringify(page));if(bytes.length>3*1024**2)throw Error('Shared page exceeds 3 MiB');
    const asset=await this.controls.client.importAsset({ownerId:'web-share',audienceId:'local-owner',mime:'application/json',sourceRef:'web-share:'+handoffId,bytes:bytes.length},[bytes]);
    return this.controls.client.call('webShare',{handoffId,assetId:asset.id,...(grantId?{grantId}:{})});
  }
}
module.exports={NativeWebBridge};
