'use strict';
// Developer release entry point. Outputs are new directories; installed profiles
// and previously qualified artifacts are never updated by this command.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),A=require('../src/native/artifacts.cjs'),pins=require('../resources/build-toolchain.json');
function run(file,args,env=process.env){return execFileSync(file,args,{cwd:root,env,stdio:'inherit',windowsHide:true});}
async function build({platform=process.platform,profile=platform==='linux'?'core-preview':'full-assets',output,cache,formats,vulkan=false,stagedModels=false,prepareSdk=true}={}){
 if(platform!==process.platform)throw Error('Build releases on their matching OS');const target=A.target(platform);
 // Reject unsupported profiles/targets before downloads or native builds.
 require('./release/platform.cjs').configuration({root,platform,profile,formats,output:root,metadata:root,icons:root});
 if(vulkan&&!stagedModels)throw Error("Vulkan requires --staged-models");
 if(stagedModels&&(platform!=='linux'||profile!=='core-preview'||formats?.length!==1||formats[0]!=='dir'))throw Error('Staged models require a Linux core-preview directory build');
 const tools=await require('./prepare-build-tools.cjs').prepare({platform,cache,withSdk:prepareSdk});
 const sdk=tools.dotnet||process.env.INFERINT_DOTNET||'dotnet';
 if(execFileSync(sdk,['--version'],{cwd:root,encoding:'utf8',windowsHide:true}).trim()!==pins.dotnet.version)throw Error('Release SDK differs from the pinned toolchain');
 const out=path.resolve(output||path.join(root,'.cache','platform-releases',target.rid+'-'+crypto.randomUUID()));
 if(fs.existsSync(out))throw Error('Release output must be a new directory');fs.mkdirSync(out,{recursive:true});
 if(fs.statfsSync(out).bavail*fs.statfsSync(out).bsize<2*1024**3)throw Error('Release build requires at least 2 GiB free');
 const metadata=path.join(out,'build-metadata');fs.mkdirSync(metadata);const icons=path.join(metadata,'icons');require('./release/icons.cjs').generate(path.join(root,'resources/linux/icon.svg'),icons);
 run(process.execPath,['scripts/build-native.cjs'],{...process.env,INFERINT_DOTNET:sdk});
 const receipt=JSON.parse(fs.readFileSync(path.join(root,'.cache/worker-build',target.rid,'worker-build.json'),'utf8'));
 const worker='InferintWorker'+(platform==='win32'?'.exe':''),workerPath=path.join(root,'src/native',worker);
 if(receipt.rid!==target.rid||receipt.sdk!==pins.dotnet.version||receipt.runtime!==pins.dotnet.runtime||await A.digest(workerPath)!==receipt.sha256||A.binaryTarget(workerPath).rid!==target.rid)throw Error('Invalid worker provenance');
 let desktopReceipt;
 if(platform==='linux'){
  run(process.execPath,['scripts/build-desktop.cjs'],{...process.env,INFERINT_DOTNET:sdk});
  const file=path.join(root,'src/native/InferintDesktop');
  desktopReceipt=JSON.parse(fs.readFileSync(path.join(root,'.cache/desktop-build/InferintDesktop',target.rid,'desktop-build.json'),'utf8'));
  if(desktopReceipt.rid!==target.rid||desktopReceipt.sdk!==pins.dotnet.version||desktopReceipt.runtime!==pins.dotnet.runtime||desktopReceipt.sha256!==await A.digest(file)||A.binaryTarget(file).rid!==target.rid)throw Error('Invalid desktop helper provenance');
 }
 const licenses=path.join(metadata,'native-licenses');fs.mkdirSync(licenses);const files=[{file:'app.asar.unpacked/src/native/'+worker,role:'command-worker',bytes:receipt.bytes,sha256:receipt.sha256}];
 const supervisor='InferintSupervisor'+(platform==='win32'?'.exe':''),supervisorPath=path.join(root,'src/native',supervisor),supervisorReceipt=JSON.parse(fs.readFileSync(path.join(root,'.cache/worker-build/supervisor',target.rid,'supervisor-build.json'),'utf8'));
 if(supervisorReceipt.rid!==target.rid||supervisorReceipt.sdk!==pins.dotnet.version||supervisorReceipt.runtime!==pins.dotnet.runtime||await A.digest(supervisorPath)!==supervisorReceipt.sha256||A.binaryTarget(supervisorPath).rid!==target.rid)throw Error('Invalid supervisor provenance');
 files.push({file:'app.asar.unpacked/src/native/'+supervisor,role:'lifecycle-supervisor',bytes:supervisorReceipt.bytes,sha256:supervisorReceipt.sha256});
 if(desktopReceipt)files.push({file:'app.asar.unpacked/src/native/InferintDesktop',role:'desktop-helper',bytes:desktopReceipt.bytes,sha256:desktopReceipt.sha256});
 for(const name of ['LICENSE.TXT','THIRD-PARTY-NOTICES.TXT']){const from=path.join(root,'.cache/worker-build/packages','microsoft.netcore.app.runtime.'+target.rid,pins.dotnet.runtime,name),to=path.join(licenses,name);fs.copyFileSync(from,to);files.push({file:'native-licenses/'+name,role:'license',bytes:fs.statSync(to).size,sha256:await A.digest(to)});}
 fs.writeFileSync(path.join(metadata,'native-artifacts.json'),JSON.stringify({schema:desktopReceipt?'inferint.native-artifacts/3':'inferint.native-artifacts/2',desktopProvenance:desktopReceipt,target,provenance:receipt,supervisorProvenance:supervisorReceipt,files},null,2));
 fs.writeFileSync(path.join(metadata,'platform-release.json'),JSON.stringify({schema:'inferint.platform-release/1',version:require('../package.json').version,target,profile,qualification:profile==='alpha'?'alpha candidate pending native acceptance':'engineering preview; native GNOME acceptance pending',excluded:profile!=='full-assets'?['bundled speech, vision, motion and embedding models','Windows-only native helpers']:[],toolchain:{node:process.version,electron:tools.electronVersion,dotnet:receipt.sdk,runtime:receipt.runtime}},null,2));
 const config=require('./release/platform.cjs').configuration({root,platform,profile,output:out,metadata,icons,electronDist:tools.electron,formats});
 if(stagedModels){
  const {extraResources,files}=await require('./release/linux-models.cjs').prepare(metadata,{vulkan});
  const releaseFile=path.join(metadata,'platform-release.json'),release=JSON.parse(fs.readFileSync(releaseFile));
  release.qualification='Local staged model candidate only';
  release.excluded=['motion models','Windows-only native helpers'];
  release.stagedModels=true;release.vulkanEmbeddings=vulkan;
  fs.writeFileSync(releaseFile,JSON.stringify(release,null,2));
  fs.writeFileSync(path.join(metadata,'model-inventory.json'),JSON.stringify(files,null,2));
  config.extraResources.push(...extraResources,{from:path.join(metadata,'model-inventory.json'),to:'model-inventory.json'});
 }
 if(profile==='full-assets'){run(process.execPath,['scripts/prepare-app-release.cjs']);const full=JSON.parse(fs.readFileSync(path.join(root,'.cache/release-'+require('../package.json').version,'electron-builder.json'),'utf8'));config.extraResources.push(...full.extraResources.filter(e=>!String(e.to).startsWith('sprite/starters')));}
 config.afterPack=path.join(root,'scripts/release/after-pack.cjs');const configFile=path.join(metadata,'electron-builder.json');fs.writeFileSync(configFile,JSON.stringify(config,null,2));
 run(process.execPath,[require.resolve('electron-builder/cli.js'),'--config',configFile,platform==='linux'?'--linux':'--win','--x64']);
 const artifacts=[];for(const name of fs.readdirSync(out)){const file=path.join(out,name);if(fs.statSync(file).isFile()&&!name.endsWith('.yml')&&!name.endsWith('.yaml'))artifacts.push({file:name,bytes:fs.statSync(file).size,sha256:await A.digest(file)});}
 fs.writeFileSync(path.join(metadata,'artifacts.json'),JSON.stringify({schema:'inferint.release-files/1',target,profile,artifacts},null,2));console.log('Built '+profile+' release: '+out);return {output:out,target,profile,artifacts};
}
if(require.main===module){const value=(key,fallback)=>{const i=process.argv.indexOf(key);if(i<0)return fallback;if(!process.argv[i+1]||process.argv[i+1].startsWith('--'))throw Error('Missing '+key);return process.argv[i+1];};build({vulkan:process.argv.includes('--vulkan'),stagedModels:process.argv.includes('--staged-models'),profile:value('--profile',process.platform==='linux'?'core-preview':'full-assets'),output:value('--output'),cache:value('--cache'),formats:value('--formats')?.split(','),prepareSdk:!process.argv.includes('--existing-sdk')}).catch(error=>{console.error(error);process.exitCode=1;});}
module.exports={build};
