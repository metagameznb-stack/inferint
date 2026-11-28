'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function pinVerification(config){
 const files=new Set(),root=path.resolve(config.root),names=new Set(config.verifications.map(v=>v.command));
 const add=file=>{const resolved=path.resolve(file),relative=path.relative(root,resolved);if(relative.startsWith('..'+path.sep)||relative==='..'||path.isAbsolute(relative))return;if(fs.existsSync(resolved)&&fs.statSync(resolved).isFile()){if(fs.statSync(resolved).size>2*1024**2)throw Error('Verification entry point exceeds 2 MiB');files.add(relative);}};
 let visited=0;const pinTree=(directory,depth=0)=>{if(++visited>10000||depth>20)throw Error('Verifier traversal exceeds its declared limits');if(!fs.existsSync(directory))return;for(const entry of fs.readdirSync(directory,{withFileTypes:true})){const file=path.join(directory,entry.name);if(entry.isSymbolicLink())throw Error('Verification tests cannot traverse links');if(entry.isDirectory())pinTree(file,depth+1);else if(entry.isFile())add(file);if(files.size>1000)throw Error('Verifier selection exceeds 1000 files; choose a narrower explicit check');}};
 for(const recipe of config.commands.filter(c=>names.has(c.name))){if(recipe.args.some(a=>['--test','test','pytest'].includes(a))||/pytest/i.test(path.basename(recipe.executable))){for(const name of ['test','tests','__tests__'])pinTree(path.join(root,name));for(const name of ['package.json','pytest.ini','pyproject.toml','Cargo.toml','go.mod'])add(path.join(root,name));} add(recipe.executable);for(const arg of recipe.args){if(!arg.startsWith('-'))add(path.isAbsolute(arg)?arg:path.join(root,arg));}if(recipe.args.some(a=>a==='run'||a==='test'))add(path.join(root,'package.json'));}
 return {schema:'harbor.verification-pins/1',files:[...files].sort().map(relative=>({relative,sha256:digest(fs.readFileSync(path.join(root,relative)))}))};
}
function assertVerification(config){
 if(!config.verificationPins)throw Error('Review and reapprove legacy coding settings to pin verification checks before autonomous execution');
 if(config.verificationPins.schema!=='harbor.verification-pins/1')throw Error('Unsupported verification approval');
 for(const pin of config.verificationPins.files){const file=path.resolve(config.root,pin.relative),relative=path.relative(path.resolve(config.root),file);if(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw Error('Invalid verification path');for(let at=file;;at=path.dirname(at)){if(fs.existsSync(at)&&fs.lstatSync(at).isSymbolicLink())throw Error('Verification path traverses a link');if(at===path.dirname(at))break;}if(!fs.existsSync(file)||digest(fs.readFileSync(file))!==pin.sha256)throw Error('Approved verifier changed: '+pin.relative+'. Review and reapprove coding settings before completion.');}
}
module.exports={pinVerification,assertVerification};
