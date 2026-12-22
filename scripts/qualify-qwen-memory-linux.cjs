'use strict';
// M6a Linux qualification: owned Qwen embeddings CPU lifecycle + provider identity.
// Same pinned model, same pinned engine build (b11960 / 8642541b2), same provider code as Windows.
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {QwenServer}=require('../src/memory/qwen-server.cjs'),{LlamaEmbeddingProvider,request}=require('../src/memory/embedding-provider.cjs');
const spec=require('../src/memory/qwen-model.json');
const root=path.resolve(process.argv[2]||'resources/parity/linux-memory-m6a-2026-12-16'),project=path.resolve(__dirname,'..'),key=crypto.randomBytes(32);
const bundleRoot=path.resolve(process.argv[3]||path.join(project,'.cache/qwen-memory/bundle'));
const encrypt=text=>{const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);return Buffer.concat([iv,cipher.update(text,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64');};
const decrypt=text=>{const b=Buffer.from(text,'base64'),cipher=crypto.createDecipheriv('aes-256-gcm',key,b.subarray(0,12));cipher.setAuthTag(b.subarray(-16));return Buffer.concat([cipher.update(b.subarray(12,-16)),cipher.final()]).toString('utf8');};
(async()=>{
 await fsp.mkdir(root,{recursive:true});
 const settingsRoot=fs.mkdtempSync(path.join(os.tmpdir(),'inferint-m6a-settings-'));
 const server=new QwenServer({root:settingsRoot,bundleRoot,encrypt,decrypt,authorize:async()=>{},isBusy:()=>false,pauseBackground:async()=>{}});
 try{
  const started=performance.now();
  const launched=await server.start('cpu');
  const startupMs=Math.round(performance.now()-started);
  const owner=await require('../src/optimization/linux-identity.cjs').inspectListener(new (require('../src/platform.cjs').PlatformAdapter)(),Number(new URL(launched.input.endpoint).port));
  assert.equal(owner.pid,server.child.pid);
  assert.equal(owner.executable,path.join(bundleRoot,'cpu','llama-server'));
  const profile=await LlamaEmbeddingProvider.probe(launched.input);
  assert.equal(profile.dimension,1024);
  assert.equal(profile.pooling,'last');
  assert.equal(profile.modelArtifact.sha256,spec.modelSha256,'model pin differs from the Windows-pinned artifact');
  assert.equal(launched.artifacts.runtime.path,path.join(bundleRoot,'cpu','llama-server'));
  const props=await request(launched.input.endpoint,'/props',null,launched.input.key);
  assert.ok(/11960/.test(props.build_info||''),'unexpected engine build: '+props.build_info);
  assert.ok(/8642541b2/.test(props.build_info||''),'engine commit differs from the pinned b11960 / 8642541b2: '+props.build_info);
  assert.equal(props.model_path,launched.input.modelPath);
  const provider=new LlamaEmbeddingProvider(profile);
  const text='The project deadline moved to Friday. This note records the revised delivery date.';
  const t2=performance.now();
  const q=await provider.query('Find the decision about the project deadline.');
  const parts=await provider.segments({start:0,end:text.length,text});
  const queryMs=Math.round(performance.now()-t2);
  assert.equal(q.length,1024);
  assert.ok(parts.length&&parts.every(p=>p.vector.length===1024));
  await server.assertBuildAllowed(profile.id);
  assert.equal(JSON.stringify(await server.status()).includes(launched.input.key),false,'API key leaked into status');
  const pid=server.child.pid;
  await server.stop();
  assert.equal((await server.status()).running,false);
  let alive=true;try{process.kill(pid,0);}catch{alive=false;}
  assert.equal(alive,false,'owned llama-server was not stopped');
  const result={passed:true,platform:'linux',mode:'cpu',dimension:profile.dimension,pooling:profile.pooling,modelSha256:profile.modelArtifact.sha256,engineParityPin:spec.runtimeBuild,runtimeBuildInfo:props.build_info,startupMs,queryAndSourceMs:queryMs,queryPreview:Array.from(q.slice(0,4)),ownedProcessStopped:true,scope:'Native owned Qwen CPU lifecycle/provider qualification on Linux; same pinned model and engine build as Windows; GPU CUDA lane stays Windows-qualified'};
  await fsp.writeFile(path.join(root,'result.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify(result));
 }finally{await server.close();fs.rmSync(settingsRoot,{recursive:true,force:true});}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});