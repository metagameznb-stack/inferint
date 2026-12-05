'use strict';
// Explicit developer-tool preparation; never called by the chat/model runtime.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),{download}=require('./release/download.cjs'),pins=require('../resources/build-toolchain.json');
const ROOT=path.resolve(__dirname,'..');
async function prepare({platform=process.platform,cache=path.join(ROOT,'.cache','platform-tools'),withSdk=false}={}){
 if(withSdk&&platform!==process.platform)throw Error('Extract an SDK on its matching host');
 const target=require('../src/native/artifacts.cjs').target(platform),folder=path.resolve(cache,target.rid);fs.mkdirSync(folder,{recursive:true});const stat=fs.statfsSync(folder);if(stat.bavail*stat.bsize<2*1024**3)throw Error('Keep at least 2 GiB free before preparing build tools');
 const electron=await download(pins.electron[target.rid],path.join(folder,'electron-v'+pins.electron.version+'.zip'));let dotnet=null;
 if(withSdk){const sdk=path.join(folder,'sdk'),name='dotnet'+(platform==='win32'?'.exe':''),archive=await download(pins.dotnet[target.rid],path.join(folder,platform==='win32'?'dotnet-sdk.zip':'dotnet-sdk.tar.gz'));
  if(platform!==process.platform)throw Error('Extract an SDK on its matching host');
  if(!fs.existsSync(path.join(sdk,name))){fs.mkdirSync(sdk,{recursive:true});if(platform==='linux')execFileSync('/usr/bin/tar',['-xzf',archive,'-C',sdk],{stdio:'inherit'});else{const seven=require('7zip-bin').path7za;execFileSync(seven,['x',archive,'-o'+sdk,'-y'],{stdio:'inherit',windowsHide:true});}}
  dotnet=path.join(sdk,name);const version=execFileSync(dotnet,['--version'],{cwd:ROOT,encoding:'utf8',windowsHide:true,env:{...process.env,DOTNET_CLI_HOME:path.join(folder,'cli'),DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_SKIP_FIRST_TIME_EXPERIENCE:'1'}}).trim();if(version!==pins.dotnet.version)throw Error('Prepared SDK version mismatch');
 }
 return {target,electron,electronVersion:pins.electron.version,dotnet,cache:folder};
}
if(require.main===module){const value=(key,fallback)=>{const i=process.argv.indexOf(key);return i<0?fallback:process.argv[i+1];};prepare({platform:value('--platform',process.platform),cache:value('--cache',path.join(ROOT,'.cache','platform-tools')),withSdk:process.argv.includes('--with-sdk')}).then(r=>console.log(JSON.stringify(r,null,2)),error=>{console.error(error.message);process.exitCode=1;});}
module.exports={prepare};
