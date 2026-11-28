'use strict';
// Offline ZIP64 distribution of the exact qualified directory, without rebuilding.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{pipeline}=require('node:stream/promises');
const {ZipFile}=require('yazl'),yauzl=require('yauzl');
const root=path.resolve(__dirname,'..'),version=require('../package.json').version,dist=path.join(root,'dist-'+version),source=path.join(dist,'win-unpacked'),qualification=path.join(root,'docs/qualification-'+version);
const hashStream=async stream=>{const h=crypto.createHash('sha256');for await(const chunk of stream)h.update(chunk);return h.digest('hex');};
const hash=file=>hashStream(fs.createReadStream(file));
async function main(){
 const acceptance=JSON.parse(fs.readFileSync(path.join(qualification,'release-acceptance.json')));
 if(!acceptance.passed||acceptance.version!==version||await hash(path.join(source,'resources/app.asar'))!==acceptance.archiveSha256)throw Error('Qualify this exact archive before distribution');
 const files=[];function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isSymbolicLink())throw Error('Release links require review');if(entry.isDirectory())walk(file);else if(entry.isFile())files.push({file,name:path.relative(source,file).split(path.sep).join('/'),bytes:fs.statSync(file).size});}}
 walk(source);for(const file of files)file.sha256=await hash(file.file);
 const artifact=path.join(dist,'Inferint-'+version+'-win-x64.zip'),zip=new ZipFile();
 const written=pipeline(zip.outputStream,fs.createWriteStream(artifact,{flags:'wx'}));
 for(const file of files)zip.addFile(file.file,file.name,{compressionLevel:1});zip.end({forceZip64Format:true});await written;
 const expected=new Map(files.map(f=>[f.name,f])),seen=new Set();
 await new Promise((resolve,reject)=>yauzl.open(artifact,{lazyEntries:true},(error,archive)=>{if(error)return reject(error);const fail=error=>{archive.close();reject(error);};archive.on('error',fail);archive.on('end',resolve);archive.on('entry',entry=>{const file=expected.get(entry.fileName);if(!file||seen.has(entry.fileName)||entry.uncompressedSize!==file.bytes)return fail(Error('ZIP inventory mismatch'));
  archive.openReadStream(entry,(error,stream)=>{if(error)return fail(error);hashStream(stream).then(digest=>{if(digest!==file.sha256)throw Error('ZIP content mismatch: '+entry.fileName);seen.add(entry.fileName);archive.readEntry();}).catch(fail);});});archive.readEntry();}));
 if(seen.size!==files.length)throw Error('ZIP is incomplete');
 const report={version,passed:true,format:'ZIP64',artifact,bytes:fs.statSync(artifact).size,sha256:await hash(artifact),archiveSha256:acceptance.archiveSha256,files:files.length,allEntryHashesVerified:true,configuredUserDataIncluded:false};
 fs.writeFileSync(artifact+'.sha256',report.sha256+'  '+path.basename(artifact)+'\n');fs.writeFileSync(path.join(qualification,'distribution.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
