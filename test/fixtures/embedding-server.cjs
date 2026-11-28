'use strict';
const http=require('node:http');
const server=http.createServer((req,res)=>{let raw='';req.on('data',chunk=>raw+=chunk);req.on('end',()=>{try{const body=raw?JSON.parse(raw):null;let result;
  if(req.url==='/props')result={model_path:process.env.INFERINT_EMBEDDING_FIXTURE_MODEL,build_info:'controlled-process-fixture',default_generation_settings:{n_ctx:512}};
  else if(req.url==='/v1/models')result={data:[{id:'controlled-embedding',created:Date.now(),meta:{n_ctx_train:512,n_vocab:256,n_embd:4}}]};
  else if(req.url==='/tokenize')result={tokens:[...Buffer.from(body.content)]};
  else if(req.url==='/v1/embeddings')result={model:'controlled-embedding',data:body.input.map((tokens,index)=>({index,embedding:/dog|canine/i.test(Buffer.from(tokens).toString('utf8'))?[0,1,0,0]:[1,0,0,0]}))};
  else{res.writeHead(404);return res.end('{}');}res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));
}catch{res.writeHead(400);res.end('{}');}});});server.listen(0,'127.0.0.1',()=>process.send({port:server.address().port}));process.on('disconnect',()=>server.close(()=>process.exit(0)));
