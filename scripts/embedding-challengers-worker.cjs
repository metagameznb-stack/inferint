'use strict';
const path=require('node:path'),http=require('node:http');
const ort=require(path.resolve(__dirname,'../.cache/embedding-benchmark/node-cpu/node_modules/onnxruntime-node'));
(async()=>{
 const at=performance.now(),session=await ort.InferenceSession.create(process.argv[2],{executionProviders:['cpu'],intraOpNumThreads:4,interOpNumThreads:1,graphOptimizationLevel:'all'});
 const server=http.createServer((req,res)=>{let raw='';req.on('data',part=>raw+=part);req.on('end',async()=>{try{
  const body=JSON.parse(raw),inputs=body.input,batch=inputs.length,width=Math.max(...inputs.map(ids=>ids.length));if(!batch||width>8192)throw Error('Invalid input shape');
  const ids=new BigInt64Array(batch*width),mask=new BigInt64Array(batch*width),types=new BigInt64Array(batch*width);ids.fill(BigInt(body.padId||0));
  inputs.forEach((tokens,b)=>tokens.forEach((token,t)=>{ids[b*width+t]=BigInt(token);mask[b*width+t]=1n;}));const feeds={};for(const name of session.inputNames){const value={input_ids:ids,attention_mask:mask,token_type_ids:types}[name];if(!value)throw Error('Unexpected input '+name);feeds[name]=new ort.Tensor('int64',value,[batch,width]);}
  const outputs=await session.run(feeds),tensor=outputs.sentence_embedding;if(!tensor||tensor.dims.length!==2||tensor.dims[0]!==batch)throw Error('Expected exported sentence_embedding, including projection/pooling');
  const dimension=tensor.dims[1],data=[];for(let b=0;b<batch;b++){const vector=Array.from(tensor.data.subarray(b*dimension,(b+1)*dimension),Number),norm=Math.hypot(...vector);if(!Number.isFinite(norm)||norm<=0||vector.some(v=>!Number.isFinite(v)))throw Error('Invalid vector');data.push({index:b,embedding:vector.map(v=>v/norm)});}
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data}));
 }catch(error){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));}});});
 server.listen(0,'127.0.0.1',()=>process.stdout.write(JSON.stringify({port:server.address().port,loadMs:performance.now()-at,inputs:session.inputNames,outputs:session.outputNames})+'\n'));
})().catch(error=>{process.stderr.write(error.stack);process.exit(1);});
