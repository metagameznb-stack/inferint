'use strict';
// M4 acceptance smoke: the real VisionWorker path on Linux —
// supervisor (stdin/stdout protocol) → llama-server b11960 (pinned Ubuntu
// tarball) → describe a trusted fixture image. CPU compute only.
const fs=require('node:fs'),path=require('node:path');
const REPO='/home/zaibatsu/.hermes/cache/scratch/inferint-linux/repo';
const {VisionWorker}=require(path.join(REPO,'src/vision/native.cjs'));
const bundle=JSON.parse(fs.readFileSync(path.join(REPO,'.cache/vision/bundle.json'),'utf8'));
const profileId=process.argv[2]||'smolvlm-500m-q8';
const profile=bundle.profiles.find(p=>p.id===profileId&&p.engine==='mtmd');
if(!profile)throw Error('profile not staged: '+profileId);
const worker=new VisionWorker({
  executable:bundle.runtime.executable,
  supervisor:bundle.supervisor.path,
  model:profile.model.path,
  projector:profile.projector.path,
  threads:profile.threads,context:profile.context,imageTokens:profile.imageTokens,
  compute:'cpu',
});
const png=fs.readFileSync(path.join(REPO,'.cache/vision/fixtures/screenshot.png'));
(async()=>{
  const started=performance.now();
  const info=await worker.start();
  const startupMs=performance.now()-started;
  const row={profile:profile.id,startupMs,pid:info.pid,supervisorPid:info.supervisorPid,compute:info.compute,items:[]};
  try{
    for(const fixture of ['screenshot','invoice','blank']){
      const image=fs.readFileSync(path.join(REPO,'.cache/vision/fixtures',fixture+'.png'));
      const question=fixture==='screenshot'?'What is the error code, and should the backup be deleted? Answer briefly.':fixture==='invoice'?'Read the invoice number and total. Output only those two values.':'Transcribe any visible text. If there is none, say NO TEXT.';
      const t0=performance.now();
      const result=await worker.describe(image,question);
      row.items.push({fixture,question,answer:result.text,firstTokenMs:result.firstTokenMs,wallMs:performance.now()-t0,finishReason:result.finishReason});
      console.log(fixture+': '+JSON.stringify(result.text));
    }
  }finally{worker.close();}
  const out=path.join(REPO,'resources/parity/linux-vision-m4-2026-12-16',profileId+'.json');
  fs.mkdirSync(path.dirname(out),{recursive:true});
  fs.writeFileSync(out,JSON.stringify(row,null,2));
  console.log('WROTE '+out);
})().catch(e=>{console.error('SMOKE FAIL: '+e.message);worker.close();process.exitCode=1;});