'use strict';
// Actual Electron/OS cryptography against an explicitly isolated QA profile.
// Never accepts a normal profile: the controller must create this marker first.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{app,safeStorage}=require('electron'),{SecretStorage}=require('../../src/storage/secrets.cjs');
const root=process.env.INFERINT_P2_STORAGE_DIR,phase=process.env.INFERINT_P2_STORAGE_PHASE||'create';if(!root||!fs.existsSync(path.join(root,'.p2-storage-lab')))throw Error('Use an explicitly marked disposable storage lab');
app.setName('Inferint P2 storage lab');app.setPath('userData',path.join(root,'electron'));app.disableHardwareAcceleration();
app.whenReady().then(()=>{const provider=new SecretStorage({native:safeStorage}),file=path.join(root,'synthetic-ciphertext'),before=fs.existsSync(file)?fs.readFileSync(file):null;let report={phase,platform:process.platform,electron:process.versions.electron,...provider.status(),passed:false};
 if(phase==='create'){console.log(JSON.stringify(report));provider.require();const bytes=provider.encryptString('P2 synthetic café 漢字');assert.equal(provider.decryptString(bytes),'P2 synthetic café 漢字');fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600});report.passed=true;}
 else if(phase==='reopen'){assert.equal(provider.decryptString(before),'P2 synthetic café 漢字');assert.deepEqual(fs.readFileSync(file),before);report.passed=true;}
 else if(phase==='locked'){let blocked=false;try{provider.decryptString(before);}catch{blocked=true;}assert.equal(blocked,true,'A fresh process must not decrypt from a locked/unavailable store');assert.deepEqual(fs.readFileSync(file),before);report={...report,...provider.status(),passed:true};}
 else throw Error('Unknown storage lab phase');fs.writeFileSync(path.join(root,'result-'+phase+'.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));app.exit(0);
}).catch(error=>{console.error(error.message);app.exit(1);});
