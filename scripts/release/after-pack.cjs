'use strict';
const fs=require('node:fs'),path=require('node:path'),A=require('../../src/native/artifacts.cjs');
// Run against the actual packaged bytes, after asar unpacking and before archives.
module.exports=async function afterPack(context){
 const root=path.join(context.appOutDir,'resources'),manifest=JSON.parse(fs.readFileSync(path.join(root,'native-artifacts.json'),'utf8'));
 const target=A.target(context.electronPlatformName,'x64');
 if(target.platform==='linux')for(const name of ['InferintWorker','InferintSupervisor','InferintDesktop'])fs.chmodSync(A.resolve(root,'app.asar.unpacked/src/native/'+name),0o755);
 await A.verify(root,manifest,target);
 const release=JSON.parse(fs.readFileSync(path.join(root,'platform-release.json'),'utf8'));
 if(release.vulkanEmbeddings){
  const pins=JSON.parse(fs.readFileSync(path.join(root,'model-inventory.json'),'utf8'));
  if(!pins.some(p=>p.file==='embeddings/qwen3/gpu/llama-server'))throw Error('Missing Vulkan embedding runtime');
 }
 if(release.stagedModels)await require('./linux-models.cjs').check(root,JSON.parse(fs.readFileSync(path.join(root,'model-inventory.json'),'utf8')));
 if(release.profile==='alpha'){
  const pkg=JSON.parse(require('@electron/asar').extractFile(path.join(root,'app.asar'),'package.json'));
  if(pkg.version!==release.version||pkg.name!=='inferint-alpha'||pkg.inferintRelease?.profile!=='alpha')throw Error('Alpha package identity mismatch');
  const linux=target.platform==='linux';
  const executable=linux?'inferint-alpha':'Inferint Alpha.exe';
  if(!fs.statSync(path.join(context.appOutDir,executable)).isFile())throw Error('Missing alpha executable');
  const start=linux?'Open Inferint Alpha from Applications or run ./launch-inferint.sh from the extracted folder.':'Open Inferint Alpha from Start or run Inferint Alpha.exe from the extracted folder.';
  fs.writeFileSync(path.join(context.appOutDir,'START-HERE.txt'),['Inferint Alpha '+pkg.version,start,'This build uses its own inferint-alpha profile. Connect an inference server to begin.',''].join(linux?'\n':'\r\n'));
 }
 if(target.platform==='linux'){const launcher=path.join(context.appOutDir,'launch-inferint.sh');const script=fs.readFileSync(path.resolve(__dirname,'../../resources/linux/launch-inferint.sh'),'utf8');fs.writeFileSync(launcher,release.profile==='alpha'?script.replace('inferint-core-preview','inferint-alpha'):script);fs.chmodSync(launcher,0o755);}
 for(const name of ['LICENSE.electron.txt','LICENSES.chromium.html'])if(!fs.statSync(path.join(context.appOutDir,name)).size)throw Error('Missing Electron notice: '+name);
};
