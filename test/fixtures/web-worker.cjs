'use strict';
const path=require('node:path'),base=process.env.INFERINT_WEB_APP_SOURCE||path.resolve(__dirname,'../..');
const modulePath=path.join(base,'src/web/service.cjs'),web=require(modulePath),Original=web.WebService;
web.WebService=class extends Original{
  constructor(options){super({...options,resolvePage:async()=> '93.184.215.14',fetchPage:async(url,{signal}={})=>{
    if(url.endsWith('/robots.txt'))return {url,status:200,headers:{'content-type':'text/plain'},bytes:Buffer.from('User-agent: *\nAllow: /')};
    if(url.includes('/slow'))await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,3400);signal?.addEventListener('abort',()=>{clearTimeout(timer);reject(signal.reason);},{once:true});});
    if(url.includes('/protected'))return {url,status:403,headers:{'content-type':'text/html','cf-mitigated':'challenge'},bytes:Buffer.from('<html><head><title>Just a moment...</title></head><body>Verify you are human</body></html>')};
    return {url,status:200,headers:{'content-type':'text/html'},bytes:Buffer.from('<html><head><title>Fixture article</title></head><body><main><h1>Fixture article</h1><p>'+('Public evidence from the controlled fixture. '.repeat(50))+'</p><a href="/next">Next source</a></main></body></html>')};
  }});}
};
require(path.join(base,'src/runtime/worker.cjs'));
