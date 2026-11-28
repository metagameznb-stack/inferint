'use strict';
const {Worker}=require('node:worker_threads'),path=require('node:path');
class AsyncPdfIndex{
 static async open(root,sha256){const index=new AsyncPdfIndex(root,sha256);await index.ready;return index;}
 constructor(root,sha256){this.sequence=0;this.pending=new Map();this.closed=false;this.worker=new Worker(path.join(__dirname,'pdf-index-worker.cjs'),{workerData:{root,sha256},resourceLimits:{maxOldGenerationSizeMb:128}});this.ready=new Promise((resolve,reject)=>{this.resolveReady=resolve;this.rejectReady=reject;});this.worker.on('message',message=>{if('ready' in message){if(message.ready)this.resolveReady();else this.fail(Error(message.error));return;}const pending=this.pending.get(message.id);if(!pending)return;this.pending.delete(message.id);if(message.error)pending.reject(Error(message.error));else pending.resolve(message.value);});this.worker.on('error',error=>this.fail(error));this.worker.on('exit',code=>{if(!this.closed)this.fail(Error('PDF index worker exited ('+code+'); saved pages are retained'));});}
 fail(error){this.rejectReady(error);for(const pending of this.pending.values())pending.reject(error);this.pending.clear();this.failed=error;}
 async call(method,...args){await this.ready;if(this.failed)throw this.failed;const id=++this.sequence;return new Promise((resolve,reject)=>{this.pending.set(id,{resolve,reject});this.worker.postMessage({id,method,args});});}
 state(){return this.call('state');}begin(pages){return this.call('begin',pages);}append(page){return this.call('append',page);}finish(){return this.call('finish');}select(query,maxChars){return this.call('select',query,maxChars);}reset(){return this.call('reset');}
 async close(){if(this.closed)return;this.closed=true;try{if(!this.failed)await this.call('close');}finally{await this.worker.terminate();}}
}
module.exports={AsyncPdfIndex};
