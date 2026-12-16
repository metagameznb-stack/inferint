'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const spec=require('../src/memory/qwen-model.json'),{artifact}=require('../src/memory/embedding-provider.cjs');
const root=path.resolve(__dirname,'..'),option=(name,fallback)=>{const i=process.argv.indexOf(name);return i<0?fallback:path.resolve(process.argv[i+1]||'');};
async function ensureModel(model,linux){
 try{const current=await artifact(model);if(current.sha256===spec.modelSha256&&current.bytes===spec.modelBytes)return;}catch{}
 if(!linux)throw Error('Qwen model does not match the pinned publisher Q8 artifact');
 console.error('Downloading pinned '+spec.name+' from the pinned publisher revision...');
 const response=await fetch(spec.modelUrl,{redirect:'follow',signal:AbortSignal.timeout(1800000)});
 if(!response.ok)throw Error('Model download HTTP '+response.status);
 const partial=model+'.part',handle=await fs.open(partial,'w'),hash=crypto.createHash('sha256');let bytes=0;
 try{for await(const chunk of response.body){await handle.write(chunk);hash.update(chunk);bytes+=chunk.length;}}finally{await handle.close();}
 const sha256=hash.digest('hex');
 if(sha256!==spec.modelSha256||bytes!==spec.modelBytes){await fs.rm(partial,{force:true});throw Error('Downloaded model integrity mismatch');}
 await fs.rm(model,{force:true});await fs.rename(partial,model);
 console.error('Model downloaded and hash-verified: '+bytes+' bytes, '+sha256.slice(0,16)+'...');
}
(async()=>{
 const linux=process.platform==='linux';
 const model=option('--model',linux?path.join(root,'.cache/qwen-memory/model/Qwen3-Embedding-0.6B-Q8_0.gguf'):path.join(root,'.cache/embedding-benchmark/challengers/qwen/Qwen3-Embedding-0.6B-Q8_0.gguf')),cpu=option('--cpu-runtime',linux?path.join(root,'.cache/vision/native/cpu'):path.join(root,'.cache/embedding-benchmark/llama-cpu-min')),target=path.join(root,'.cache/qwen-memory/bundle');
 await fs.mkdir(path.dirname(model),{recursive:true});
 await ensureModel(model,linux);
 if((await artifact(model)).sha256!==spec.modelSha256)throw Error('Qwen model does not match the pinned publisher Q8 artifact');
 const cpuFiles=linux?spec.linuxCpuFiles:spec.cpuFiles;
 for(const entry of cpuFiles)if((await artifact(path.join(cpu,entry.name))).sha256!==entry.sha256)throw Error('CPU runtime hash mismatch: '+entry.name);
 await fs.mkdir(path.join(target,'cpu'),{recursive:true});
 async function copy(source,destination){try{if((await fs.stat(destination)).size===(await fs.stat(source)).size&&(await artifact(destination)).sha256===(await artifact(source)).sha256)return;}catch{}await fs.copyFile(source,destination);}
 await copy(model,path.join(target,spec.modelFile));for(const entry of cpuFiles)await copy(path.join(cpu,entry.name),path.join(target,'cpu',entry.name));
 const notices=path.join(target,'notices');await fs.mkdir(notices,{recursive:true});
 for(const name of ['Qwen-model-card.md','Apache-2.0.txt','llama.cpp-LICENSE.txt'])await fs.copyFile(path.join(root,'resources/embeddings/qwen/notices',name),path.join(notices,name));
 let gpu=option('--gpu-runtime',null);
 if(linux){if(gpu)throw Error('GPU embeddings staging is Windows-qualified only');}
 else{
  if(!gpu){try{gpu=JSON.parse(await fs.readFile(path.join(root,'.cache/embedding-benchmark/challengers/qwen-q8-result.json'),'utf8')).qualityArguments[0];}catch{}}
  if(gpu){const directory=path.dirname(gpu);for(const entry of spec.gpuFiles)if((await artifact(path.join(directory,entry.name))).sha256!==entry.sha256)throw Error('GPU runtime hash mismatch: '+entry.name);await fs.writeFile(path.join(root,'.cache/qwen-memory/dev-settings.json'),JSON.stringify({gpuExecutable:gpu},null,2));}
 }
 console.log(JSON.stringify({prepared:true,platform:process.platform,model:spec.name,bundle:target,cpuRuntimeBundled:true,gpuRuntimeBundled:false,gpuSourceConfigured:!!gpu,cpuFilesVerified:cpuFiles.length}));
})().catch(error=>{console.error(error.message);process.exitCode=1;});