'use strict';
// Engineering-only assets. Does not enable a provider, decode private media or change a runner.
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const candidates=require('../resources/vision/candidates.json');
const root=path.resolve(__dirname,'../.cache/vision');
async function digest(file){const hash=crypto.createHash('sha256');for await(const chunk of require('node:fs').createReadStream(file))hash.update(chunk);return hash.digest('hex');}
async function stage(profile,item){const directory=path.join(root,'models',profile.id),file=path.join(directory,item.file);await fs.mkdir(directory,{recursive:true});try{if((await fs.stat(file)).size===item.bytes&&await digest(file)===item.sha256)return;}catch{}
 const url='https://huggingface.co/'+profile.repo+'/resolve/'+profile.revision+'/'+item.file,response=await fetch(url,{signal:AbortSignal.timeout(1200000)});if(!response.ok)throw Error(profile.id+' HTTP '+response.status);const partial=file+'.part',handle=await fs.open(partial,'w');let bytes=0;
 try{for await(const chunk of response.body){bytes+=chunk.length;if(bytes>item.bytes)throw Error('Vision asset exceeds pinned size');await handle.write(chunk);}}finally{await handle.close();}
 if(bytes!==item.bytes||await digest(partial)!==item.sha256)throw Error('Vision asset integrity mismatch: '+item.file);await fs.rename(partial,file);console.log('Verified '+item.file);
}
async function stageLanguage(item){const directory=path.join(root,'ocr',item.directory),file=path.join(directory,'eng.traineddata');await fs.mkdir(directory,{recursive:true});try{if((await fs.stat(file)).size===item.bytes&&await digest(file)===item.sha256)return;}catch{}const response=await fetch('https://raw.githubusercontent.com/'+item.repo+'/'+item.revision+'/eng.traineddata',{signal:AbortSignal.timeout(120000)});if(!response.ok)throw Error('OCR data HTTP '+response.status);const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length!==item.bytes||crypto.createHash('sha256').update(bytes).digest('hex')!==item.sha256)throw Error('OCR data integrity mismatch');await fs.writeFile(file,bytes);}
async function main(){const languages=require('../resources/vision/ocr-english.json'),results=await Promise.allSettled([...candidates.profiles.filter(p=>process.argv.includes('--all-candidates')||p.defaultSecondary).flatMap(p=>[stage(p,p.model),stage(p,p.projector)]),...languages.artifacts.map(stageLanguage)]);for(const result of results)if(result.status==='rejected')throw result.reason;await fs.writeFile(path.join(root,'staged.json'),JSON.stringify(candidates,null,2));}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
module.exports={digest};
