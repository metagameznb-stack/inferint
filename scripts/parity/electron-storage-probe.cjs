'use strict';
// Launch with the pinned Electron binary. Uses a disposable userData directory;
// --roundtrip explicitly allows synthetic cryptography in a disposable QA user.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
if(!process.versions.electron)throw Error('Launch this probe with the pinned Electron executable');
const {app,safeStorage}=require('electron');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-parity-storage-'));
app.setName('Inferint parity lab');app.setPath('userData',profile);
app.whenReady().then(async()=>{
 const api=Object.fromEntries(['isEncryptionAvailable','encryptString','decryptString','isAsyncEncryptionAvailable','encryptStringAsync','decryptStringAsync'].map(k=>[k,typeof safeStorage[k]==='function']));
 const available=safeStorage.isEncryptionAvailable(),backend=process.platform==='linux'?safeStorage.getSelectedStorageBackend():process.platform==='win32'?'dpapi':'unqualified';
 const secure=available&&!['basic_text','unknown','unqualified'].includes(backend),report={schema:'inferint.parity-storage-feasibility/1',platform:process.platform,electron:process.versions.electron,temporaryProfile:profile,api,backend,available,secure,mode:process.argv.includes('--roundtrip')?'synthetic-roundtrip':'availability-only',passed:false,scope:'Does not prove startup before login or unlock/revocation behavior'};
 if(process.argv.includes('--roundtrip')){
  if(!secure)report.status='refused-insecure-or-unavailable';
  else{const synthetic=crypto.randomBytes(32).toString('hex'),encrypted=safeStorage.encryptString(synthetic);report.syncRoundtrip=safeStorage.decryptString(encrypted)===synthetic;
   if(api.isAsyncEncryptionAvailable&&api.encryptStringAsync&&api.decryptStringAsync&&await safeStorage.isAsyncEncryptionAvailable()){const bytes=await safeStorage.encryptStringAsync(synthetic),result=await safeStorage.decryptStringAsync(bytes);report.asyncRoundtrip=result.result===synthetic;report.asyncReencryptIndicated=result.shouldReEncrypt;}
   report.passed=report.syncRoundtrip===true;report.status=report.passed?'passed':'roundtrip-failed';
  }
 }else report.status='availability-observed';
 console.log(JSON.stringify(report,null,2));app.exit(report.mode==='availability-only'||report.passed?0:2);
}).catch(error=>{console.error('Storage feasibility probe failed: '+error.message);app.exit(1);});
