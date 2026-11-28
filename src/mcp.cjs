'use strict';
const {spawn}=require('node:child_process');
class MCP {
 constructor(command,args,onLog){this.seq=0;this.pending=new Map();this.log=onLog;this.proc=spawn(command,args,{windowsHide:true,stdio:['pipe','pipe','pipe'],shell:false});let buffer='';this.proc.stdout.setEncoding('utf8');this.proc.stdout.on('data',chunk=>{buffer+=chunk;if(buffer.length>5e6){this.close();return;}let p;while((p=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,p);buffer=buffer.slice(p+1);try{const j=JSON.parse(line);const call=this.pending.get(j.id);if(call){clearTimeout(call.timer);this.pending.delete(j.id);j.error?call.reject(new Error(j.error.message)):call.resolve(j.result);}}catch{}}});this.proc.stderr.on('data',()=>{});this.proc.on('error',e=>this.fail(e));this.proc.on('exit',()=>this.fail(new Error('Tool service stopped. Disable and re-enable it to reconnect.')));}
 fail(e){for(const p of this.pending.values()){clearTimeout(p.timer);p.reject(e);}this.pending.clear();}
 request(method,params={},timeout=180000){const id=++this.seq;return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error('Tool service timed out.'));},timeout);this.pending.set(id,{resolve,reject,timer});this.proc.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n',e=>{if(e){clearTimeout(timer);this.pending.delete(id);reject(e);}});});}
 async init(){await this.request('initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'Inferint',version:'0.1.0'}},15000);this.proc.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');return this.request('tools/list');}
 async call(name,args){const result=await this.request('tools/call',{name,arguments:args});const text=(result.content||[]).map(x=>x.text||'').join('\n');if(result.isError)throw new Error(text||'Tool reported an error');return text.slice(0,16000);}
 close(){this.proc.kill();this.fail(new Error('Tool service closed.'));}
}
module.exports={MCP};
