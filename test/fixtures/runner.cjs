const http=require('node:http');
function flag(name,fallback){const a=process.argv;const i=a.indexOf(name);return i>=0?a[i+1]:fallback;}
const port=Number(flag('--port',0)),ctx=Number(flag('--ctx-size',4096)),parallel=Number(flag('--parallel',1));
if(ctx===99999)process.exit(19);
const model=ctx===88888?'wrong-model':'fixture-model';
const server=http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');if(req.url==='/v1/chat/completions'){req.resume();res.setHeader('Content-Type','text/event-stream');res.write('data: '+JSON.stringify({choices:[{delta:{content:'INFERINT_STAGE1_OK'},finish_reason:null}]})+'\n\n');return res.end('data: [DONE]\n\n');}if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:model}]}));if(req.url==='/props')return res.end(JSON.stringify({build_info:'fixture/1',total_slots:parallel,default_generation_settings:{n_ctx:ctx/parallel}}));if(req.url==='/slots')return res.end(JSON.stringify(Array.from({length:parallel},(_,id)=>({id,is_processing:false}))));if(req.url==='/health')return res.end(JSON.stringify({status:'ok',loaded:true}));res.writeHead(404);res.end('{}');});
server.listen(port,'127.0.0.1');
