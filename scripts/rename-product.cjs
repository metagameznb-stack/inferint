'use strict';
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(path.join(dir,e.name)):[path.join(dir,e.name)]);}
const protectedValues=[];
function protect(value){const key='PERSISTEDCOMPATIBILITYTOKEN'+protectedValues.length+'END';protectedValues.push(value);return key;}
for(const file of [...['src','schemas','scripts','test','docs'].flatMap(d=>files(path.join(root,d))),...['README.md','package.json','package-lock.json','.gitignore','Start-Harbor.cmd','Start-Harbor.ps1','Start-Harbor-Source.ps1'].map(p=>path.join(root,p))]){
 if(file===__filename||/\.(?:exe|png|jpg|pdf|zip)$/i.test(file))continue;
 let text=fs.readFileSync(file,'utf8');
 // Persistent format identifiers keep their original bytes: hashes, signatures and approvals depend on them.
 text=text.replace(/harbor\.[a-z0-9.-]+\/[0-9]+/g,protect);
 if(/Worker(?:Accounts|Security)\.cs$/.test(file)){text=text.replace(/"Harbor"/g,protect).replace(/"HarborWorker\/"/g,protect);}
 text=text.replace(/HARBOUR|HARBOR|Harbour|Harbor|harbour|harbor/g,value=>value===value.toUpperCase()?'INFERINT':value===value.toLowerCase()?'inferint':'Inferint');
 text=text.replace(/PERSISTEDCOMPATIBILITYTOKEN(\d+)END/g,(_m,i)=>protectedValues[Number(i)]);
 fs.writeFileSync(file,text);
}
for(const file of [...files(path.join(root,'src')),...['Start-Harbor.cmd','Start-Harbor.ps1','Start-Harbor-Source.ps1'].map(p=>path.join(root,p))])if(/Harbor/.test(path.basename(file)))fs.renameSync(file,path.join(path.dirname(file),path.basename(file).replaceAll('Harbor','Inferint')));
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json')));pkg.version='0.21.0';pkg.build.directories.output='dist-0.21.0';fs.writeFileSync(path.join(root,'package.json'),JSON.stringify(pkg,null,2)+'\n');
const lock=JSON.parse(fs.readFileSync(path.join(root,'package-lock.json')));lock.version='0.21.0';lock.packages[''].version='0.21.0';fs.writeFileSync(path.join(root,'package-lock.json'),JSON.stringify(lock,null,2)+'\n');
for(const file of ['Start-Inferint.cmd','Start-Inferint.ps1']){const p=path.join(root,file);fs.writeFileSync(p,fs.readFileSync(p,'utf8').replaceAll('dist-0.20.0','dist-0.21.0'));}
const html=path.join(root,'src/renderer/index.html');fs.writeFileSync(html,fs.readFileSync(html,'utf8').replaceAll('class="mark">H','class="mark">I'));
