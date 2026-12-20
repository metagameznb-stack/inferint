'use strict';
// Publish the speech hosts (Kokoro TTS, Magpie TTS, speech supervisor) with the
// pinned .NET 10 SDK for Windows x64 and Linux x64, replacing the former
// Windows-only .NET Framework csc.exe build. The stdin/stdout wire protocol is
// unchanged; platform partials own native-library resolution.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),at=process.argv.indexOf('--rid');
const rid=at>=0?process.argv[at+1]:({win32:'win-x64',linux:'linux-x64'})[process.platform];
if(!['win-x64','linux-x64'].includes(rid)||process.arch!=='x64')throw Error('Speech builds support Windows x64 and Linux x64 only');
const cache=path.join(root,'.cache','speech-build'),sdk=process.env.INFERINT_DOTNET||'dotnet';
fs.mkdirSync(cache,{recursive:true});
const nuget=path.join(cache,'NuGet.Config');
fs.writeFileSync(nuget,'<configuration><packageSources><clear/><add key="nuget.org" value="https://api.nuget.org/v3/index.json"/></packageSources></configuration>');
const env={...process.env,DOTNET_CLI_HOME:path.join(cache,'cli'),NUGET_PACKAGES:path.join(root,'.cache','worker-build','packages'),DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_SKIP_FIRST_TIME_EXPERIENCE:'1',DOTNET_GENERATE_ASPNET_CERTIFICATE:'false',DOTNET_ADD_GLOBAL_TOOLS_TO_PATH:'0'};
const runtime=require('../resources/build-toolchain.json').dotnet.runtime;
let version;try{version=execFileSync(sdk,['--version'],{cwd:root,env,encoding:'utf8',windowsHide:true}).trim();}catch{throw Error('Prepare the pinned .NET 10 SDK or set INFERINT_DOTNET to its dotnet executable');}
if(!/^\d+\./.test(version)||Number(version.split('.')[0])<10)throw Error('The .NET 10 SDK or newer is required; the speech hosts target net10.0');
const crypto=require('node:crypto');
const hosts={};
for(const project of ['InferintSpeech','InferintMagpie','InferintSpeechSupervisor']){
 const output=path.join(cache,project,rid);
 execFileSync(sdk,['publish',path.join(root,'src/native',project+'.csproj'),'-c','Release','-r',rid,'-o',output,'--nologo',
  '-p:RuntimeFrameworkVersion='+runtime,'-p:RestoreConfigFile='+nuget,'-p:BaseIntermediateOutputPath='+path.join(cache,'obj',project,rid)+path.sep,'-p:BaseOutputPath='+path.join(cache,'bin',project,rid)+path.sep],{cwd:root,env,stdio:'inherit',windowsHide:true});
 const name=project+(rid==='win-x64'?'.exe':''),source=path.join(output,name),target=path.join(root,'src/native',name);
 if(!fs.existsSync(source))throw Error('dotnet publish did not produce '+name);
 fs.copyFileSync(source,target);if(process.platform!=='win32')fs.chmodSync(target,0o755);
 const bytes=fs.statSync(target).size;
 const sha256=crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');
 fs.writeFileSync(path.join(output,project.toLowerCase()+'-build.json'),JSON.stringify({schema:'inferint.speech-host-build/1',rid,sdk:version,targetFramework:'net10.0',runtime,sha256,bytes},null,2));
 hosts[project]={file:'src/native/'+name,sha256,bytes};
 console.log('Published '+rid+' speech host: '+name+' ('+bytes+' bytes)');
}
fs.mkdirSync(path.join(cache,rid),{recursive:true});
fs.writeFileSync(path.join(cache,rid,'speech-build.json'),JSON.stringify({schema:'inferint.speech-build/1',rid,sdk:version,targetFramework:'net10.0',runtime,hosts},null,2));