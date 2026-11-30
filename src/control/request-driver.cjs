"use strict";
// Scoped request control for inference-only adapters. No process/model lifecycle
// authority is granted merely to use native fields in Inferint's own requests.
function create(){return {
 defs:[],actions:[],scope:'Inferint request settings only; no server lifecycle control',
 authorize:async(_c,model)=>({mode:'inferint-request-settings-only',model}),
 read:async(c,b)=>{if(!c.models.some(m=>m.id===b.model))throw Error('Selected model no longer listed');return {version:c.version,model:b.model,context:c.models.find(m=>m.id===b.model)?.context??c.context??null,values:{},public:{requestOnly:true}};},
 execute:async()=>{throw Error('This adapter has no server lifecycle authority');},
 verify:async()=>{throw Error('This adapter has no server lifecycle verifier');},
 restore:async()=>{throw Error('This adapter has no server lifecycle restore operation');},
};}
module.exports={create};
