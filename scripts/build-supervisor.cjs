'use strict';
// Compile the model-free Windows user-session monitor from the checked-in source.
const path = require('node:path');
const { execFileSync } = require('node:child_process');
if (process.platform !== 'win32')
  throw Error('Build the Windows supervisor on Windows');
const framework = path.join(
  process.env.SystemRoot || 'C:\\Windows',
  'Microsoft.NET/Framework64/v4.0.30319',
);
execFileSync(
  path.join(framework, 'csc.exe'),
  [
    '/nologo',
    '/target:winexe',
    '/out:' + path.resolve(__dirname, '../src/native/InferintSupervisor.exe'),
    '/reference:System.Web.Extensions.dll',
    '/reference:' + path.join(framework, 'Microsoft.VisualBasic.dll'),
    path.resolve(__dirname, '../src/native/LifecycleSupervisor.cs'),
  ],
  { stdio: 'inherit', windowsHide: true },
);
