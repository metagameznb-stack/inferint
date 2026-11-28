'use strict';
const fs=require('node:fs'),path=require('node:path'),IO=require('./io.cjs'),P=require('./providers.cjs');
// Re-check the whole resident set on every launch; never adopt an existing listener.
async function start({store,platform,startRunner}){
 const deployment=store.state.deployment;if(!deployment)return;
 const m=await IO.json(path.join(deployment.release,'deployment-manifest.json'));require('./contract.cjs').validate(m);
 const profiles=[];for(const p of m.configuration.profiles){const current=store.state.profiles.find(row=>row.id===IO.uuid(deployment.installationId,p.id));if(current?.desiredRunning&&current.recover){const copy=JSON.parse(JSON.stringify(current));await require('./registry.cjs').get(current.runnerKind)?.refresh?.(copy,{store,root:deployment.release});profiles.push({...copy,id:p.id});}}
 const native=await P.planProfiles({...m,configuration:{...m.configuration,profiles}},deployment.release,await platform.sample(),Object.fromEntries(profiles.map(p=>[p.id,p.base])));
 if(native.blockers.length)throw Error(native.blockers.join('; '));if(native.profiles.some(p=>profiles.find(q=>q.id===p.sourceId)?.base!==p.base))throw Error('A deployment port is occupied; close its owner or review the managed profile');
 for(const p of native.profiles){const current=store.state.profiles.find(row=>row.id===IO.uuid(deployment.installationId,p.sourceId));if(!await P.portFree(Number(new URL(current.base).port)))throw Error('Deployment port became occupied');await P.prepare(p,deployment.release);Object.assign(current,{command:p.command,args:p.args,environment:p.environment,cwd:p.cwd,dataFiles:p.dataFiles,nativeDeployment:p.nativeDeployment});startRunner(current);}
}
module.exports={start};
