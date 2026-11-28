'use strict';
// Development staging only. Downloads publisher-pinned assets into .cache/speech.
// Does not run installers, change PATH, enable capture, or start inference.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const ROOT=path.resolve(__dirname,'../.cache/speech');
const ASSETS=[
 {name:'nemo-cpu',file:'nemo-speech-0.3.0-windows-x86_64-cpu.zip',url:'https://github.com/NVIDIA/NeMo-Speech.cpp/releases/download/v0.3.0/nemo-speech-0.3.0-windows-x86_64-cpu.zip',bytes:8694509,sha256:'4ed9740e361e4653f56c3dce7d1e81883a1c8b831c1bd7d01567fff1130b5b05'},
 {name:'nemo-cuda',file:'nemo-speech-0.3.0-windows-x86_64-cuda.zip',url:'https://github.com/NVIDIA/NeMo-Speech.cpp/releases/download/v0.3.0/nemo-speech-0.3.0-windows-x86_64-cuda.zip',bytes:508625181,sha256:'d0d32ae1bf6ee0534767a47b2aa0e9e2ff6fe39643465c0baae9301d04f6ed42'},
 {name:'sherpa-cpu',file:'sherpa-onnx-v2.0.1-win-x64-shared-MD-Release.tar.bz2',url:'https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.1/sherpa-onnx-v2.0.1-win-x64-shared-MD-Release.tar.bz2',bytes:21921136,sha256:'ce987d5bfca42c74b54f7b3bbaaa8c1febe3c5cd0fea8f94be80ea30e72f1f61'},
 {name:'kokoro',file:'kokoro-int8-multi-lang-v1_0.tar.bz2',url:'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-multi-lang-v1_0.tar.bz2',bytes:132353410,sha256:'72c347230107ef8a31098ec4d468a605244beef5f1ed00db97efa13518800653'},
 {name:'nemotron-en',file:'nemotron-speech-streaming-en-0.6b.q8_0.gguf',url:'https://huggingface.co/nvidia/nemotron-speech-streaming-en-0.6b/resolve/ebe59e5a817142986528bbbee5dba8db7b38ed50/nemotron-speech-streaming-en-0.6b.q8_0.gguf',bytes:699872960,sha256:'d9a01898d2a611c8764e23a1c2f45e70bbd5a425dc4de93692ac951dd603812d'}
];
async function digest(file){const hash=crypto.createHash('sha256');for await(const chunk of require('node:fs').createReadStream(file))hash.update(chunk);return hash.digest('hex');}
async function stage(asset){
 const target=path.join(ROOT,asset.file);let valid=false;
 try{valid=(await fs.stat(target)).size===asset.bytes&&await digest(target)===asset.sha256;}catch{}
 if(!valid){
  console.log('Downloading '+asset.name+' ('+Math.round(asset.bytes/1024**2)+' MiB)');
  const response=await fetch(asset.url,{signal:AbortSignal.timeout(1200000)});if(!response.ok)throw Error(asset.name+' HTTP '+response.status);
  const temp=target+'.part',handle=await fs.open(temp,'w');let total=0;
  try{for await(const chunk of response.body){total+=chunk.length;if(total>asset.bytes)throw Error(asset.name+' exceeds pinned size');await handle.write(chunk);}}finally{await handle.close();}
  if(total!==asset.bytes||await digest(temp)!==asset.sha256)throw Error(asset.name+' integrity mismatch');await fs.rename(temp,target);
 }
 if(/\.(zip|bz2)$/.test(asset.file)){
  const destination=path.join(ROOT,asset.name);await fs.mkdir(destination,{recursive:true});
  const list=spawnSync('tar.exe',['-tf',target],{encoding:'utf8',windowsHide:true,maxBuffer:8*1024**2});if(list.status!==0)throw Error(list.stderr);
  for(const entry of list.stdout.split(/\r?\n/).filter(Boolean))if(/^[\\/]|^[a-z]:|(^|[\\/])\.\.([\\/]|$)/i.test(entry))throw Error('Unsafe archive path');
  const result=spawnSync('tar.exe',['-xf',target,'-C',destination],{encoding:'utf8',windowsHide:true,maxBuffer:1024**2});if(result.status!==0)throw Error(result.stderr);
 }
 console.log('Verified '+asset.name);return asset;
}
async function main(){if(process.platform!=='win32'||process.arch!=='x64')throw Error('This staging adapter targets Windows x64; Linux requires its own pinned native bundle');await fs.mkdir(ROOT,{recursive:true});const selected=process.argv.includes('--cpu-only')?ASSETS.filter(a=>a.name!=='nemo-cuda'):ASSETS;const result=await Promise.allSettled(selected.map(stage));for(const row of result)if(row.status==='rejected')throw row.reason;
 const vad=path.resolve(__dirname,'../resources/speech/silero-v6.2.0.gguf');if(await digest(vad)!=='7adbffd75f1de85b20a03c1c8960f2c43d8129995f0581b1c1804d50e39cb661')throw Error('Bundled VAD integrity mismatch');await fs.copyFile(vad,path.join(ROOT,'silero-v6.2.0.gguf'));
 const pull=spawnSync(path.join(ROOT,'nemo-cpu/nemo-speech-0.3.0-windows-x86_64-cpu/bin/nemo-speech.exe'),['pull','magpie'],{cwd:ROOT,env:{...process.env,NEMO_SPEECH_MODEL_DIR:path.join(ROOT,'magpie-models')},windowsHide:true,stdio:'inherit',timeout:1200000});if(pull.status!==0)throw Error('Pinned Magpie model staging failed');
 await fs.writeFile(path.join(ROOT,'staged-assets.json'),JSON.stringify({schema:1,assets:selected},null,2));}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={ASSETS,digest};
