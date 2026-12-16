'use strict';
// Development staging only. Downloads publisher-pinned assets into .cache/speech.
// Does not run installers, change PATH, enable capture, or start inference.
// Windows x64 and Linux x64 stage the identical model assets (Kokoro, Nemotron,
// Silero, Magpie) and exact-version native runtimes per platform pin.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const ROOT=path.resolve(__dirname,'../.cache/speech');
const WINDOWS=process.platform==='win32'&&process.arch==='x64',LINUX=process.platform==='linux'&&process.arch==='x64';
if(!WINDOWS&&!LINUX)throw Error('Speech staging supports Windows x64 and Linux x64 only');
const ASSETS=WINDOWS?[
 {name:'nemo-cpu',file:'nemo-speech-0.3.0-windows-x86_64-cpu.zip',url:'https://github.com/NVIDIA/NeMo-Speech.cpp/releases/download/v0.3.0/nemo-speech-0.3.0-windows-x86_64-cpu.zip',bytes:8694509,sha256:'4ed9740e361e4653f56c3dce7d1e81883a1c8b831c1bd7d01567fff1130b5b05'},
 {name:'nemo-cuda',file:'nemo-speech-0.3.0-windows-x86_64-cuda.zip',url:'https://github.com/NVIDIA/NeMo-Speech.cpp/releases/download/v0.3.0/nemo-speech-0.3.0-windows-x86_64-cuda.zip',bytes:508625181,sha256:'d0d32ae1bf6ee0534767a47b2aa0e9e2ff6fe39643465c0baae9301d04f6ed42'},
 {name:'sherpa-cpu',file:'sherpa-onnx-v2.0.1-win-x64-shared-MD-Release.tar.bz2',url:'https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.1/sherpa-onnx-v2.0.1-win-x64-shared-MD-Release.tar.bz2',bytes:21921136,sha256:'ce987d5bfca42c74b54f7b3bbaaa8c1febe3c5cd0fea8f94be80ea30e72f1f61'},
 {name:'kokoro',file:'kokoro-int8-multi-lang-v1_0.tar.bz2',url:'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-multi-lang-v1_0.tar.bz2',bytes:132353410,sha256:'72c347230107ef8a31098ec4d468a605244beef5f1ed00db97efa13518800653'},
 {name:'nemotron-en',file:'nemotron-speech-streaming-en-0.6b.q8_0.gguf',url:'https://huggingface.co/nvidia/nemotron-speech-streaming-en-0.6b/resolve/ebe59e5a817142986528bbbee5dba8db7b38ed50/nemotron-speech-streaming-en-0.6b.q8_0.gguf',bytes:699872960,sha256:'d9a01898d2a611c8764e23a1c2f45e70bbd5a425dc4de93692ac951dd603812d'}
]:[
 {name:'nemo-cpu',file:'nemo-speech-0.3.0-linux-x86_64-cpu.tar.gz',url:'https://github.com/NVIDIA/NeMo-Speech.cpp/releases/download/v0.3.0/nemo-speech-0.3.0-linux-x86_64-cpu.tar.gz',bytes:9605101,sha256:'255f12b722ab15b2a38a51cf125d56e3fa97058b528f7e895b39d6a473deb06e'},
 {name:'sherpa-cpu',file:'sherpa-onnx-v2.0.1-linux-x64-shared-lib.tar.bz2',url:'https://github.com/k2-fsa/sherpa-onnx/releases/download/v2.0.1/sherpa-onnx-v2.0.1-linux-x64-shared-lib.tar.bz2',bytes:9710131,sha256:'532c45bbd41036d83cd70606797529aa8086c2053395a58967736c727625b120'},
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
 if(/\.(zip|bz2|tar\.gz|tgz)$/.test(asset.file)){
  const destination=path.join(ROOT,asset.name);await fs.mkdir(destination,{recursive:true});
  const tar=WINDOWS?'tar.exe':'tar';
  const list=spawnSync(tar,['-tf',target],{encoding:'utf8',windowsHide:true,maxBuffer:8*1024**2});if(list.status!==0)throw Error(list.stderr);
  for(const entry of list.stdout.split(/\r?\n/).filter(Boolean))if(/^[\\/]|^[a-z]:|(^|[\\/])\.\.([\\/]|$)/i.test(entry))throw Error('Unsafe archive path');
  const result=spawnSync(tar,['-xf',target,'-C',destination],{encoding:'utf8',windowsHide:true,maxBuffer:1024**2});if(result.status!==0)throw Error(result.stderr);
 }
 console.log('Verified '+asset.name);return asset;
}
async function main(){await fs.mkdir(ROOT,{recursive:true});const selected=process.argv.includes('--cpu-only')?ASSETS.filter(a=>a.name!=='nemo-cuda'):ASSETS;const result=await Promise.allSettled(selected.map(stage));for(const row of result)if(row.status==='rejected')throw row.reason;
 const vad=path.resolve(__dirname,'../resources/speech/silero-v6.2.0.gguf');if(await digest(vad)!=='7adbffd75f1de85b20a03c1c8960f2c43d8129995f0581b1c1804d50e39cb661')throw Error('Bundled VAD integrity mismatch');await fs.copyFile(vad,path.join(ROOT,'silero-v6.2.0.gguf'));
 const nemo=WINDOWS?path.join(ROOT,'nemo-cpu/nemo-speech-0.3.0-windows-x86_64-cpu/bin/nemo-speech.exe'):path.join(ROOT,'nemo-cpu/nemo-speech-0.3.0-linux-x86_64-cpu/bin/nemo-speech');
 const pull=spawnSync(nemo,['pull','magpie'],{cwd:ROOT,env:{...process.env,NEMO_SPEECH_MODEL_DIR:path.join(ROOT,'magpie-models')},windowsHide:true,stdio:'inherit',timeout:1200000});if(pull.status!==0)throw Error('Pinned Magpie model staging failed');
 await fs.writeFile(path.join(ROOT,'staged-assets.json'),JSON.stringify({schema:1,platform:process.platform,arch:process.arch,assets:selected},null,2));}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={ASSETS,digest};