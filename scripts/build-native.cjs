'use strict';
// Build the independent, model-free restart monitor alongside the tool worker.
require('./build-supervisor.cjs');
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
if(process.platform!=='win32')throw Error('Build Windows native workers on Windows; no placeholder binary is permitted');
const root=path.resolve(__dirname,'..'),compiler=path.join(process.env.SystemRoot||'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319','csc.exe');
if(!fs.existsSync(compiler))throw Error('The .NET Framework C# compiler is required to build the Windows worker');
execFileSync(compiler,['/nologo','/target:exe','/out:'+path.join(root,'src','native','InferintWorker.exe'),'/win32manifest:'+path.join(root,'src','native','worker.manifest'),'/reference:System.Web.Extensions.dll','/reference:System.Windows.Forms.dll',path.join(root,'src','native','WorkerHost.cs'),path.join(root,'src','native','WorkerAccounts.cs'),path.join(root,'src','native','WorkerSecurity.cs'),path.join(root,'src','native','WorkerFiles.cs')],{cwd:root,stdio:'inherit',windowsHide:true});
