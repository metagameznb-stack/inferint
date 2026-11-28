'use strict';
// Read the existing encrypted envelope only; never generate, replace, print or hash plaintext keys.
const {app,safeStorage}=require('electron');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..'),profile=path.join(root,'desktop-data');
if(root.toLowerCase()!=='e:\\agent\\inferint')throw Error('Unexpected profile scope');
const output=process.argv[2];
if(!['key-before.json','key-after.json'].includes(output))throw Error('Choose a scoped non-secret receipt');
app.setPath('userData',profile);
app.disableHardwareAcceleration();
app.whenReady().then(()=>{
 if(!safeStorage.isEncryptionAvailable())throw Error('OS protected storage is unavailable');
 const envelope=JSON.parse(fs.readFileSync(path.join(profile,'runtime/asset-key.json'),'utf8'));
 if(envelope.schema!=='inferint.asset-key/1')throw Error('Unexpected existing key envelope');
 let key=safeStorage.decryptString(Buffer.from(envelope.encrypted,'base64'));
 if(!/^[a-f0-9]{64}$/.test(key))throw Error('Existing protected asset key cannot be read');
 key=null;
 const state=JSON.parse(fs.readFileSync(path.join(profile,'state.json'),'utf8'));
 let connectionSecretsChecked=0;
 for(const connection of state.connections||[])if(connection.secret){
  const secret=safeStorage.decryptString(Buffer.from(connection.secret,'base64'));
  if(typeof secret!=='string'||!secret.length)throw Error('Existing connection credential cannot be read');
  connectionSecretsChecked++;
 }
 fs.writeFileSync(path.join(root,'docs/hardening-layer-1',output),JSON.stringify({utc:new Date().toISOString(),passed:true,existingAssetKeyReadable:true,connectionSecretsChecked},null,2));
}).catch(error=>{console.error('Protected storage check failed: '+error.message);process.exitCode=1;}).finally(()=>app.quit());
