'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'../..'),phase=process.argv[2];
if(!['before','after'].includes(phase))throw Error('Choose before or after');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const state=JSON.parse(fs.readFileSync(path.join(root,'desktop-data/state.json'),'utf8'));
const proof={conversations:state.chats.length,history:hash(JSON.stringify(state.chats.map(c=>({id:c.id,title:c.title,messages:c.messages,summary:c.summary})))),runners:hash(JSON.stringify({profiles:state.profiles.map(p=>({id:p.id,command:p.command,args:p.args})),approvedProcess:state.environment?.approved?.process})),files:{}};
for(const file of ['desktop-data/runtime/asset-key.json','dist-0.35.0/win-unpacked/Inferint.exe','dist-0.35.0/win-unpacked/resources/app.asar'])proof.files[file]=hash(fs.readFileSync(path.join(root,file)));
const output=path.join(root,'docs/hardening-layer-1/profile-'+phase+'.json');
if(phase==='after'){
 const before=JSON.parse(fs.readFileSync(path.join(root,'docs/hardening-layer-1/profile-before.json'),'utf8'));
 if(JSON.stringify(before)!==JSON.stringify(proof))throw Error('Profile history, runners, key envelope or installed code changed');
}
fs.writeFileSync(output,JSON.stringify(proof,null,2));
console.log(JSON.stringify({phase,passed:true,conversations:proof.conversations,history:proof.history,runners:proof.runners,filesUnchanged:phase==='after'}));
