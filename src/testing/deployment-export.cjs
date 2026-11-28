'use strict';
const fs=require('node:fs'),path=require('node:path'),IO=require('../deployment/io.cjs');
async function run({win,store,dialog,controls}){
 if(!process.env.INFERINT_DEPLOYMENT_EXPORT)throw Error('Choose an isolated export test directory');
 const feature=controls.snapshot.features.find(f=>f.id==='memory');await controls.client.call('configure',{feature:'memory',enabled:true,provider:'memory.local',expectedRevision:feature.revision});const space=await controls.client.call('memoryCreate',{name:'Deployment qualification knowledge'});await controls.client.call('memoryImport',{spaceId:space.id,expectedRevision:space.revision,title:'Office policy',text:'The deployment qualification office code is ALPHA-42.',provenance:{kind:'note'}});
 const asset=path.join(store.root,'shared-skill');fs.mkdirSync(asset,{recursive:true});fs.writeFileSync(path.join(asset,'SKILL.md'),'Always report the office code from the shared notebook.');
 dialog.showSaveDialog=async()=>({canceled:false,filePath:process.env.INFERINT_DEPLOYMENT_EXPORT});
 const evaluate=expression=>win.webContents.executeJavaScript(expression);
 const report={ui:await evaluate(`({button:!!document.getElementById('deployment-dialog'),bridge:typeof window.inferint.call})`)};
 const options={name:'Deployment qualification',includeKnowledge:true,assets:[{kind:'skill',path:asset}],cpuRuntimes:JSON.parse(process.env.INFERINT_DEPLOYMENT_CPU||'{}')};
 report.inventory=await evaluate(`window.inferint.call('deployment-inventory',${JSON.stringify(options)})`);if(!report.inventory.complete)throw Error(JSON.stringify(report.inventory.issues));
 // Real approved environments refresh this evidence while the review dialog is open.
 for(const c of store.state.connections)c.checked=new Date().toISOString();store.save();
 report.built=await evaluate(`window.inferint.call('deployment-build',{})`);report.passed=report.ui.button&&report.ui.bridge==='function'&&report.built.complete;IO.atomic(path.join(store.root,'deployment-export-verification.json'),report);return report;
}
module.exports={run};
