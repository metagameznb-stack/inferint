'use strict';
// Serial qualification only: never overlaps model benchmarks or adopts a service.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const {PlatformAdapter}=require('../src/platform.cjs');
const node=process.execPath,root=path.resolve('.cache/portfolio-sequence',new Date().toISOString().replace(/[:.]/g,'-'));
fs.mkdirSync(root,{recursive:true});
const jobs=[
 {id:'cpp-mtp',args:['scripts/qualify-owned-optimizer.cjs','--run','--portfolio','--small','--coding','--categories=speculation'],inference:true},
 {id:'lmstudio-probe',args:['scripts/probe-optimizer-sdk.cjs','--draft','--expect-unmapped'],inference:true},
 {id:'lmstudio-readback',args:['scripts/qualify-vendor-optimizer.cjs','--run','--small','--categories=context,kv,offload'],inference:true},
 {id:'cpp-apply',args:['scripts/qualify-owned-optimizer.cjs','--run','--portfolio','--categories=context'],inference:true},
 {id:'ollama-cancel',args:['scripts/qualify-vendor-optimizer.cjs','--run','--ollama','--small','--cancel','--categories=context'],inference:true},
 {id:'regression',args:['--test','--test-concurrency=2',...fs.readdirSync('test').filter(n=>n.endsWith('.test.cjs')).sort().map(n=>'test/'+n)]},
 {id:'electron',command:path.resolve('node_modules/electron/dist/electron.exe'),args:['test/hardware-resources-app.cjs'],env:{INFERINT_RESOURCES_APP_DIR:path.join(root,'electron')}}
];
const from=process.argv.find(a=>a.startsWith('--from='))?.slice(7)||jobs[0].id;
const until=process.argv.find(a=>a.startsWith('--until='))?.slice(8)||jobs.at(-1).id;
const first=jobs.findIndex(j=>j.id===from),last=jobs.findIndex(j=>j.id===until);
if(first<0||last<first)throw Error('Choose known ordered job IDs');
const report={schema:'inferint.portfolio-qualification/1',root,started:new Date().toISOString(),phase:'running',jobs:[]};
const save=()=>fs.writeFileSync(path.join(root,'sequence.json'),JSON.stringify(report,null,2));
async function offline(){for(const port of [19083,19123,19435]){let online=false;try{await fetch('http://127.0.0.1:'+port+'/health',{signal:AbortSignal.timeout(1000)});online=true;}catch{}if(online)throw Error('Lab port remains occupied: '+port);}}
async function original(platform){const p=await platform.processAt(11434);return {pid:p.pid.value,startedAt:p.startedAt?.value??null};}
async function run(job){
 await offline();const record={id:job.id,started:new Date().toISOString(),log:path.join(root,job.id+'.log')};report.jobs.push(record);save();console.log('Starting '+job.id);
 const out=fs.createWriteStream(record.log),env={...process.env,...job.env};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(job.command||node,job.args,{cwd:process.cwd(),windowsHide:true,env,stdio:['ignore','pipe','pipe']});let tail='',pending='';
 for(const channel of ['stdout','stderr'])child[channel].on('data',b=>{out.write(b);tail=(tail+b.toString()).slice(-12000);if(job.inference&&channel==='stdout'){pending+=b;let i;while((i=pending.indexOf('\n'))>=0){const line=pending.slice(0,i);pending=pending.slice(i+1);try{const value=JSON.parse(line);if(value.root)record.artifactRoot=value.root;}catch{}if(line.startsWith('{"phase"')||line.startsWith('Apply:'))console.log(job.id+': '+line);}}});
 const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});await new Promise(resolve=>out.end(resolve));Object.assign(record,{exitCode:code,finished:new Date().toISOString()});save();
 if(code!==0){console.log(tail);throw Error(job.id+' failed; inspect '+record.log);}
 await offline();console.log('Finished '+job.id);if(job.id==='regression')console.log(tail.split(/\r?\n/).slice(-12).join('\n'));
 if(job.id==='electron')assert.equal(JSON.parse(fs.readFileSync(path.join(job.env.INFERINT_RESOURCES_APP_DIR,'result.json'))).passed,true);
}
async function main(){const platform=new PlatformAdapter();report.originalBefore=await original(platform);save();for(const job of jobs.slice(first,last+1))await run(job);report.originalAfter=await original(platform);assert.deepEqual(report.originalAfter,report.originalBefore,'Original Ollama service identity changed during qualification');report.phase='passed';report.finished=new Date().toISOString();save();console.log(JSON.stringify(report));}
main().catch(error=>{report.phase='failed';report.error=error.message;save();console.error(error.stack);process.exitCode=1;});
