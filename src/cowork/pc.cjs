'use strict';
const path=require('node:path'),{spawn}=require('node:child_process');
class PcAdapter{
 constructor({executable=path.join(__dirname,'../native',process.platform==='win32'?'InferintDesktop.exe':'InferintDesktop'),launch=spawn,platform=process.platform}={}){executable=executable.replace(/\.asar([\\/])/,'.asar.unpacked$1');Object.assign(this,{executable,launch,platform});this.children=new Set();}
 available(){return this.platform==='win32'||this.platform==='linux';}
 async call(request){if(!this.available())throw Error('Native PC control is not yet qualified on this platform');return new Promise((resolve,reject)=>{const child=this.launch(this.executable,[],{windowsHide:true,shell:false,stdio:['pipe','pipe','pipe']});this.children.add(child);let out='',err='',settled=false;const done=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);this.children.delete(child);child.kill();error?reject(error):resolve(value);},timer=setTimeout(()=>done(Error('Desktop adapter timed out')),12000);child.on('error',e=>done(e));child.stdout.on('data',c=>{out+=c;if(out.length>4*1024**2)done(Error('Desktop output exceeds limits'));});child.stderr.on('data',c=>err=(err+c).slice(-1000));child.once('exit',()=>{try{const row=JSON.parse(out);if(!row.ok)throw Error(row.error);done(null,row.result);}catch(error){done(Error(error.message||err||'Desktop adapter failed'));}});child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(request)+'\n');});}
 async list(){return (await this.call({op:'list'})).windows;}
 async select(identity){const list=await this.list();if(!list.some(w=>w.id===identity))throw Error('Choose an available listed window');this.identity=identity;return this;}
 async observe(){if(!this.identity)throw Error('Select a window');const row=await this.call({op:'observe',identity:this.identity});return {...row,png:Buffer.from(row.data,'base64'),data:undefined};}
 perform(action,observation){if(action.type==='navigate'||action.type==='scroll')throw Error('Use observed native controls for PC actions');return this.call({op:'act',identity:this.identity,fingerprint:observation.fingerprint,...action});}
 async close(){this.identity=null;for(const child of this.children)child.kill();this.children.clear();}
}
module.exports={PcAdapter};
