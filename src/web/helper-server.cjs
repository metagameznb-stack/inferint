'use strict';
const http=require('node:http'),crypto=require('node:crypto');
class BrowserHelperServer {
  constructor({bridge,controls,onChange=()=>{}}){Object.assign(this,{bridge,controls,onChange});this.server=null;this.requests=0;this.watches=new Map();this.grants=[];}
  async start(){
    if(this.server)return this.info();if(!this.bridge.available())throw Error('Enable built-in web research before pairing a browser');
    this.token=crypto.randomBytes(24).toString('base64url');this.expires=Date.now()+12*3600000;this.window=Date.now();this.requests=0;this.extensionOrigin=null;
    const server=http.createServer(async(req,res)=>{
      const origin=req.headers.origin||'',expected='127.0.0.1:'+server.address().port;
      const reply=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','Connection':'close','X-Content-Type-Options':'nosniff',...(/^(?:chrome|moz)-extension:\/\/[a-z0-9-]+$/i.test(origin)?{'Access-Control-Allow-Origin':origin,'Vary':'Origin'}:{})});res.end(JSON.stringify(data));};
      if(req.headers.host!==expected||origin&&!/^chrome-extension:\/\/[a-p]{32}$/.test(origin)||origin&&this.extensionOrigin&&this.extensionOrigin!==origin)return reply(403,{error:'Browser extension origin denied'});
      if(req.method==='OPTIONS'){if(!origin)return reply(403,{error:'Extension origin required for preflight'});res.writeHead(204,{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, POST','Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Private-Network':'true','Access-Control-Max-Age':'60','Connection':'close'});res.end();return;}
      if(!/^Bearer [A-Za-z0-9_-]{32}$/.test(req.headers.authorization||''))return reply(403,{error:'Pairing required'});
      const supplied=String(req.headers.authorization||'').slice(7);
      if(Date.now()>this.expires||!this.bridge.available()||supplied.length!==this.token.length||!crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(this.token)))return reply(403,{error:'Pairing expired or invalid. Create a new pairing in Inferint.'});
      if(Date.now()-this.window>60000){this.window=Date.now();this.requests=0;}if(++this.requests>60)return reply(429,{error:'Browser helper rate limit'});
      if(origin)this.extensionOrigin ||= origin;
      try{
        if(req.url==='/pending'&&req.method==='GET'){await this.controls.refresh();return reply(200,{requests:(this.controls.snapshot.web?.jobs||[]).flatMap(job=>job.pending.map(item=>({...item,jobId:job.id}))).slice(0,100)});}
        if(!['/share','/watch','/watch/share','/watch/stop','/watch/check'].includes(req.url)||req.method!=='POST')return reply(404,{error:'Unsupported helper operation'});
        if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))return reply(415,{error:'Use JSON'});
        const chunks=[];let size=0;
        for await(const chunk of req){size+=chunk.length;if(size>3*1024**2){reply(413,{error:'Page is too large'});req.destroy();return;}chunks.push(chunk);}
        const input=JSON.parse(Buffer.concat(chunks).toString('utf8'));
        // Expired watches are revoked (best effort) and their grant records
        // pruned, so the session grant budget below counts unrevoked grants
        // rather than every grant ever issued. A failed revoke keeps the grant
        // for close()-time revocation.
        for(const [token,watch]of this.watches)if(watch.expires<Date.now()){this.watches.delete(token);const g=this.grants.find(x=>x.token===token);if(g)await this.controls.client.call('webAutoPause',{jobId:g.jobId,grantId:g.grantId,reason:'Browser watch expired'}).then(()=>{this.grants=this.grants.filter(x=>x!==g);}).catch(()=>{});}
        if(req.url==='/watch'){
          if(!input||Object.keys(input).some(k=>!['handoffId','url'].includes(k))||typeof input.url!=='string')throw Error('Invalid browser watch');
          if(this.watches.size>=4)throw Error('Stop an existing browser watch before starting another');
          if(this.grants.length>=60)throw Error('This pairing session reached its browser-watch budget; create a new pairing');
          const link=await this.controls.client.call('webHandoffLink',{id:input.handoffId});if(!require('./browser-helper/common.js').samePage(input.url,link.url))throw Error('Watch the exact requested URL');
          const grant=await (this.bridge.grantWatch?this.bridge.grantWatch(input.handoffId):this.controls.client.call('webWatchGrant',{handoffId:input.handoffId})),token=crypto.randomBytes(24).toString('base64url'),watch={...grant,handoffId:input.handoffId,url:link.url,token};this.watches.set(token,watch);this.grants.push({jobId:grant.jobId,grantId:grant.grantId,token});await this.controls.refresh();this.onChange();return reply(200,{watch:{token,url:watch.url,expires:watch.expires,handoffId:watch.handoffId}});
        }
        if(req.url.startsWith('/watch/')){
          if(!input||Object.keys(input).some(k=>!['token','page'].includes(k)))throw Error('Invalid watched page');const watch=this.watches.get(input.token);if(!watch)throw Error('Browser watch expired or stopped');
          if(req.url==='/watch/check'){await this.controls.client.call('webHandoffLink',{id:watch.handoffId});return reply(200,{watching:true});}
          if(req.url==='/watch/stop'){this.watches.delete(input.token);await this.controls.client.call('webAutoPause',{jobId:watch.jobId,grantId:watch.grantId,reason:'Browser watch stopped'});this.grants=this.grants.filter(g=>g.token!==input.token);await this.controls.refresh();this.onChange();return reply(200,{stopped:true});}
          if(!input.page||!require('./browser-helper/common.js').samePage(input.page.url,watch.url))throw Error('The watched page changed');
          const result=await this.bridge.share(watch.handoffId,{...input.page,retain:false,method:'browser_helper'},watch.grantId);if(result.status==='ok'){this.watches.delete(input.token);await this.controls.client.call('webAutoPause',{jobId:watch.jobId,grantId:watch.grantId,reason:'Browser watch shared'}).then(()=>{this.grants=this.grants.filter(g=>g.token!==input.token);}).catch(()=>{});}await this.controls.refresh();this.onChange();return reply(200,result);
        }
        if(!input||Object.keys(input).some(k=>!['handoffId','page'].includes(k))||!input.page)throw Error('Invalid page share');
        const result=await this.bridge.share(input.handoffId,{...input.page,method:'browser_helper'});await this.controls.refresh();this.onChange();reply(200,result);
      }catch(error){reply(400,{error:error.message.slice(0,300)});}
    });
    server.maxConnections=8;server.requestTimeout=30000;server.headersTimeout=5000;server.on('connection',socket=>socket.setTimeout(30000,()=>socket.destroy()));
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});this.server=server;return this.info();
  }
  info(){return {port:this.server.address().port,pairCode:this.token,expires:this.expires};}
  async close(){this.token='';this.server?.closeAllConnections();this.server?.close();this.server=null;this.watches.clear();const grants=this.grants.splice(0);await Promise.allSettled(grants.map(g=>this.controls.client.call('webAutoPause',{jobId:g.jobId,grantId:g.grantId,reason:'Browser pairing revoked or closed'})));}
}
module.exports={BrowserHelperServer};
