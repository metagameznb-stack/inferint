'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {QwenServer}=require('../src/memory/qwen-server.cjs');
const {LlamaEmbeddingProvider}=require('../src/memory/embedding-provider.cjs');
const spec=require('../src/memory/qwen-model.json');
const passages=['The release deadline moved to Friday afternoon.','The backup failed with error E42.','The library opens at nine on Saturday.','The invoice total is twenty-five dollars.'];
const queries=['When is the release due?','What error stopped the backup?','When does the library open?','How much did the invoice cost?'];
const dot=(a,b)=>a.reduce((sum,x,i)=>sum+x*b[i],0);
async function compare(bundleRoot,executable,manifest=spec){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'inferint-vulkan-'));
 const secrets=new Map();
 const server=new QwenServer({root,bundleRoot,manifest,authorize:async()=>{},encrypt:value=>{secrets.set('test',value);return 'test';},decrypt:id=>secrets.get(id)});
 const results={};
 try{
  if(executable)await server.setGpu(executable);
  else assert.equal((await server.status()).gpuConfigured,true,'Bundled GPU executable unavailable');
  for(const mode of ['cpu','gpu']){
   const launch=await server.start(mode);
   if(mode==='gpu'){
    assert.equal(server.placement.layers,29);
    assert.equal(launch.input.runtimePath,executable||path.join(bundleRoot,'gpu','llama-server'));
   }
   const profile=await LlamaEmbeddingProvider.probe(launch.input);
   assert.equal(profile.dimension,1024);assert.equal(profile.pooling,'last');
   const provider=new LlamaEmbeddingProvider(profile),vectors=[];
   for(const text of passages)vectors.push((await provider.segments({start:0,end:text.length,text}))[0].vector);
   for(const query of queries)vectors.push(await provider.query(query));
   const winners=queries.map((_,i)=>passages.map((_,j)=>dot(vectors[passages.length+i],vectors[j]))).map(row=>row.indexOf(Math.max(...row)));
   assert.deepEqual(winners,[0,1,2,3]);
   results[mode]={vectors,winners,placement:server.placement};
   const child=server.child;
   await server.stop();assert(child.exitCode!==null||child.signalCode!==null);
  }
  const cosines=results.cpu.vectors.map((v,i)=>dot(v,results.gpu.vectors[i]));
  assert(cosines.every(x=>Number.isFinite(x)&&x>=0.999),'Embedding cosine below 0.999: '+cosines.join(','));
  return {platform:process.platform,engine:manifest.runtimeBuild,model:manifest.modelSha256,dimension:1024,pooling:'last',placement:results.gpu.placement,minimumCosine:Math.min(...cosines),vectors:cosines.length,correctTopResults:results.gpu.winners.length,stopped:true};
 }finally{await server.close();await fs.rm(root,{recursive:true,force:true});}
}
module.exports={compare};
if(require.main===module)compare(path.resolve(process.argv[2]||'.cache/qwen-memory/bundle'),process.argv[3]?path.resolve(process.argv[3]):null).then(result=>console.log(JSON.stringify(result,null,2)),error=>{console.error(error);process.exitCode=1;});
