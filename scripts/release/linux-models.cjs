'use strict';
// Staged, local-only candidate. Never resolve unpinned network assets here.
const fs=require('node:fs/promises'),path=require('node:path'),{execFileSync}=require('node:child_process');
const {artifact}=require('../../src/memory/embedding-provider.cjs');
const {bundle}=require('../prepare-app-release.cjs');
const spec=require('../../src/memory/qwen-model.json');
const root=path.resolve(__dirname,'../..');
async function verify(file,pin){
 const actual=await artifact(file);
 if(actual.sha256!==pin.sha256||actual.bytes!==pin.bytes)throw Error('Model resource mismatch: '+file);
}
async function prepare(stage,{vulkan=false}={}){
 const extraResources=[],inventory=[];
 for(const kind of ['speech','vision'])await bundle(kind,{stage,extraResources,inventory,platform:'linux'});
 const rows=new Map(inventory.map(p=>[p.bundle+'/'+p.file,p]));
 async function add(from,to,pin){
  if(pin)await verify(from,pin);
  if(extraResources.some(x=>x.to===to))throw Error('Duplicate resource '+to);
  extraResources.push({from,to});
 }
 // NeMo's bin/ depends on the sibling lib/ tree. Materialize SONAME aliases
 // only from the pinned archive, never from arbitrary links in the source tree.
 const name='nemo-speech-0.3.0-linux-x86_64-cpu',archive=path.join(root,'.cache/speech',name+'.tar.gz');
 await verify(archive,{bytes:9605101,sha256:'255f12b722ab15b2a38a51cf125d56e3fa97058b528f7e895b39d6a473deb06e'});
 execFileSync('/usr/bin/tar',['-xzf',archive,'-C',stage,'--no-same-owner',name+'/lib']);
 const lib=path.join(stage,name,'lib');
 const speechFile=path.join(stage,'speech-bundle.json');
 const speech=JSON.parse(await fs.readFile(speechFile,'utf8'));
 const libraryRoot='./data/nemo-cpu/'+name+'/lib';
 if(speech.runtimes.cpu.directory!=='./data/nemo-cpu/'+name+'/bin')throw Error('Unexpected NeMo runtime layout');
 speech.runtimes.cpu.libraryDirectory=libraryRoot;
 for(const file of await fs.readdir(lib)){
  if(!/\.so(?:\.\d+)*$/.test(file))continue;
  const source=await fs.realpath(path.join(lib,file));
  if(path.dirname(source)!==lib)throw Error('Unexpected library alias');
  const {sha256,bytes}=await artifact(source);
  speech.runtimes.cpu.pins.push({path:libraryRoot+'/'+file,sha256,bytes});
  await add(source,'speech/data/nemo-cpu/'+name+'/lib/'+file);
 }
 await fs.writeFile(speechFile,JSON.stringify(speech,null,2));
 const qwen=path.join(root,'.cache/qwen-memory/bundle'),prefix='embeddings/qwen3/';
 await add(path.join(qwen,spec.modelFile),prefix+spec.modelFile,{bytes:spec.modelBytes,sha256:spec.modelSha256});
 for(const pin of spec.linuxCpuFiles)await add(path.join(qwen,'cpu',pin.name),prefix+'cpu/'+pin.name,pin);
 if(vulkan)for(const pin of spec.linuxGpuFiles)await add(path.join(qwen,'gpu',pin.name),prefix+'gpu/'+pin.name,pin);
 for(const notice of ['Apache-2.0.txt','Qwen-model-card.md','llama.cpp-LICENSE.txt'])await add(path.join(qwen,'notices',notice),prefix+'notices/'+notice);
 const files=[];
 for(const {from,to} of extraResources){
  const {sha256,bytes}=rows.get(to)||await artifact(from);
  files.push({file:to,sha256,bytes});
 }
 return {extraResources,files};
}
function validateInventory(files){
 if(!Array.isArray(files))throw Error('Missing model inventory');
 const index=new Map();
 for(const pin of files){
  if(typeof pin?.file!=='string'||!/^(speech|vision|embeddings\/qwen3)\//.test(pin.file)||
     pin.file.split('/').some(part=>!part||part==='.'||part==='..'||part.includes('\\'))||
     !Number.isSafeInteger(pin.bytes)||pin.bytes<1||!/^[a-f0-9]{64}$/.test(pin.sha256)||index.has(pin.file))throw Error('Invalid model inventory entry');
  index.set(pin.file,pin);
 }
 for(const file of ['speech/bundle.json','vision/bundle.json','speech/native/InferintSpeechSupervisor',
   'speech/native/InferintMagpie','speech/native/InferintSpeech','vision/native/InferintVisionSupervisor',
   'vision/runtime/cpu/llama-server','embeddings/qwen3/notices/Apache-2.0.txt','embeddings/qwen3/notices/Qwen-model-card.md','embeddings/qwen3/notices/llama.cpp-LICENSE.txt']){
  if(!index.has(file))throw Error('Missing required model resource: '+file);
 }
 for(const pin of [{name:spec.modelFile,sha256:spec.modelSha256,bytes:spec.modelBytes},...spec.linuxCpuFiles.map(p=>({...p,name:'cpu/'+p.name}))]){
  const row=index.get('embeddings/qwen3/'+pin.name);
  if(!row||row.bytes!==pin.bytes||row.sha256!==pin.sha256)throw Error('Unverified embedding resource: '+pin.name);
 }
 for(const [file,row] of index){
  if(!file.startsWith('embeddings/qwen3/gpu/'))continue;
  const pin=spec.linuxGpuFiles.find(p=>'embeddings/qwen3/gpu/'+p.name===file);
  if(!pin||pin.sha256!==row.sha256||pin.bytes!==row.bytes)throw Error('Unverified GPU runtime');
 }
 return index;
}
async function check(resources,files){
 const index=validateInventory(files);
 for(const pin of files){
  const file=path.resolve(resources,pin.file);
  if(!file.startsWith(path.resolve(resources)+path.sep))throw Error('Invalid resource destination');
  await verify(file,pin);
  if(/\/native\/Inferint\w+$|\/(llama-server|nemo-speech)$/.test(pin.file))await fs.access(file,fs.constants.X_OK);
 }
 for(const kind of ['speech','vision']){
  const file=path.join(resources,kind,'bundle.json'),raw=JSON.parse(await fs.readFile(file,'utf8'));
  if(raw.relativePaths!==true||raw.target?.platform!=='linux'||raw.target.arch!=='x64')throw Error('Invalid packaged model target');
  const bundle=require('../../src/native/bundle.cjs').resolveBundle(raw,file);
  function checkPins(value){
   if(!value||typeof value!=='object')return;
   if(typeof value.path==='string'&&value.sha256){
    const row=index.get(path.relative(resources,value.path).split(path.sep).join('/'));
    if(!row||row.sha256!==value.sha256||row.bytes!==value.bytes)throw Error('Unverified bundle reference: '+value.path);
   }
   for(const child of Object.values(value))checkPins(child);
  }
  checkPins(bundle);
 }
}
module.exports={prepare,check,validateInventory};
