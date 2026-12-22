'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const {resolveBundle}=require('../src/native/bundle.cjs');
const {KokoroWorker,NemoWorker}=require('../src/speech/native.cjs');
const {VisionWorker}=require('../src/vision/native.cjs');
const {asrExecutable}=require('../src/speech/deployment.cjs');
async function qualify(resources){
 const read=async file=>JSON.parse(await fs.readFile(file,'utf8'));
 const inventory=await read(path.join(resources,'model-inventory.json'));
 await require('./release/linux-models.cjs').check(resources,inventory);
 const load=async kind=>{
  const file=path.join(resources,kind,'bundle.json');
  return resolveBundle(await read(file),file);
 };
 const s=await load('speech'),v=await load('vision');
 const result={resources:inventory.length};
 const {SpeechService}=require('../src/speech/base-service.cjs');
 const service=new SpeechService({bundleFile:path.join(resources,'speech/bundle.json'),runtime:{db:{prepare:()=>({get:()=>undefined})}}});
 await service.loading;
 assert(service.bundle,service.error||'Speech service failed to load');
 for(const profile of service.profiles)await service.verify(profile);
 for(const p of s.profiles){
  const runtime=s.runtimes[p.runtime];
  let bytes=0;
  const worker=p.modality==='stt'
   ?new NemoWorker({...p,supervisor:s.hosts.supervisor.path,executable:asrExecutable(runtime)})
   :new KokoroWorker({...p,runtime:runtime.directory,worker:s.hosts[p.engine].path},{onAudio:row=>{bytes+=Buffer.from(row.data,'base64').length;}});
  try{
   await worker.start();
   if(p.modality==='tts'){
    bytes=0;
    const audio=await worker.synthesize('Local speech is ready.',{speaker:0});
    assert(bytes>0&&audio.samples>0);
    result[p.id]={samples:audio.samples,bytes};
   }else result[p.id]={booted:true};
   console.log(p.id,result[p.id]);
  }finally{worker.close();}
 }
 const p=v.profiles.find(p=>p.id==='gemma4-e2b-q4');
 const vision=new VisionWorker({supervisor:v.supervisor.path,executable:v.runtime.executable,model:p.model.path,projector:p.projector.path,compute:'cpu',threads:4});
 try{
  const answer=await vision.describe(await fs.readFile(v.probe.path),'What is the error code and what should the user not delete?');
  assert.match(answer.text,/E42/i);assert.match(answer.text,/backup/i);
  result.vision=answer.text;
 }finally{vision.close();}
 const output=await fs.mkdtemp(path.join(require('os').tmpdir(),'inferint-packaged-memory-'));
 require('node:child_process').execFileSync(process.execPath,[path.join(__dirname,'qualify-qwen-memory-linux.cjs'),output,path.join(resources,'embeddings/qwen3')],{stdio:'inherit',timeout:120000});
 result.memory=await read(path.join(output,'result.json'));
 return result;
}
if(require.main===module)qualify(path.resolve(process.argv[2])).then(result=>console.log(JSON.stringify(result,null,2)),error=>{console.error(error);process.exitCode=1;});
module.exports={qualify};
