'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {nativePlatform,helperPath}=require('../src/execution/native-runner.cjs');
test('native worker platform gate selects only qualified OS/architecture families',()=>{
 assert.equal(nativePlatform('win32','x64'),true);assert.equal(nativePlatform('linux','x64'),true);
 for(const [os,arch] of [['darwin','x64'],['linux','arm64'],['win32','ia32']])assert.equal(nativePlatform(os,arch),false);
 assert.ok(helperPath('win32').endsWith('InferintWorker.exe'));assert.ok(helperPath('linux').endsWith('InferintWorker'));
});
test('the .NET 10 codec preserves legacy JSON bytes, property order, escaping, UTF-8 and CRLF',{skip:!nativePlatform()},()=>{
 const rid=process.platform==='win32'?'win-x64':'linux-x64',exe=path.resolve('.cache/worker-build/codec',rid,'WorkerCodecProbe'+(process.platform==='win32'?'.exe':''));
 assert.ok(fs.existsSync(exe),'Build the worker with --test-fixtures before native protocol qualification');
 for(const row of require('./fixtures/worker-wire-golden.json').cases){const result=spawnSync(exe,[],{input:Buffer.from(row.input+'\n'),windowsHide:true,maxBuffer:1024**2});assert.equal(result.status,0,result.stderr?.toString());assert.deepEqual(result.stdout,Buffer.from(row.expectedBase64,'base64'));assert.equal(result.stderr.length,0);}
});
