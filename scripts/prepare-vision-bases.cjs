'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{digest}=require('./prepare-vision.cjs');
async function main(){for(const p of require('../resources/vision/base-candidates.json').profiles.filter(p=>p.repo)){
 const directory=path.resolve(__dirname,'../.cache/vision/base-models',p.id),target=path.join(directory,p.model.file);await fs.mkdir(directory,{recursive:true});
 if((await fs.stat(target).catch(()=>null))?.size===p.model.bytes&&await digest(target)===p.model.sha256){console.log('Verified '+p.id);continue;}
 const response=await fetch('https://huggingface.co/'+p.repo+'/resolve/'+p.revision+'/'+p.model.file,{signal:AbortSignal.timeout(1200000)});if(!response.ok)throw Error('Model HTTP '+response.status);
 const partial=target+'.part',handle=await fs.open(partial,'w');let bytes=0;try{for await(const chunk of response.body){bytes+=chunk.length;if(bytes>p.model.bytes)throw Error('Model exceeds pinned size');await handle.write(chunk);}}finally{await handle.close();}
 if(bytes!==p.model.bytes||await digest(partial)!==p.model.sha256)throw Error('Model integrity mismatch');await fs.rename(partial,target);console.log('Verified '+p.id);
}}
main().catch(error=>{console.error(error);process.exitCode=1;});
