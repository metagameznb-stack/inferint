"use strict";
// Model-free process fixture for managed native configuration/restart tests.
const fs=require('node:fs'),http=require('node:http');
const arg=(name,fallback)=>{const i=process.argv.indexOf(name);return i<0?fallback:process.argv[i+1];};
const config=arg('--config')?JSON.parse(fs.readFileSync(arg('--config'),'utf8')):{args:process.argv};
const flag=(key,fallback)=>{const i=config.args.indexOf(key);return i<0?fallback:config.args[i+1];};
const context=Number(flag('--max-context',8192));if(context===99999)process.exit(19);
http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'fixture-model'}]}));if(req.url==='/fixture/arguments')return res.end(JSON.stringify({args:process.argv.slice(2)}));if(arg('--fixture-kind')==='generic'){res.statusCode=404;return res.end('{}');}if(req.url==='/v1/status')return res.end(JSON.stringify({service:'strata',engine:'fixture-strata',model:'fixture-model',loaded:true,context:{native:context},concurrency:{serving:config.parallel||1},activity:{in_flight:0}}));if(req.url==='/health')return res.end('{"status":"ok","loaded":true}');res.statusCode=404;res.end('{}');}).listen(Number(arg('--port')),'127.0.0.1');
