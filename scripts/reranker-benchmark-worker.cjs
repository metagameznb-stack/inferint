'use strict';
const path=require('node:path'),http=require('node:http');
const ort=require(path.resolve(__dirname,'../.cache/embedding-benchmark/node-cpu/node_modules/onnxruntime-node'));
(async()=>{
 const started=performance.now(),session=await ort.InferenceSession.create(process.argv[2],{executionProviders:['cpu'],intraOpNumThreads:4,interOpNumThreads:1,graphOptimizationLevel:'all'});
 const server=http.createServer((req,res)=>{let raw='';req.on('data',chunk=>raw+=chunk);req.on('end',async()=>{try{
  const body=JSON.parse(raw),pairs=body.pairs,batch=pairs.length,width=Math.max(...pairs.map(p=>p.ids.length));
  if(!batch||width>512||pairs.some(p=>p.ids.length!==p.types.length))throw Error('Invalid input shape');
  const ids=new BigInt64Array(batch*width),mask=new BigInt64Array(batch*width),types=new BigInt64Array(batch*width);
  ids.fill(BigInt(body.padId||0));
  pairs.forEach((p,b)=>p.ids.forEach((id,t)=>{ids[b*width+t]=BigInt(id);mask[b*width+t]=1n;types[b*width+t]=BigInt(p.types[t]);}));
  const feeds={};for(const name of session.inputNames){const data={input_ids:ids,attention_mask:mask,token_type_ids:types}[name];if(!data)throw Error('Unexpected input '+name);feeds[name]=new ort.Tensor('int64',data,[batch,width]);}
  const outputs=await session.run(feeds),logits=outputs.logits||Object.values(outputs).find(t=>t.dims.length===2&&t.dims[1]===1);
  if(!logits||logits.data.length!==batch)throw Error('Expected one classifier score per pair');const scores=Array.from(logits.data,Number);if(scores.some(s=>!Number.isFinite(s)))throw Error('Non-finite score');
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({scores}));
 }catch(error){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));}});});
 server.listen(0,'127.0.0.1',()=>process.stdout.write(JSON.stringify({port:server.address().port,loadMs:performance.now()-started,inputs:session.inputNames,outputs:session.outputNames})+'\n'));
})().catch(error=>{process.stderr.write(error.stack);process.exit(1);});
