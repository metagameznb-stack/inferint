"use strict";
// Offline rebuild into a new review directory. No downloads, upstream imports,
// module execution, environment changes or live inference-server calls occur.
const fs=require('node:fs'),path=require('node:path'),I=require('../src/runner-settings-import.cjs');
function rebuild({manifest,inputDirectory,outputDirectory}){
 const spec=JSON.parse(fs.readFileSync(manifest,'utf8'));
 if(spec.schema!=='inferint.upstream-catalog-manifest/1'||!Array.isArray(spec.catalogs)||spec.catalogs.length>64)throw Error('Invalid upstream catalog manifest');
 if(fs.existsSync(outputDirectory))throw Error('Choose a new review output directory');
 const prepared=[],outputs=new Set();
 for(const entry of spec.catalogs){
  if(!/^[a-zA-Z0-9._-]+$/.test(entry.input)||!/^[a-z0-9._-]+\.json$/.test(entry.output))throw Error('Catalog manifest paths must be filenames');
  if(outputs.has(entry.output))throw Error('Duplicate catalog output filename');outputs.add(entry.output);
  const file=path.join(inputDirectory,entry.input),stat=fs.statSync(file);if(!stat.isFile()||stat.size>4*1024**2)throw Error('Upstream input exceeds bounds');
  const value=I.importSettings(fs.readFileSync(file),entry.options);prepared.push({file:entry.output,value});
 }
 // Validate every input before creating output. Existing artifacts stay untouched.
 fs.mkdirSync(outputDirectory,{recursive:true});for(const p of prepared)fs.writeFileSync(path.join(outputDirectory,p.file),JSON.stringify(p.value,null,2)+'\n',{flag:'wx'});
 return prepared.map(p=>({file:p.file,settings:p.value.settings.length,unresolved:p.value.unresolved.length}));
}
if(require.main===module){try{const args={};for(let i=2;i<process.argv.length;i+=2){const key={'--manifest':'manifest','--input-dir':'inputDirectory','--output-dir':'outputDirectory'}[process.argv[i]];if(!key||!process.argv[i+1]||args[key])throw Error('Use --manifest --input-dir --output-dir');args[key]=process.argv[i+1];}if(Object.keys(args).length!==3)throw Error('Use --manifest --input-dir --output-dir');console.log(JSON.stringify(rebuild(args)));}catch(e){console.error(e.message);process.exitCode=1;}}
module.exports={rebuild};
