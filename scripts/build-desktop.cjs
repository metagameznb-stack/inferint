'use strict';
const path=require('node:path'),{execFileSync}=require('node:child_process');
if(process.platform!=='win32')throw Error('Windows desktop adapter requires a Windows build');
const framework=path.join(process.env.SystemRoot||'C:\\Windows','Microsoft.NET/Framework64/v4.0.30319');
execFileSync(path.join(framework,'csc.exe'),['/nologo','/platform:x64','/target:exe','/out:'+path.resolve(__dirname,'../src/native/InferintDesktop.exe'),'/reference:System.Web.Extensions.dll','/reference:System.Drawing.dll','/reference:'+path.join(framework,'WPF/UIAutomationClient.dll'),'/reference:'+path.join(framework,'WPF/UIAutomationTypes.dll'),'/reference:'+path.join(framework,'WPF/WindowsBase.dll'),path.resolve(__dirname,'../src/native/DesktopHost.cs')],{stdio:'inherit',windowsHide:true});
