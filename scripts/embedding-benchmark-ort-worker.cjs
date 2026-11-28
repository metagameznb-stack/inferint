'use strict';
const path=require('node:path'),http=require('node:http');
const ort=require(process.env.INFERINT_BENCH_ORT_DIR||path.resolve(__dirname,'../.cache/embedding-benchmark/node-cpu/node_modules/onnxruntime-node'));
const [modelPath,pooling,threads='4']=process.argv.slice(2);
(async()=>{
 const start=performance.now(),session=await ort.InferenceSession.create(modelPath,{executionProviders:['cpu'],intraOpNumThreads:Number(threads),interOpNumThreads:1,graphOptimizationLevel:'all',enableCpuMemArena:true,enableMemPattern:true});
 const server=http.createServer((req,res)=>{let raw='';req.on('data',chunk=>raw+=chunk);req.on('end',async()=>{try{const body=JSON.parse(raw),inputs=body.input,batch=inputs.length,width=Math.max(...inputs.map(tokens=>tokens.length)),ids=new BigInt64Array(batch*width),mask=new BigInt64Array(batch*width),types=new BigInt64Array(batch*width);
  inputs.forEach((tokens,b)=>tokens.forEach((token,t)=>{ids[b*width+t]=BigInt(token);mask[b*width+t]=1n;}));const feeds={};for(const name of session.inputNames){const data=name==='input_ids'?ids:name==='attention_mask'?mask:name==='token_type_ids'?types:null;if(!data)throw Error('Unexpected ONNX input '+name);feeds[name]=new ort.Tensor('int64',data,[batch,width]);}
  const result=await session.run(feeds),hidden=Object.values(result).find(tensor=>tensor.dims.length===3);if(!hidden||hidden.type!=='float32')throw Error('Expected float32 token embeddings');const dimension=hidden.dims[2],data=[];
  for(let b=0;b<batch;b++){const vector=new Float32Array(dimension),count=pooling==='cls'?1:inputs[b].length;for(let t=0;t<count;t++)for(let d=0;d<dimension;d++)vector[d]+=hidden.data[(b*width+t)*dimension+d]/count;const norm=Math.hypot(...vector);if(!Number.isFinite(norm)||norm<=0)throw Error('Invalid ONNX vector');data.push({index:b,embedding:Array.from(vector,n=>n/norm)});}
  res.setHeader('Content-Type','application/json');res.end(JSON.stringify({model:'benchmark-onnx',data}));
 }catch(error){res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:error.message}));}});});server.listen(0,'127.0.0.1',()=>process.stdout.write(JSON.stringify({ready:true,port:server.address().port,loadMs:performance.now()-start,inputs:session.inputNames,outputs:session.outputNames})+'\n'));
})().catch(error=>{process.stderr.write(error.stack);process.exit(1);});
