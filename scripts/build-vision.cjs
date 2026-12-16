'use strict';
// Build the native vision supervisor for the current platform.
// Windows x64 keeps the qualified .NET Framework csc.exe build (unchanged
// source and bytes); Linux x64 publishes the same supervisor protocol with the
// pinned .NET 10 SDK (SpeechSupervisor.Linux.cs), mirroring the M1 speech
// hosts. The stdin/stdout wire protocol ({executable,args} in, {"pid":N} out,
// kill on stdin EOF) is identical on both platforms.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
if(process.platform==='win32'&&process.arch==='x64'){
 execFileSync(path.join(process.env.SystemRoot||'C:\\Windows','Microsoft.NET/Framework64/v4.0.30319/csc.exe'),['/nologo','/platform:x64','/target:exe','/out:'+path.resolve(__dirname,'../src/native/InferintVisionSupervisor.exe'),'/reference:System.Web.Extensions.dll',path.resolve(__dirname,'../src/native/SpeechSupervisor.cs')],{stdio:'inherit',windowsHide:true});
}else if(process.platform==='linux'&&process.arch==='x64'){
 const cache=path.join(root,'.cache','vision-build'),sdk=process.env.INFERINT_DOTNET||'dotnet';
 fs.mkdirSync(cache,{recursive:true});
 const nuget=path.join(cache,'NuGet.Config');
 fs.writeFileSync(nuget,'<configuration><packageSources><clear/><add key="nuget.org" value="https://api.nuget.org/v3/index.json"/></packageSources></configuration>');
 const env={...process.env,DOTNET_CLI_HOME:path.join(cache,'cli'),NUGET_PACKAGES:path.join(root,'.cache','worker-build','packages'),DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_SKIP_FIRST_TIME_EXPERIENCE:'1',DOTNET_GENERATE_ASPNET_CERTIFICATE:'false',DOTNET_ADD_GLOBAL_TOOLS_TO_PATH:'0'};
 const runtime=require('../resources/build-toolchain.json').dotnet.runtime;
 let version;try{version=execFileSync(sdk,['--version'],{cwd:root,env,encoding:'utf8',windowsHide:true}).trim();}catch{throw Error('Prepare the pinned .NET 10 SDK or set INFERINT_DOTNET to its dotnet executable');}
 if(!/^\d+\./.test(version)||Number(version.split('.')[0])<10)throw Error('The .NET 10 SDK or newer is required; the vision supervisor targets net10.0');
 const output=path.join(cache,'InferintVisionSupervisor','linux-x64');
 execFileSync(sdk,['publish',path.join(root,'src/native/InferintVisionSupervisor.csproj'),'-c','Release','-r','linux-x64','-o',output,'--nologo',
  '-p:RuntimeFrameworkVersion='+runtime,'-p:RestoreConfigFile='+nuget,'-p:BaseIntermediateOutputPath='+path.join(cache,'obj','linux-x64')+path.sep,'-p:BaseOutputPath='+path.join(cache,'bin','linux-x64')+path.sep],{cwd:root,env,stdio:'inherit',windowsHide:true});
 const name='InferintVisionSupervisor',source=path.join(output,name),target=path.join(root,'src/native',name);
 if(!fs.existsSync(source))throw Error('dotnet publish did not produce '+name);
 fs.copyFileSync(source,target);fs.chmodSync(target,0o755);
 const bytes=fs.statSync(target).size;
 const crypto=require('node:crypto');
 const sha256=crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');
 fs.writeFileSync(path.join(output,'vision-supervisor-build.json'),JSON.stringify({schema:'inferint.vision-supervisor-build/1',rid:'linux-x64',sdk:version,targetFramework:'net10.0',runtime,sha256,bytes},null,2));
 console.log('Published linux-x64 vision supervisor: '+name+' ('+bytes+' bytes)');
}else{
 throw Error('Native vision supervisors support Windows x64 and Linux x64 only');
}