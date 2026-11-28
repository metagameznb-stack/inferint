'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const asar=require(process.env.INFERINT_ASAR_MODULE||'@electron/asar'),root=path.resolve(__dirname,'..'),manifest=require('../package.json'),archive=path.resolve(process.argv[2]||path.join(root,'dist-'+manifest.version+'/win-unpacked/resources/app.asar'));
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex'),entries=[],mismatches=[];
function walk(directory){for(const entry of fs.readdirSync(directory,{withFileTypes:true})){const file=path.join(directory,entry.name);if(entry.isDirectory())walk(file);else{const relative=path.relative(root,file),bytes=fs.readFileSync(file);entries.push([relative,digest(bytes)]);try{if(digest(asar.extractFile(archive,relative))!==digest(bytes))mismatches.push(relative);}catch(e){mismatches.push(relative+': '+e.message);}}}}
walk(path.join(root,'src'));const sourceFiles=entries.length,implementationHash=digest(Buffer.from(JSON.stringify(entries.sort())));
walk(path.join(root,'schemas'));
try{const packaged=JSON.parse(asar.extractFile(archive,'package.json'));for(const key of ['name','version','main','dependencies'])if(JSON.stringify(packaged[key])!==JSON.stringify(manifest[key]))mismatches.push('package.json:'+key);}catch(e){mismatches.push('package.json: '+e.message);}
const result={version:manifest.version,passed:mismatches.length===0,files:sourceFiles,schemaFiles:entries.length-sourceFiles,implementationHash,sourceAndSchemaHash:digest(Buffer.from(JSON.stringify(entries.sort()))),archiveSha256:digest(fs.readFileSync(archive)),mismatches};console.log(JSON.stringify(result,null,2));if(!result.passed)process.exitCode=1;
