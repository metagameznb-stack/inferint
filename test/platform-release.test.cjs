'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const A=require('../src/native/artifacts.cjs'),{configuration}=require('../scripts/release/platform.cjs'),root=path.resolve(__dirname,'..');
function temporary(t){const folder=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-release-'));t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));return folder;}
test('Linux release excludes Windows helpers and marks the limited preview; cross-platform build paths are portable',()=>{
 const sdk=require('../global.json').sdk;assert.equal(sdk.version,require('../resources/build-toolchain.json').dotnet.version);assert.equal(sdk.rollForward,'disable');assert.equal(sdk.allowPrerelease,false);
 const options={root,output:path.resolve('new-output'),metadata:path.resolve('metadata'),icons:path.resolve('icons')},linux=configuration({...options,platform:'linux'}),win=configuration({...options,platform:'win32'});
 assert.ok(linux.asarUnpack.includes('src/native/InferintDesktop'));
 assert.equal(linux.extraMetadata.inferintRelease.profile,'core-preview');assert.equal(linux.extraMetadata.desktopName,'local.inferint.harness.corepreview.desktop');assert.deepEqual(linux.linux.target,['deb','tar.gz']);assert.ok(linux.files.includes('!src/native/*.exe'));assert.ok(win.files.includes('!src/native/InferintWorker'));assert.equal(win.win.target[0],'nsis');
 assert.equal(JSON.stringify(require('../package.json').build).includes('E:'),false);assert.equal(linux.electronDist,null);assert.throws(()=>configuration({...options,platform:'linux',profile:'full-assets'}),/qualification/);assert.throws(()=>configuration({...options,platform:'linux',formats:['nsis']}),/target/);assert.throws(()=>A.target('linux','arm64'),/x64/);
 assert.throws(()=>configuration({...options,platform:'linux',formats:['AppImage']}),/sandbox acceptance/);
});
test('native artifact verifier checks actual bytes, architecture, both notices and traversal',async t=>{
 const folder=temporary(t),file='app.asar.unpacked/src/native/InferintWorker',full=path.join(folder,file);fs.mkdirSync(path.dirname(full),{recursive:true});const elf=Buffer.alloc(64);elf.set([127,69,76,70,2,1]);elf.writeUInt16LE(62,18);fs.writeFileSync(full,elf,{mode:0o755});fs.chmodSync(full,0o755);fs.mkdirSync(path.join(folder,'native-licenses'));
 const files=[{file,role:'command-worker',bytes:64,sha256:await A.digest(full)}];for(const name of ['LICENSE.TXT','THIRD-PARTY-NOTICES.TXT']){const rel='native-licenses/'+name;fs.writeFileSync(path.join(folder,rel),'notice');files.push({file:rel,role:'license',bytes:6,sha256:await A.digest(path.join(folder,rel))});}
 const manifest={schema:'inferint.native-artifacts/1',target:A.target('linux'),files};assert.equal((await A.verify(folder,manifest,A.target('linux'))).verified,true);
 await assert.rejects(A.verify(folder,{...manifest,schema:'inferint.native-artifacts/2'},A.target('linux')),/supervisor/);
 const supervisorFile='app.asar.unpacked/src/native/InferintSupervisor';fs.copyFileSync(full,path.join(folder,supervisorFile));fs.chmodSync(path.join(folder,supervisorFile),0o755);const modern={...manifest,schema:'inferint.native-artifacts/2',files:[...files,{file:supervisorFile,role:'lifecycle-supervisor',bytes:64,sha256:await A.digest(full)}]};assert.equal((await A.verify(folder,modern,A.target('linux'))).lifecycleSupervisor,true);
 const v3={...modern,schema:'inferint.native-artifacts/3'};
 await assert.rejects(A.verify(folder,v3,A.target('linux')),/desktop-helper/);
 const desktopFile='app.asar.unpacked/src/native/InferintDesktop';
 fs.copyFileSync(full,path.join(folder,desktopFile));fs.chmodSync(path.join(folder,desktopFile),0o755);
 const helper={...files[0],file:desktopFile,role:'desktop-helper'};
 v3.files=[...modern.files,helper];
 assert.equal((await A.verify(folder,v3,A.target('linux'))).verified,true);
 await assert.rejects(A.verify(folder,{...modern,files:v3.files},A.target('linux')),/Invalid native artifact/);
 await assert.rejects(A.verify(folder,{...v3,files:[...modern.files,{...helper,file:'helper'}]},A.target('linux')),/helper path/);
 fs.appendFileSync(path.join(folder,desktopFile),'changed');
 await assert.rejects(A.verify(folder,v3,A.target('linux')),/integrity/);
 await assert.rejects(A.verify(folder,manifest,A.target('win32')),/target/);await assert.rejects(A.verify(folder,{...manifest,files:files.slice(0,2)},A.target('linux')),/license/);
 fs.appendFileSync(full,'modified');await assert.rejects(A.verify(folder,manifest,A.target('linux')),/integrity/);fs.writeFileSync(full,elf);elf.writeUInt16LE(183,18);fs.writeFileSync(full,elf);manifest.files[0].sha256=await A.digest(full);await assert.rejects(A.verify(folder,manifest,A.target('linux')),/architecture/);
 for(const name of ['../worker','/tmp/worker','a/../b','C:/worker','a\\b'])assert.throws(()=>A.relative(name),/path/);
});
test('Linux installed profile is writable XDG data; explicit and existing portable profiles remain usable',t=>{
 const folder=temporary(t),compat=require('../src/brand-compat.cjs'),executable=path.join(folder,'opt','inferint'),home=path.join(folder,'home'),env={XDG_DATA_HOME:path.join(folder,'xdg')},options={platform:'linux',home,env};fs.mkdirSync(path.dirname(executable));
 assert.equal(compat.dataHome(executable,null,options),path.join(env.XDG_DATA_HOME,'inferint'));assert.equal(compat.dataHome(executable,null,{...options,env:{XDG_DATA_HOME:'relative'}}),path.join(home,'.local/share/inferint'));assert.equal(compat.dataHome(executable,'selected',options),'selected');
 const portable=path.join(folder,'opt/inferint-data');fs.mkdirSync(portable);assert.equal(compat.dataHome(executable,null,options),portable);assert.equal(compat.dataHome(executable,null,{...options,profile:'inferint-core-preview'}),path.join(env.XDG_DATA_HOME,'inferint-core-preview'));
});
test('Linux launcher rejects incomplete packages before profile creation',()=>{
 const source=fs.readFileSync(path.join(root,'resources/linux/launch-inferint.sh'),'utf8');assert.match(source,/resources\/app\.asar/);assert.match(source,/\[ ! -x "\$WORKER" \]/);assert.equal(source.split('\n').filter(line=>!line.startsWith('#')).join('\n').includes('--no-sandbox'),false);
});
test('staged model inventories reject absent assets, duplicate names and traversal',()=>{
 const {validateInventory}=require('../scripts/release/linux-models.cjs');
 const pin={file:'vision/bundle.json',bytes:1,sha256:'a'.repeat(64)};
 assert.throws(()=>validateInventory([]),/Missing required/);
 assert.throws(()=>validateInventory([pin,pin]),/Invalid model inventory/);
 for(const file of ['vision/../outside','/tmp/asset','speech//model','speech/dir\\model'])
  assert.throws(()=>validateInventory([{...pin,file}]),/Invalid model inventory/);
});
