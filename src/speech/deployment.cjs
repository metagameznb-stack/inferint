'use strict';
const path=require('node:path');

// The shared service consumes a platform bundle, never an OS-specific path.
function checkTarget(bundle,platform=process.platform,arch=process.arch){
 const target=bundle.target||{platform:'win32',arch:'x64'}; // Legacy source bundles were Windows x64 only.
 if(target.platform!==platform||target.arch!==arch)throw Error('Speech bundle targets '+target.platform+'/'+target.arch+'; native speech adapters for '+platform+'/'+arch+' must be staged separately');
}
function defaults(profiles){
 const stt=profiles.find(p=>p.modality==='stt'&&p.compute==='cpu');
 const tts=profiles.find(p=>p.modality==='tts'&&p.compute==='cpu'&&p.engine==='magpie')||profiles.find(p=>p.modality==='tts'&&p.compute==='cpu');
 if(!stt||!tts)throw Error('Speech needs CPU recognition and synthesis profiles for its default resource policy');
 return {stt:stt.id,tts:tts.id};
}
function asrExecutable(runtime,platform=process.platform){
 const name=runtime.asrExecutable||(platform==='win32'?'nemo-speech.exe':null);
 if(typeof name!=='string'||!name||/[\\/]/.test(name)||name==='.'||name==='..'||/[:\0]/.test(name))throw Error('Speech runtime needs a local ASR executable filename');
 return path.join(runtime.directory,name);
}
module.exports={checkTarget,defaults,asrExecutable};
