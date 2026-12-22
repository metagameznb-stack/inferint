'use strict';
const fs=require('node:fs'),path=require('node:path'),A=require('../../src/native/artifacts.cjs');
function configuration({root,platform=process.platform,arch=process.arch,profile=platform==='linux'?'core-preview':'full-assets',output,metadata,icons,electronDist=null,formats=platform==='linux'?['deb','tar.gz']:['nsis']}={}){
 const selected=A.target(platform,arch),pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));if(!['core-preview','full-assets','alpha'].includes(profile))throw Error('Unknown release profile');if(platform==='linux'&&profile==='full-assets')throw Error('Linux full model bundles require later native qualification');
 if(formats.includes('AppImage'))throw Error('AppImage requires native FUSE and Chromium sandbox acceptance before enabling this target');
 if(formats.some(f=>!(platform==='linux'?['dir','deb','tar.gz','AppImage']:['dir','nsis','zip']).includes(f)))throw Error('Unsupported package target');if(!output||!metadata||!icons)throw Error('Explicit release directories required');
 const config=structuredClone(pkg.build);config.directories={...config.directories,output:path.resolve(output)};config.electronVersion=pkg.devDependencies.electron;config.electronDownload={cache:path.join(root,'.cache','electron')};config.electronDist=electronDist;config.publish=null;
 config.extraResources=[{from:path.join(root,'resources/sprite/starters'),to:'sprite/starters'},{from:path.join(metadata,'platform-release.json'),to:'platform-release.json'},{from:path.join(metadata,'native-artifacts.json'),to:'native-artifacts.json'},{from:path.join(metadata,'native-licenses'),to:'native-licenses'}];
 config.files=['src/**/*','schemas/**/*','package.json','!src/native/obj/**/*','!src/native/bin/**/*','!src/native/*.cs','!src/native/*.csproj'];
 if(profile==='core-preview'){config.appId='local.inferint.harness.corepreview';config.productName='Inferint Core Preview';config.extraMetadata={name:'inferint-core-preview',productName:'Inferint Core Preview',inferintRelease:{profile,target:selected}};}
 if(platform==='linux'){config.files.push('!src/native/*.exe','!src/native/**/*.dll','!src/native/Inferint{Magpie,Speech,SpeechSupervisor,VisionSupervisor}','!src/native/*.tmp');config.asarUnpack=['src/native/InferintWorker','src/native/InferintSupervisor','src/native/InferintDesktop'];config.appId='local.inferint.harness.corepreview';config.productName='Inferint Core Preview';config.extraMetadata={name:'inferint-core-preview',productName:'Inferint Core Preview',desktopName:'local.inferint.harness.corepreview.desktop',homepage:'https://github.com/metagameznb-stack/inferint',inferintRelease:{profile,target:selected}};
  config.linux={target:formats,executableName:'inferint-core-preview',category:'Utility',description:'Linux engineering preview; native model bundles are not yet included',icon:icons,syncDesktopName:true,maintainer:'Inferint contributors <releases@inferint.invalid>',desktop:{entry:{Name:'Inferint Core Preview',Comment:'Linux engineering preview; native model bundles are not yet included',Terminal:'false'}}};
  config.deb={depends:['libc6','libgssapi-krb5-2','libdrm2','libcups2t64 | libcups2','libgtk-3-0t64 | libgtk-3-0','libnotify4','libnss3','libx11-6','libxext6','libxss1','libxtst6','xdg-utils','libatspi2.0-0t64 | libatspi2.0-0','libuuid1','libsecret-1-0','libgbm1','libasound2t64 | libasound2','libicu74','libssl3t64 | libssl3','zlib1g','libstdc++6','libgcc-s1']};
  config.artifactName='Inferint-${version}-linux-${arch}-core-preview.${ext}';
 }else{config.files.push('!src/native/InferintWorker','!src/native/InferintSupervisor');config.win={...config.win,target:formats};config.asarUnpack=['src/native/*.exe'];}
 if(profile==='alpha'){
  config.appId='local.inferint.harness.alpha';
  config.productName='Inferint Alpha';
  config.artifactName='Inferint-${version}-'+platform+'-${arch}-alpha.${ext}';
  config.extraMetadata={...config.extraMetadata,name:'inferint-alpha',productName:config.productName,inferintRelease:{profile,target:selected}};
  if(platform==='linux'){
   config.extraMetadata.desktopName=config.appId+'.desktop';
   config.linux.executableName='inferint-alpha';
   config.linux.desktop.entry.Name=config.productName;
   config.linux.description=config.linux.desktop.entry.Comment='Inferint Alpha without bundled models';
  }
 }
 return config;
}
module.exports={configuration};
