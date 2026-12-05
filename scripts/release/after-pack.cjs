'use strict';
const fs=require('node:fs'),path=require('node:path'),A=require('../../src/native/artifacts.cjs');
// Run against the actual packaged bytes, after asar unpacking and before archives.
module.exports=async function afterPack(context){
 const root=path.join(context.appOutDir,'resources'),manifest=JSON.parse(fs.readFileSync(path.join(root,'native-artifacts.json'),'utf8'));
 const target=A.target(context.electronPlatformName,'x64');
 if(target.platform==='linux')for(const name of ['InferintWorker','InferintSupervisor'])fs.chmodSync(A.resolve(root,'app.asar.unpacked/src/native/'+name),0o755);
 await A.verify(root,manifest,target);
 if(target.platform==='linux'){const launcher=path.join(context.appOutDir,'launch-inferint.sh');fs.copyFileSync(path.resolve(__dirname,'../../resources/linux/launch-inferint.sh'),launcher);fs.chmodSync(launcher,0o755);}
 for(const name of ['LICENSE.electron.txt','LICENSES.chromium.html'])if(!fs.statSync(path.join(context.appOutDir,name)).size)throw Error('Missing Electron notice: '+name);
};
