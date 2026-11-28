'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),previous='E:/agent/harbor',live='E:/agent/inferint',backup=path.resolve(root,'../inferint-before-0210');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8')),hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'),same=(a,b)=>path.resolve(a).toLowerCase()===path.resolve(b).toLowerCase();
function files(directory){return fs.readdirSync(directory,{withFileTypes:true}).flatMap(e=>{if(e.isSymbolicLink())throw Error('Unexpected release link');const p=path.join(directory,e.name);return e.isDirectory()?files(p):[p];});}
const proof=read(path.join(root,'package-integrity-0210.json'));if(!proof.passed||proof.files!==73)throw Error('Source/package integrity failed');
const fixtures={capabilities:'qualification/rename-capability-packaged/result.json',prompt:'qualification/rename-prompt-packaged/result.json',attention:'qualification/rename-attention-packaged/result.json'};
const results=Object.fromEntries(Object.entries(fixtures).map(([k,p])=>[k,read(path.join(root,p))]));if(Object.values(results).some(r=>!r.passed)||!results.prompt.composerReplyResumedOriginalTask||!results.attention.restartPreservedTask)throw Error('Packaged workflow failed');
const tests=fs.readFileSync(path.join(root,'verification-0210-final-tests.log'),'utf8');if(!/pass 303\b/.test(tests)||!/fail 0\b/.test(tests)||!/skipped 0\b/.test(tests)||!/cancelled 0\b/.test(tests))throw Error('Final regression suite failed');
const source=files(path.join(root,'src')),implementationHash=crypto.createHash('sha256').update(JSON.stringify(source.map(p=>[path.relative(root,p),hash(p)]).sort())).digest('hex');if(implementationHash!==proof.implementationHash||hash(path.join(root,'dist-0.21.0/win-unpacked/resources/app.asar'))!==proof.archiveSha256)throw Error('Release bytes changed');
// Verify exact absolute directory targets before the recursive directory move.
const owner=fs.realpathSync('E:/agent');if(!same(owner,'E:/agent')||fs.lstatSync(previous).isSymbolicLink()||!same(fs.realpathSync(previous),'E:/agent/harbor')||!same(path.dirname(path.resolve(previous)),owner)||!same(path.dirname(path.resolve(live)),owner)||fs.existsSync(live))throw Error('Project move targets are not the expected sibling directories');
for(const p of files(backup))if(hash(p)!==hash(path.join(previous,path.relative(backup,p))))throw Error('Live project changed since backup: '+p);
if(fs.existsSync(path.join(previous,'dist-0.21.0')))throw Error('Distribution target exists');
const oldDataHash=hash(path.join(previous,'desktop-data/state.json'));
fs.renameSync(previous,live);try{fs.symlinkSync(live,previous,'junction');}catch(e){if(!same(fs.realpathSync(live),live)||fs.existsSync(previous))throw Error('Project moved; compatibility alias requires review: '+e.message);fs.renameSync(live,previous);throw e;}
const active=[...['src','schemas','scripts','test','docs'].flatMap(d=>files(path.join(root,d))),...['README.md','.gitignore','package.json','package-lock.json','Start-Inferint.cmd','Start-Inferint.ps1','Start-Inferint-Source.ps1'].map(p=>path.join(root,p))];
for(const p of active){const target=path.join(live,path.relative(root,p));fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(p,target);if(hash(p)!==hash(target))throw Error('Rename source copy mismatch');}
for(const suffix of ['', '.config']){const obsolete=path.join(live,'src/native/HarborWorker.exe'+suffix);if(fs.existsSync(obsolete))fs.unlinkSync(obsolete);}
fs.cpSync(path.join(root,'dist-0.21.0'),path.join(live,'dist-0.21.0'),{recursive:true,force:false,errorOnExist:true});if(hash(path.join(live,'dist-0.21.0/win-unpacked/resources/app.asar'))!==proof.archiveSha256)throw Error('Copied archive mismatch');
// Old launch filenames are forwarding aliases, never another active product build.
fs.writeFileSync(path.join(live,'Start-Harbor.cmd'),'@echo off\r\ncall "E:\\agent\\inferint\\Start-Inferint.cmd"\r\n');
for(const [old,next]of [['Start-Harbor.ps1','Start-Inferint.ps1'],['Start-Harbor-Source.ps1','Start-Inferint-Source.ps1']])fs.writeFileSync(path.join(live,old),"& '"+path.join(live,next).replaceAll('/','\\')+"'\r\n");
if(hash(path.join(live,'desktop-data/state.json'))!==oldDataHash)throw Error('Profile changed during deployment; inspect before claiming byte preservation');
const evidence=path.join(live,'docs/qualification-0.21.0');fs.mkdirSync(evidence,{recursive:true});for(const [name,p]of Object.entries(fixtures))fs.copyFileSync(path.join(root,p),path.join(evidence,'packaged-'+name+'.json'));
for(const [from,name]of [['verification-0210-final-tests.log','tests.log'],['package-integrity-0210.json','package-integrity.json'],['packaging-0210-final.log','packaging.log'],['qualification/rename-prompt-packaged/prompt-coding-settings.png','inferint-ui.png']])fs.copyFileSync(path.join(root,from),path.join(evidence,name));
const result={version:'0.21.0',name:'Inferint',promoted:new Date().toISOString(),root:live,compatibilityAlias:previous,backup,implementationHash,archiveSha256:proof.archiveSha256,tests:303,conversationDataBytePreserved:true,previousReleasesPreserved:true};fs.writeFileSync(path.join(evidence,'deployment.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
