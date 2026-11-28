'use strict';
const path=require('node:path'),fs=require('node:fs'),IO=require('../deployment/io.cjs');
async function run({win}){
 if(!process.env.INFERINT_DEPLOYMENT_TARGET)throw Error('Choose an isolated installation test destination');
 const evaluate=s=>win.webContents.executeJavaScript(s),report={ui:await evaluate(`({title:document.title,install:!!document.getElementById('install'),bridge:typeof window.deployment.call})`)};
 report.plan=await evaluate(`window.deployment.call('preview')`);if(report.plan.blockers.length)throw Error(report.plan.blockers.join('; '));await evaluate(`window.deployment.call('install',{trusted:true})`);
 const deadline=Date.now()+900000;while(Date.now()<deadline){report.result=await evaluate(`window.deployment.call('status')`);if(['complete','failed','cancelled'].includes(report.result.phase))break;await new Promise(r=>setTimeout(r,500));}
 report.passed=report.ui.install&&report.ui.bridge==='function'&&report.result.phase==='complete'&&report.result.status==='ready';const destination=process.env.INFERINT_DEPLOYMENT_TARGET;await fs.promises.mkdir(destination,{recursive:true});IO.atomic(path.join(destination,'setup-ui-verification.json'),report);const image=await win.webContents.capturePage();fs.writeFileSync(path.join(destination,'setup-preview.png'),image.toPNG());if(!report.passed)throw Error(report.result.error||'Setup did not reach verified Ready');return report;
}
module.exports={run};
