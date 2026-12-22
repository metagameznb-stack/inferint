'use strict';
// Platform-targeted artifact contract. A checksum alone does not establish a
// publisher or qualification; the release receipt also records build provenance.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function target(platform=process.platform,arch=process.arch){if(!['win32','linux'].includes(platform)||arch!=='x64')throw Error('Native artifacts support Windows/Linux x64 only');return {platform,arch,rid:(platform==='win32'?'win':'linux')+'-x64'};}
function binaryTarget(file){const fd=fs.openSync(file,'r'),header=Buffer.alloc(4096);let bytes;try{bytes=fs.readSync(fd,header,0,header.length,0);}finally{fs.closeSync(fd);}if(bytes>=64&&header.subarray(0,4).equals(Buffer.from([127,69,76,70]))){if(header[4]!==2||header[5]!==1||header.readUInt16LE(18)!==62)throw Error('Unsupported ELF architecture');return target('linux');}if(bytes>=64&&header.toString('ascii',0,2)==='MZ'){const offset=header.readUInt32LE(60);if(offset+26>bytes||header.toString('ascii',offset,offset+4)!=='PE\0\0'||header.readUInt16LE(offset+4)!==0x8664||header.readUInt16LE(offset+24)!==0x20b)throw Error('Unsupported PE architecture');return target('win32');}throw Error('Native artifact is not a supported executable');}
function relative(file){if(typeof file!=='string'||!file||file.includes('\\')||file.includes(':')||file.split('/').some(p=>!p||p==='.'||p==='..')||path.isAbsolute(file))throw Error('Invalid native artifact path');return file;}
function resolve(root,file){relative(file);let current=path.resolve(root);for(let at=current;;at=path.dirname(at)){if(fs.lstatSync(at).isSymbolicLink())throw Error('Linked artifact root');if(path.dirname(at)===at)break;}for(const part of file.split('/')){current=path.join(current,part);if(fs.lstatSync(current).isSymbolicLink())throw Error('Linked artifact path');}if(!fs.statSync(current).isFile())throw Error('Artifact must be a regular file');return current;}
async function digest(file){const hash=crypto.createHash('sha256');for await(const data of fs.createReadStream(file))hash.update(data);return hash.digest('hex');}
async function verify(root,manifest,expected=target()){
 if(target(expected.platform,expected.arch).rid!==expected.rid)throw Error('Invalid expected native target');
 if(!['inferint.native-artifacts/1','inferint.native-artifacts/2','inferint.native-artifacts/3'].includes(manifest?.schema)||manifest.target?.platform!==expected.platform||manifest.target?.arch!==expected.arch||manifest.target?.rid!==expected.rid||!Array.isArray(manifest.files)||!manifest.files.length)throw Error('Native manifest target mismatch');
 const desktop=manifest.schema==='inferint.native-artifacts/3';
 if(desktop){
  const paths={'command-worker':'InferintWorker','lifecycle-supervisor':'InferintSupervisor','desktop-helper':'InferintDesktop'};
  if(expected.platform!=='linux')throw Error('Desktop helper manifest requires Linux');
  for(const [role,name] of Object.entries(paths)){
   const rows=manifest.files.filter(f=>f.role===role);
   if(rows.length!==1||rows[0].file!=='app.asar.unpacked/src/native/'+name)throw Error('Invalid native helper path for '+role);
  }
 }
 const names=new Set();let workers=0,supervisors=0;for(const entry of manifest.files){relative(entry.file);if(names.has(entry.file)||(!['command-worker','lifecycle-supervisor','license'].includes(entry.role)&&!(desktop&&entry.role==='desktop-helper'))||!Number.isSafeInteger(entry.bytes)||entry.bytes<1||!/^[a-f0-9]{64}$/.test(entry.sha256))throw Error('Invalid native artifact entry');names.add(entry.file);const file=resolve(root,entry.file);if(fs.statSync(file).size!==entry.bytes||await digest(file)!==entry.sha256)throw Error('Native artifact integrity mismatch: '+entry.file);if(entry.role!=='license'){if(entry.role==='command-worker')workers++;else if(entry.role==='lifecycle-supervisor')supervisors++;const observed=binaryTarget(file);if(observed.rid!==expected.rid)throw Error('Executable target mismatch');if(expected.platform==='linux'&&process.platform!=='win32'&&(fs.statSync(file).mode&0o111)===0)throw Error('Native executable permission missing');}}
 if(supervisors>1||(manifest.schema==='inferint.native-artifacts/2'&&supervisors!==1))throw Error('Exactly one lifecycle supervisor required');
 if(workers!==1||!['LICENSE.TXT','THIRD-PARTY-NOTICES.TXT'].every(name=>manifest.files.some(e=>e.role==='license'&&e.file==='native-licenses/'+name)))throw Error('Worker and license closure required');return {verified:true,target:expected,files:manifest.files.length,lifecycleSupervisor:supervisors===1};
}
module.exports={target,binaryTarget,relative,resolve,digest,verify};
