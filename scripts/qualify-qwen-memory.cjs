'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {QwenServer}=require('../src/memory/qwen-server.cjs'),{LlamaEmbeddingProvider}=require('../src/memory/embedding-provider.cjs');
const root=path.resolve(process.argv[2]||'docs/qualification-qwen-memory/native'),project=path.resolve(__dirname,'..'),key=crypto.randomBytes(32);
const encrypt=text=>{const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);return Buffer.concat([iv,cipher.update(text,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64');};
const decrypt=text=>{const b=Buffer.from(text,'base64'),cipher=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));cipher.setAuthTag(b.subarray(-16));return Buffer.concat([cipher.update(b.subarray(12,-16)),cipher.final()]).toString('utf8');};
(async()=>{
 await fs.mkdir(root);let busy=false,pauses=0;
 const server=new QwenServer({root:path.join(root,'settings'),bundleRoot:path.join(project,'.cache/qwen-memory/bundle'),devSettings:path.join(project,'.cache/qwen-memory/dev-settings.json'),encrypt,decrypt,authorize:async()=>{},isBusy:()=>busy,pauseBackground:async()=>{pauses++;}});
 try{
  const modes=[];
  for(const mode of ['gpu','cpu']){
   const launched=await server.start(mode),pid=server.child.pid,profile=await LlamaEmbeddingProvider.probe(launched.input);
   assert.equal(profile.dimension,1024);assert.equal(profile.pooling,'last');
   const provider=new LlamaEmbeddingProvider(profile),text='The project deadline moved to Friday. This note records the revised delivery date.';
   const started=performance.now(),q=await provider.query('Find the decision about the project deadline.'),parts=await provider.segments({start:0,end:text.length,text});
   assert.equal(q.length,1024);assert.ok(parts.length&&parts.every(p=>p.vector.length===1024));
   server.profileId=profile.id;busy=true;await server.chatActivity(true);
   if(mode==='gpu'){assert.equal(pauses,1);await assert.rejects(server.assertBuildAllowed(profile.id),/chat is active/);}else await server.assertBuildAllowed(profile.id);
   busy=false;await server.chatActivity(false);
   assert.equal(JSON.stringify(await server.status()).includes(launched.input.key),false);
   await server.stop();assert.equal((await server.status()).running,false);
   let alive=true;try{process.kill(pid,0);}catch{alive=false;}assert.equal(alive,false);
   modes.push({mode,dimension:profile.dimension,pooling:profile.pooling,modelSha256:profile.modelArtifact.sha256,queryAndSourceMs:Math.round(performance.now()-started),ownedProcessStopped:true});
   console.log(mode+' lifecycle and provider passed');
  }
  const result={passed:true,realQwen:true,actualExistingProvider:true,modes,chatPriorityPausesIndexing:true,keyNotInStatus:true,scope:'Native owned Qwen lifecycle/provider qualification; fresh public test data only, not an installed profile'};
  await fs.writeFile(path.join(root,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
 }finally{await server.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
