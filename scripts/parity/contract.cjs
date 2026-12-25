'use strict';
// Planning/qualification contract only. It never grants runtime capabilities.
const fs=require('node:fs'),path=require('node:path'),parser=require('@babel/parser');
const ROOT=path.resolve(__dirname,'../..'),MILESTONES=Array.from({length:10},(_,i)=>'P'+i);
function check(value,message){if(!value)throw Error(message);}
function reference(file,root=ROOT){
 check(typeof file==='string'&&file.length>0&&!file.includes('\\')&&!path.posix.isAbsolute(file)&&!path.win32.isAbsolute(file)&&!file.split('/').includes('..'),'Invalid repository reference');
 const target=path.resolve(root,file),relative=path.relative(fs.realpathSync(root),fs.realpathSync(target));
 check(relative!==''&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative),'Reference escapes the repository');return target;
}
function walk(node,visit){const stack=[node];while(stack.length){const next=stack.pop();if(!next||typeof next!=='object')continue;visit(next);for(const [key,value]of Object.entries(next)){if(['loc','extra','comments','tokens'].includes(key))continue;if(Array.isArray(value))stack.push(...value);else if(value&&typeof value==='object')stack.push(value);}}}
function windowsOnlyChecks(root=ROOT){return platformChecks(root,'win32');}
function linuxOnlyChecks(root=ROOT){return platformChecks(root,'linux');}
function platformChecks(root,platform){
 const rows=[];for(const name of fs.readdirSync(path.join(root,'test')).filter(n=>n.endsWith('.test.cjs')).sort()){
  const file='test/'+name,tree=parser.parse(fs.readFileSync(path.join(root,file),'utf8'),{sourceType:'unambiguous'});
  walk(tree,node=>{if(node.type!=='CallExpression'||node.callee.type!=='Identifier'||node.callee.name!=='test'||node.arguments[0]?.type!=='StringLiteral')return;
   const options=node.arguments[1];if(options?.type!=='ObjectExpression')return;const skip=options.properties.find(p=>p.type==='ObjectProperty'&&(p.key.name||p.key.value)==='skip');if(!skip)return;let guarded=false;
   walk(skip.value,p=>{if(p.type!=='BinaryExpression'||!['!==','!=','===','=='].includes(p.operator))return;const isOS=x=>x?.type==='MemberExpression'&&x.object?.name==='process'&&(x.property?.name||x.property?.value)==='platform',matches=x=>x?.type==='StringLiteral'&&x.value===(p.operator.startsWith('!')?platform:(platform==='linux'?'win32':'linux'));if(isOS(p.left)&&matches(p.right)||isOS(p.right)&&matches(p.left))guarded=true;});
   if(guarded)rows.push({file,name:node.arguments[0].value});
  });
 }return rows.sort((a,b)=>(a.file+'\0'+a.name).localeCompare(b.file+'\0'+b.name));
}
function validate(contract,{root=ROOT,guards=windowsOnlyChecks(root)}={}){
 check(contract?.schema==='inferint.platform-parity/1','Unsupported parity contract');
 check(/^[a-f0-9]{40}$/.test(contract.baselineCommit||'')&&/^[a-f0-9]{40}$/.test(contract.planCommit||''),'Pin baseline and plan commits');
 check(JSON.stringify(contract.milestones)===JSON.stringify(MILESTONES),'Incomplete milestone sequence');
 check(Array.isArray(contract.targets)&&contract.targets.some(t=>t.id==='windows-x64')&&contract.targets.some(t=>t.id==='ubuntu2404-gnome-wayland-x64'),'Missing reference targets');
 for(const target of contract.targets){check(['win32','linux'].includes(target.platform)&&target.arch==='x64'&&typeof target.session==='string','Invalid target');check(typeof target.nativeMachineAvailable==='boolean','Declare native target availability');}
 const ids=new Set(),requirements=contract.requirements;
 check(Array.isArray(requirements)&&requirements.length>=24,'Missing component requirements');
 for(const r of requirements){
  check(/^PAR-\d{3}$/.test(r.id||'')&&!ids.has(r.id),'Duplicate or invalid requirement');ids.add(r.id);
  check(typeof r.title==='string'&&r.title.length>5&&MILESTONES.includes(r.milestone),'Unowned requirement');reference(r.owner,root);
  check(Array.isArray(r.acceptance)&&r.acceptance.length>=2&&r.acceptance.every(s=>typeof s==='string'&&s.length>15),'Define definite acceptance criteria');
  check(typeof r.nativeDesktopEvidenceRequired==='boolean','Declare evidence scope');
  for(const os of ['windows','linux']){const state=r[os];check(state&&typeof state.provider==='string'&&state.provider.length>3&&['partial','implemented','missing'].includes(state.implementation),'Missing platform provider/state');check(['none','source','source-native','packaged','physical'].includes(state.evidenceLevel),'Invalid evidence level');check(Array.isArray(state.evidence),'Missing evidence references');for(const file of state.evidence)reference(file,root);if(state.evidenceLevel!=='none')check(state.evidence.length>0,'An evidence claim requires a real reference');if(state.evidenceLevel==='physical')check(contract.targets.some(t=>t.platform===(os==='windows'?'win32':'linux')&&t.nativeMachineAvailable),'Physical qualification requires an available native target');}
 }
 const workflowIds=new Set(),covered=new Set();check(Array.isArray(contract.workflows)&&contract.workflows.length>=14,'Missing workflow coverage');
 for(const w of contract.workflows){check(typeof w.id==='string'&&!workflowIds.has(w.id)&&w.requirements?.length&&typeof w.acceptance==='string'&&w.acceptance.length>20,'Invalid workflow');workflowIds.add(w.id);for(const id of w.requirements){check(ids.has(id),'Unknown workflow requirement');covered.add(id);}}
 for(const id of ids)check(covered.has(id),'Requirement has no end-to-end workflow: '+id);
 const audited=new Set(),skipIds=new Set();check(Array.isArray(contract.windowsOnlyChecks),'Missing skip audit');
 for(const row of contract.windowsOnlyChecks){check(/^LNX-SKIP-\d{3}$/.test(row.id||'')&&!skipIds.has(row.id),'Duplicate or invalid skip ID');skipIds.add(row.id);const key=row.file+'\0'+row.name;check(!audited.has(key)&&guards.some(g=>g.file===row.file&&g.name===row.name),'Unknown or duplicated Windows-only check');audited.add(key);check(ids.has(row.requirement)&&MILESTONES.includes(row.milestone),'Skip lacks an owning requirement');check(['existing-equivalent','native-equivalent-required','platform-primitive'].includes(row.disposition),'Invalid skip disposition');check(typeof row.linuxAcceptance==='string'&&row.linuxAcceptance.length>20,'Skip needs Linux acceptance');if(row.disposition==='existing-equivalent'){reference(row.linuxTest.file,root);check(fs.readFileSync(reference(row.linuxTest.file,root),'utf8').includes(row.linuxTest.name),'Linux test does not exist');}}
 for(const row of guards)check(audited.has(row.file+'\0'+row.name),'Unaudited Windows-only test: '+row.file+' '+row.name);
 check(Array.isArray(contract.workloads)&&contract.workloads.length>=5,'Missing CPU baseline workloads');for(const w of contract.workloads){check(w.compute==='cpu'&&typeof w.id==='string'&&w.source&&typeof w.success==='string'&&w.success.length>20,'Invalid baseline workload');for(const pin of [w,...(w.dependencies||[])]){reference(pin.source,root);check(typeof pin.sha256==='string'&&/^[a-f0-9]{64}$/.test(pin.sha256),'Pin workload source bytes');check(pin.encoding==='utf8-lf','Declare canonical workload text encoding');const sha=sourceDigest(fs.readFileSync(reference(pin.source,root)));check(sha===pin.sha256,'Workload source changed; review its baseline');}}
 return {valid:true,requirements:ids.size,workflows:workflowIds.size,auditedWindowsChecks:audited.size,releaseEvaluated:false,parityComplete:false};
}
// Text definitions use Git's LF form on every OS. IPC/fixture payload bytes are never normalized.
function sourceDigest(bytes){const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes).replace(/\r\n/g,'\n');return require('node:crypto').createHash('sha256').update(text,'utf8').digest('hex');}
// The caller supplies candidate hashes independently of the recorded results.
// Coverage is checked before any individual pass can count.
function evaluateRelease(inventory, definitions, hashes, {root=ROOT, platforms=['linux']}={}) {
 const {check:checkInventory}=require('./alpha-inventory.cjs');
 checkInventory(inventory,definitions,root);
 check(definitions.length>0,'Empty inventory');
 // Master doc platform policy: Linux first, Windows eventually. Qualification
 // evaluates Linux by default; Windows joins only through an explicit
 // both-platform evaluation when it is actually built — never by implication.
 const evaluated=[...new Set(platforms)];
 for(const os of evaluated)check(os==='windows'||os==='linux','Unknown qualification platform: '+String(os));
 for(const os of evaluated)check(typeof hashes?.[os]==='string' && /^[a-f0-9]{64}$/.test(hashes[os]),'Expected '+os+' package SHA-256');
 const blockers=[];
 const receipts=new Map();
 function read(file){
  if(!receipts.has(file)){
   const target=reference(file,root);
   let value=null;
   if(file.endsWith('.json')){
    try{ value=JSON.parse(fs.readFileSync(target,'utf8')); }catch{ /* malformed evidence cannot certify a pass */ }
   }
   receipts.set(file,value);
  }
  return receipts.get(file);
 }
 for(const row of inventory.rows)for(const os of evaluated){
  const cell=row[os];
  let reason=cell.result;
  if(cell.result==='pass'){
   reason='missing matching receipt';
   for(const file of cell.evidence){
    const receipt=read(file);
    if(receipt?.schema!=='inferint.alpha-receipt/1' || receipt.platform!==os ||
      !Object.hasOwn(receipt.results??{},row.id)) continue;
    if(receipt.packageSha256!==hashes[os]){
     if(reason)reason='wrong build';
     continue;
    }
    if(receipt.results[row.id]!=='pass'){reason='receipt did not pass';break;}
    reason=null;
   }
  }
  if(reason)blockers.push({id:row.id,platform:os,reason});
 }
 const required=inventory.rows.length*evaluated.length;
 return {inventoryValid:true,releaseEvaluated:true,parityComplete:blockers.length===0,required,passed:required-blockers.length,blockers,platforms:evaluated,deferred:['windows','linux'].filter(p=>!evaluated.includes(p))};
}
module.exports={evaluateRelease,ROOT,MILESTONES,reference,windowsOnlyChecks,linuxOnlyChecks,validate,sourceDigest};
