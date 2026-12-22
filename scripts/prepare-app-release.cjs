'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{artifact}=require('../src/memory/embedding-provider.cjs');
const root=path.resolve(__dirname,'..'),version=require('../package.json').version,stage=path.join(root,'.cache/release-'+version),extraResources=[],inventory=[];
const read=async file=>JSON.parse(await fs.readFile(file,'utf8'));
// The generated builder configuration replaces package.json's resource list.
// Carry validated starter files into both that list and its integrity inventory.
async function starters(){
 const pins=await require('./sprite-release.cjs').starterResources(root);
 for(const p of pins){
  extraResources.push({from:path.join(root,'resources',p.bundle,p.file),to:p.bundle+'/'+p.file});
  inventory.push(p);
 }
}
async function bundle(kind,{stage:output=stage,extraResources:resources=extraResources,inventory:pins=inventory,platform=process.platform}={}){const input=await read(path.join(root,'.cache',kind,'bundle.json')),mapping=new Map(),files=new Map();
 if((input.target?.platform||'win32')!==platform||(input.target?.arch||'x64')!=='x64')throw Error('Wrong staged target for '+kind);
 const map=(from,to)=>{from=path.resolve(from);if(mapping.has(from)&&mapping.get(from)!==to)throw Error('Conflicting bundle path');mapping.set(from,to);};
 const pin=(p,to)=>{map(p.path,to);const prior=files.get(to);if(prior&&prior.sha256!==p.sha256)throw Error('Resource filename collision');files.set(to,p);};
 if(kind==='vision'){
  input.profiles=input.profiles.filter(p=>p.engine==='ocr'||p.id==='gemma4-e2b-q4');if(!input.profiles.some(p=>p.id==='gemma4-e2b-q4'))throw Error('Stage the adopted Gemma model before packaging');
  for(const p of input.profiles){pin(p.model,'./models/'+p.id+'/'+path.basename(p.model.path));if(p.projector)pin(p.projector,'./models/'+p.id+'/'+path.basename(p.projector.path));}
  for(const p of Object.values(input.assets))pin(p,'./assets/'+path.basename(p.path));
  for(const [name,r]of Object.entries({cpu:input.runtime,cuda:input.cudaRuntime})){if(!r)continue;map(r.directory,'./runtime/'+name);for(const p of r.pins)pin(p,'./runtime/'+name+'/'+path.basename(p.path));}
  pin(input.supervisor,'./native/InferintVisionSupervisor'+(platform==='win32'?'.exe':''));pin(input.probe,'./fixtures/screenshot.png');
 }else{
  const speechRoot=path.join(root,'.cache/speech');
  const speechPath=from=>{const rel=path.relative(speechRoot,from);if(path.isAbsolute(rel)||rel.startsWith('..'))throw Error('Unexpected speech resource path');return './data/'+rel.split(path.sep).join('/');};
  for(const runtime of Object.values(input.runtimes)){map(runtime.directory,speechPath(runtime.directory));for(const p of runtime.pins)pin(p,speechPath(p.path));}
  for(const host of Object.values(input.hosts))pin(host,'./native/'+path.basename(host.path));
  for(const p of input.profiles){for(const model of p.modelPins)pin(model,speechPath(model.path));for(const key of ['model','codec','tokenizer','root','vadModel'])if(typeof p[key]==='string'&&path.isAbsolute(p[key]))map(p[key],speechPath(p[key]));}if(input.vad)pin(input.vad,speechPath(input.vad.path));
 }
 function rewrite(value){if(Array.isArray(value))return value.map(rewrite);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([key])=>key!=='stamp').map(([key,v])=>[key,rewrite(v)]));if(typeof value==='string'&&path.isAbsolute(value)){const mapped=mapping.get(path.resolve(value));if(!mapped)throw Error('Unmapped '+kind+' path '+value);return mapped;}return value;}
 for(const [to,p]of files){const current=await artifact(p.path);if(current.sha256!==p.sha256||current.bytes!==p.bytes)throw Error('Resource differs from qualified asset: '+p.path);resources.push({from:p.path,to:kind+'/'+to.slice(2)});pins.push({bundle:kind,file:to.slice(2),sha256:p.sha256,bytes:p.bytes});}
 const manifest={...rewrite(input),relativePaths:true};await fs.writeFile(path.join(output,kind+'-bundle.json'),JSON.stringify(manifest,null,2));resources.push({from:path.join(output,kind+'-bundle.json'),to:kind+'/bundle.json'});
}
async function main(){await fs.mkdir(stage,{recursive:true});await starters();await bundle('vision');await bundle('speech');const motionRoot=path.join(root,'.cache/motion'),motion=await require('../src/cowork/motion-assets.cjs').assets(motionRoot);for(const pin of motion.manifest.files){await motion.read(pin.file);extraResources.push({from:path.join(motionRoot,pin.file),to:'motion/'+pin.file});inventory.push({bundle:'motion',file:pin.file,sha256:pin.sha256,bytes:pin.bytes});}extraResources.push({from:path.join(motionRoot,'bundle.json'),to:'motion/bundle.json'});extraResources.push({from:'.cache/qwen-memory/bundle',to:'embeddings/qwen3'});await fs.writeFile(path.join(stage,'electron-builder.json'),JSON.stringify({...JSON.parse(await fs.readFile(path.join(root,'package.json'),'utf8')).build,extraResources},null,2));await fs.writeFile(path.join(stage,'resource-inventory.json'),JSON.stringify({schema:1,files:inventory,totalBytes:inventory.reduce((n,p)=>n+p.bytes,0)},null,2));console.log('Prepared relocatable release resources: '+inventory.length+' files, '+(inventory.reduce((n,p)=>n+p.bytes,0)/1024**3).toFixed(2)+' GiB');}
module.exports={bundle};
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=1;});
