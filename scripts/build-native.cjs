'use strict';
// Publish the command worker and independent model-free supervisor with .NET 10.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),at=process.argv.indexOf('--rid');
const rid=at>=0?process.argv[at+1]:({win32:'win-x64',linux:'linux-x64'})[process.platform];
if(!['win-x64','linux-x64'].includes(rid)||process.arch!=='x64')throw Error('Worker builds support Windows x64 and Linux x64 only');
const cache=path.join(root,'.cache','worker-build'),publish=path.join(cache,rid),sdk=process.env.INFERINT_DOTNET||'dotnet';
fs.mkdirSync(cache,{recursive:true});
const nuget=path.join(cache,'NuGet.Config');
fs.writeFileSync(nuget,'<configuration><packageSources><clear/><add key="nuget.org" value="https://api.nuget.org/v3/index.json"/></packageSources></configuration>');
const env={...process.env,DOTNET_CLI_HOME:path.join(cache,'cli'),NUGET_PACKAGES:path.join(cache,'packages'),DOTNET_CLI_TELEMETRY_OPTOUT:'1',DOTNET_SKIP_FIRST_TIME_EXPERIENCE:'1',DOTNET_GENERATE_ASPNET_CERTIFICATE:'false',DOTNET_ADD_GLOBAL_TOOLS_TO_PATH:'0'};
const runtime=require('../resources/build-toolchain.json').dotnet.runtime;
let version;try{version=execFileSync(sdk,['--version'],{cwd:root,env,encoding:'utf8',windowsHide:true}).trim();}catch{throw Error('Prepare the pinned .NET 10 SDK or set INFERINT_DOTNET to its dotnet executable');}
if(!/^\d+\./.test(version)||Number(version.split('.')[0])<10)throw Error('The .NET 10 SDK or newer is required; the worker targets net10.0');
execFileSync(sdk,['publish',path.join(root,'src/native/InferintWorker.csproj'),'-c','Release','-r',rid,'-o',publish,'--nologo',
 '-p:RuntimeFrameworkVersion='+runtime,'-p:RestoreConfigFile='+nuget,'-p:BaseIntermediateOutputPath='+path.join(cache,'obj',rid)+path.sep,'-p:BaseOutputPath='+path.join(cache,'bin',rid)+path.sep],{cwd:root,env,stdio:'inherit',windowsHide:true});
const name='InferintWorker'+(rid==='win-x64'?'.exe':''),source=path.join(publish,name),target=path.join(root,'src/native',name);
if(!fs.existsSync(source))throw Error('dotnet publish did not produce the worker executable');
// Linux refuses writes to a running executable. Publish a complete new inode.
function installBinary(source,target){
 if(process.platform!=='linux')return fs.copyFileSync(source,target);
 const staged=target+'.'+require('node:crypto').randomUUID()+'.tmp';
 try{
  fs.copyFileSync(source,staged,fs.constants.COPYFILE_EXCL);
  fs.chmodSync(staged,0o755);
  fs.renameSync(staged,target);
 }finally{fs.rmSync(staged,{force:true});}
}
installBinary(source,target);
const sha256=require('node:crypto').createHash('sha256').update(fs.readFileSync(target)).digest('hex');
fs.writeFileSync(path.join(publish,'worker-build.json'),JSON.stringify({schema:'inferint.worker-build/1',rid,sdk:version,targetFramework:'net10.0',runtime,sha256,bytes:fs.statSync(target).size},null,2));
console.log('Published '+rid+' .NET 10 worker: '+path.relative(root,target));
if(!process.argv.includes('--worker-only')){
 const supervisor='InferintSupervisor'+(rid==='win-x64'?'.exe':''),output=path.join(cache,'supervisor',rid);
 execFileSync(sdk,['publish',path.join(root,'src/native/InferintSupervisor.csproj'),'-c','Release','-r',rid,'-o',output,'--nologo',
  '-p:RuntimeFrameworkVersion='+runtime,'-p:RestoreConfigFile='+nuget,'-p:BaseIntermediateOutputPath='+path.join(cache,'supervisor-obj',rid)+path.sep,'-p:BaseOutputPath='+path.join(cache,'supervisor-bin',rid)+path.sep],{cwd:root,env,stdio:'inherit',windowsHide:true});
 const file=path.join(root,'src/native',supervisor);installBinary(path.join(output,supervisor),file);
 fs.writeFileSync(path.join(output,'supervisor-build.json'),JSON.stringify({schema:'inferint.supervisor-build/1',rid,sdk:version,targetFramework:'net10.0',runtime,sha256:require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex'),bytes:fs.statSync(file).size},null,2));
}
if(process.argv.includes('--test-fixtures'))execFileSync(sdk,['publish',path.join(root,'test/fixtures/WorkerCodecProbe.csproj'),'-c','Release','-r',rid,'-o',path.join(cache,'codec',rid),'--nologo',
 '-p:RestoreConfigFile='+nuget,'-p:BaseIntermediateOutputPath='+path.join(cache,'codec-obj',rid)+path.sep,'-p:BaseOutputPath='+path.join(cache,'codec-bin',rid)+path.sep],{cwd:root,env,stdio:'inherit',windowsHide:true});
