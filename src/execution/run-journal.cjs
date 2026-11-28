'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {atomic}=require('../core.cjs');
const valid=id=>typeof id==='string'&&/^[0-9a-f-]{36}$/.test(id);
class RunJournal {
 constructor(root){this.root=path.join(root,'task-runs');fs.mkdirSync(this.root,{recursive:true});}
 file(id){if(!valid(id))throw Error('Invalid run identity');const file=path.join(this.root,id+'.json');if(fs.existsSync(file)&&fs.lstatSync(file).isSymbolicLink())throw Error('Run records cannot be links');return file;}
 read(id){const file=this.file(id);if(fs.statSync(file).size>8*1024**2)throw Error('Run journal exceeds size limit');const record=JSON.parse(fs.readFileSync(file,'utf8'));if(record.schema!=='harbor.run/1'||record.id!==id||!Array.isArray(record.events))throw Error('Invalid run journal');return record;}
 begin({chatId,taskId,policy}){const run={schema:'harbor.run/1',id:crypto.randomUUID(),chatId,taskId,policyRevision:policy.revision,owner:policy.owner,runtime:policy.runtime,status:'running',started:new Date().toISOString(),pending:null,events:[]};this.write(run,'started',{policyRevision:policy.revision});return run.id;}
 write(record,type,detail){record.updated=new Date().toISOString();record.events.push({id:crypto.randomUUID(),at:record.updated,type,detail});record.events=record.events.slice(-1000);atomic(this.file(record.id),record);return record;}
 observe(id,type,detail){const r=this.read(id);return this.write(r,type,detail);}
 pending(id,operation){const r=this.read(id);if(r.pending)throw Error('A journaled operation is unresolved');r.pending=operation;return this.write(r,'operation_started',operation);}
 settled(id,operationId,detail){const r=this.read(id);if(r.pending?.id!==operationId)throw Error('Operation identity does not match the run journal');r.pending=null;return this.write(r,'operation_settled',{operationId,...detail});}
 finish(id,status,reason){if(!['complete','blocked','interrupted','needs_review','failed'].includes(status))throw Error('Invalid run outcome');const r=this.read(id);r.status=r.pending?'interrupted':status;r.reason=reason;r.ended=new Date().toISOString();return this.write(r,'ended',{status:r.status,reason});}
 recover(){const results=[];for(const name of fs.readdirSync(this.root)){if(!/^[0-9a-f-]{36}\.json$/.test(name))continue;const r=this.read(name.slice(0,-5));if(r.status==='running'){r.status='interrupted';r.reason=r.pending?'Restart found an operation with an unknown outcome; no replay was attempted':'Run interrupted by app restart';this.write(r,'restart_reconciliation',r.reason);results.push(r);}}return results;}
 list(chatId){return fs.readdirSync(this.root).filter(n=>/^[0-9a-f-]{36}\.json$/.test(n)).map(n=>this.read(n.slice(0,-5))).filter(r=>!chatId||r.chatId===chatId).sort((a,b)=>b.started.localeCompare(a.started));}
}
module.exports={RunJournal};
