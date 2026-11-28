'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..'),live='E:/agent/inferint',backup=path.resolve(root,'../inferint-0.18.0-before-git');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8')),hash=p=>crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
function files(directory){return fs.readdirSync(directory,{withFileTypes:true}).flatMap(e=>{if(e.isSymbolicLink())throw Error('Unexpected release link');const p=path.join(directory,e.name);return e.isDirectory()?files(p):[p];});}
const proof=read(path.join(root,'package-integrity-0190.json'));
if(!proof.passed||proof.files!==67)throw Error('Source/package integrity failed');
const fixtures={git:'qualification/repository-ui-packaged-final/result.json',prompt:'qualification/repositories-prompt-packaged-final/result.json',attention:'qualification/repositories-attention-packaged-final/result.json'};
const results=Object.fromEntries(Object.entries(fixtures).map(([k,p])=>[k,read(path.join(root,p))]));
if(Object.values(results).some(r=>!r.passed)||!results.git.authenticationSimulated||!results.git.actualTaskVerification||!results.git.dirtyOriginalPreserved||!results.git.acceptStagedOnly||!results.git.undoAndDiscard||!results.prompt.composerReplyResumedOriginalTask||!results.attention.restartPreservedTask)throw Error('Packaged workflow failed');
const log=fs.readFileSync(path.join(root,'verification-0190-final-tests.log'),'utf8');
if(!/pass 274\b/.test(log)||!/fail 0\b/.test(log)||!/skipped 0\b/.test(log)||!/cancelled 0\b/.test(log))throw Error('Final regression suite failed');
for(const p of [...files(path.join(backup,'src')),...['package.json','package-lock.json','Start-Inferint.cmd','Start-Inferint.ps1'].map(x=>path.join(backup,x))])if(hash(p)!==hash(path.join(live,path.relative(backup,p))))throw Error('Live file changed since backup: '+p);
const source=files(path.join(root,'src')),implementationHash=crypto.createHash('sha256').update(JSON.stringify(source.map(p=>[path.relative(root,p),hash(p)]).sort())).digest('hex');
if(implementationHash!==proof.implementationHash||hash(path.join(root,'dist-0.19.0/win-unpacked/resources/app.asar'))!==proof.archiveSha256)throw Error('Release bytes changed');
for(const p of source)if(!fs.existsSync(path.join(backup,path.relative(root,p)))&&fs.existsSync(path.join(live,path.relative(root,p))))throw Error('New source collides with live work');
const targetDist=path.join(live,'dist-0.19.0');if(fs.existsSync(targetDist))throw Error('Target distribution already exists');
const extra=['test/repositories.test.cjs','test/github-connection.test.cjs','test/repository-ui-smoke.cjs','scripts/deploy-repositories.cjs','docs/RELEASE_0.19.0.md','docs/EXECUTION_STATUS.md','package.json','package-lock.json'];
for(const relative of extra){const target=path.join(live,relative),saved=path.join(backup,relative);if(fs.existsSync(target)&&!fs.existsSync(saved)){fs.mkdirSync(path.dirname(saved),{recursive:true});fs.copyFileSync(target,saved);}}
for(const p of [...source,...extra.map(x=>path.join(root,x))]){const target=path.join(live,path.relative(root,p));fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(p,target);if(hash(p)!==hash(target))throw Error('Release copy mismatch');}
fs.cpSync(path.join(root,'dist-0.19.0'),targetDist,{recursive:true,force:false,errorOnExist:true});
if(hash(path.join(targetDist,'win-unpacked/resources/app.asar'))!==proof.archiveSha256)throw Error('Copied archive mismatch');
const evidence=path.join(live,'docs/qualification-0.19.0');fs.mkdirSync(evidence,{recursive:true});
for(const [name,p]of Object.entries(fixtures))fs.copyFileSync(path.join(root,p),path.join(evidence,'packaged-'+name+'.json'));
for(const [from,name]of [['verification-0190-final-tests.log','tests.log'],['package-integrity-0190.json','package-integrity.json'],['packaging-0190-final.log','packaging.log'],['qualification/repository-ui-packaged-final/git-review.png','git-review.png']])fs.copyFileSync(path.join(root,from),path.join(evidence,name));
for(const name of ['Start-Inferint.cmd','Start-Inferint.ps1']){const target=path.join(live,name),before=fs.readFileSync(target,'utf8');if(!before.includes('dist-0.18.0'))throw Error('Unexpected launcher target');fs.writeFileSync(target,before.replaceAll('dist-0.18.0','dist-0.19.0'));}
const result={version:'0.19.0',promoted:new Date().toISOString(),implementationHash,archiveSha256:proof.archiveSha256,backup,tests:274,previousReleasePreserved:true,conversationDataUntouched:true,githubAuthenticationSimulated:true};
fs.writeFileSync(path.join(evidence,'deployment.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
