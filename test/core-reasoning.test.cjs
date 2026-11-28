'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const core=require('../src/core.cjs');
for(const streaming of [true,false])test('LM Studio string reasoning is preserved separately from answers ('+(streaming?'SSE':'JSON')+')',async()=>{
 const deltas=[{reasoning:'Plan '},{reasoning_content:'legacy ',reasoning:'do not duplicate'},{reasoning:{unsupported:true},content:'42'}];
 const server=http.createServer((_req,res)=>{if(streaming){res.writeHead(200,{'Content-Type':'text/event-stream'});for(const d of deltas)res.write('data: '+JSON.stringify({choices:[{delta:d}]})+'\n\n');res.end('data: [DONE]\n\n');}else{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{reasoning:'Plan legacy ',content:'42'}}]}));}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{const events=[],reply=await core.complete({base:'http://127.0.0.1:'+server.address().port,kind:'lmstudio',model:'fixture'},'',[{role:'user',content:'test'}],{onDelta:d=>events.push(d)});assert.equal(reply.reasoning,'Plan legacy ');assert.equal(reply.content,'42');assert.equal(events.filter(d=>d.reasoning).map(d=>d.reasoning).join(''),'Plan legacy ');assert.deepEqual(events.filter(d=>d.text),[{text:'42'}]);}finally{server.closeAllConnections();await new Promise(r=>server.close(r));}
});
