'use strict';
const path=require('node:path'),{execFileSync}=require('node:child_process');
if(process.platform!=='win32')throw Error('Stage a native Linux vision supervisor separately');
execFileSync(path.join(process.env.SystemRoot||'C:\\Windows','Microsoft.NET/Framework64/v4.0.30319/csc.exe'),['/nologo','/platform:x64','/target:exe','/out:'+path.resolve(__dirname,'../src/native/InferintVisionSupervisor.exe'),'/reference:System.Web.Extensions.dll',path.resolve(__dirname,'../src/native/SpeechSupervisor.cs')],{stdio:'inherit',windowsHide:true});
