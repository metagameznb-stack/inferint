'use strict';
// Fresh, model-free Electron process: a blocked OS credential API cannot block
// the service health listener. Only readiness leaves this process, never a key.
async function boot(){
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{app,safeStorage}=require('electron');
 const root=require('../tasks/attention.cjs').notificationProfileFromArgs(process.argv);
 const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-secret-probe-'));app.setPath('userData',temporary);
 if(process.platform==='linux'){app.commandLine.appendSwitch('ozone-platform','headless');app.commandLine.appendSwitch('password-store','gnome-libsecret');}
 app.disableHardwareAcceleration();
 const result={schema:'inferint.secret-readiness/1',ready:false};
 try{
  if(!root||!path.isAbsolute(root))throw Error('Invalid profile');
  await app.whenReady();
  const storage=new(require('../storage/secrets.cjs').SecretStorage)({native:safeStorage});
  if(storage.retry().state!=='ready')throw Error('Protected storage is unavailable');
  const file=path.join(root,'runtime/asset-key.json');
  if(fs.existsSync(file)){
   const stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1||stat.size>16384)throw Error('Invalid protected key');
   const value=JSON.parse(fs.readFileSync(file,'utf8'));
   if(value.schema!=='inferint.asset-key/1'||typeof value.encrypted!=='string'||!/^[a-f0-9]{64}$/.test(storage.decryptString(Buffer.from(value.encrypted,'base64'))))throw Error('Protected key could not open');
  }
  result.ready=true;
 }catch{result.ready=false;}
 finally{process.stdout.write(JSON.stringify(result)+'\n');try{if(path.dirname(path.resolve(temporary))===path.resolve(os.tmpdir())&&path.basename(temporary).startsWith('inferint-secret-probe-'))fs.rmSync(temporary,{recursive:true,force:true});}catch{}app.exit(0);}
}
module.exports={boot};
