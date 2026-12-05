'use strict';
// One policy boundary for OS-protected strings. Keep Electron's ciphertext format
// so existing credentials, vault keys and restored local records stay readable.
const SECURE_LINUX=new Set(['gnome_libsecret','kwallet','kwallet5','kwallet6']);
class SecretStorage {
 constructor({native,platform=process.platform}={}){this.native=native;this.platform=platform;this.problem=null;}
 status(){
  let available=false,backend=this.platform==='win32'?'dpapi':'unsupported';
  try{if(this.platform==='linux')backend=this.native?.getSelectedStorageBackend?.()||'unknown';available=!!this.native?.isEncryptionAvailable()&&(this.platform==='win32'||this.platform==='linux'&&SECURE_LINUX.has(backend));}catch{}
  const ready=available&&!this.problem;
  return {available,attention:!!this.problem,backend,state:ready?'ready':this.problem?'needs-attention':backend==='basic_text'?'unprotected':'unavailable',message:ready?'Saved credentials are protected by your operating system.':this.problem?'Saved protected data could not be opened. Unlock the original password store or sign in with the original account, then retry. Existing data has been kept. You can re-enter a connection key without deleting saved conversations.':'Protected storage is unavailable. Enable or unlock your desktop password store, then retry. Credentials and protected files will not be saved without it.',restartRequired:!ready};
 }
 isEncryptionAvailable(){return this.status().available;}
 getSelectedStorageBackend(){return this.status().backend;}
 failed(){this.problem=true;}
 require(){if(!this.isEncryptionAvailable())throw Error(this.status().message);}
 encryptString(value){this.require();if(typeof value!=='string'||Buffer.byteLength(value,'utf8')>16*1024**2)throw Error('Protected value is too large or invalid');const backend=this.status().backend;try{const bytes=this.native.encryptString(value);if(!Buffer.isBuffer(bytes)||!bytes.length||!this.isEncryptionAvailable()||this.status().backend!==backend)throw Error();return bytes;}catch{this.problem=true;throw Error(this.status().message);}}
 decryptString(value){this.require();if(!Buffer.isBuffer(value)||!value.length||value.length>16*1024**2+65536){this.problem=true;throw Error(this.status().message);}const backend=this.status().backend;try{const text=this.native.decryptString(value);if(typeof text!=='string'||!this.isEncryptionAvailable()||this.status().backend!==backend)throw Error();return text;}catch{this.problem=true;throw Error(this.status().message);}}
 // A user retry is explicit. Never erase ciphertext or invent a replacement key.
 retry(){this.problem=null;const status=this.status();if(!status.available)return status;try{const sample='inferint-storage-check';if(this.native.decryptString(this.native.encryptString(sample))!==sample)throw Error();}catch{this.problem=true;}return this.status();}
}
module.exports={SecretStorage};
