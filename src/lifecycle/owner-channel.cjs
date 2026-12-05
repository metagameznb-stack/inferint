'use strict';
// Local owner only, separate from the portal and worker wire. A private random
// token authorizes one narrow action: yield an idle background core to desktop.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),crypto=require('node:crypto'),{atomic}=require('../core.cjs');
function address(root){const resolved=fs.realpathSync.native(root),id=crypto.createHash('sha256').update(process.platform==='win32'?resolved.toLowerCase():process.getuid()+':'+resolved).digest('hex').slice(0,40);return process.platform==='win32'?'\\\\.\\pipe\\inferint-owner-'+id:'\0inferint-owner-'+id;}
const file=root=>path.join(root,'lifecycle/headless-owner.json');
async function serve(root,yieldOwner){
 const token=crypto.randomBytes(32).toString('hex'),server=net.createServer(socket=>{
  socket.setTimeout(3000,()=>socket.destroy());let bytes=0,text='',used=false;socket.on('error',()=>{});
  socket.on('data',chunk=>{if(used)return socket.destroy();bytes+=chunk.length;if(bytes>4096)return socket.destroy();text+=chunk.toString('utf8');if(!text.endsWith('\n'))return;used=true;
   void (async()=>{try{const request=JSON.parse(text);if(request.action!=='yield-to-desktop'||typeof request.token!=='string'||! /^[a-f0-9]{64}$/.test(request.token)||!crypto.timingSafeEqual(Buffer.from(request.token),Buffer.from(token)))return socket.destroy();
    const result=await yieldOwner();socket.end(JSON.stringify(result)+'\n');}catch{socket.end(JSON.stringify({accepted:false,reason:'Background work is active. Finish or stop it in the portal, then open the desktop again.'})+'\n');}})();
  });
 });
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(address(root),resolve);});
 atomic(file(root),{schema:'inferint.headless-owner/1',pid:process.pid,token});
 return ()=>{server.close();try{const current=JSON.parse(fs.readFileSync(file(root),'utf8'));if(current.token===token)fs.unlinkSync(file(root));}catch{}};
}
async function request(root){
 const row=require('./headless.cjs').read(file(root));if(row.schema!=='inferint.headless-owner/1'||!/^[a-f0-9]{64}$/.test(row.token))throw Error('Background ownership needs inspection');
 return new Promise((resolve,reject)=>{const socket=net.connect(address(root));let text='';const finish=(error,result)=>{socket.destroy();error?reject(error):resolve(result);};
  socket.setTimeout(5000,()=>finish(Error('Background mode did not respond. Inspect it before restarting.')));socket.on('error',()=>finish(Error('Background mode could not be reached.')));socket.on('connect',()=>socket.write(JSON.stringify({action:'yield-to-desktop',token:row.token})+'\n'));socket.on('data',d=>{text+=d;if(text.length>4096)return finish(Error('Invalid background response'));if(text.endsWith('\n'))try{finish(null,JSON.parse(text));}catch{finish(Error('Invalid background response'));}});
 });
}
function completeHandoff(root,ticket,now=Date.now()){
 const target=path.join(root,'lifecycle/config.json'),policy=require('./headless.cjs').read(target,1024**2),grant=policy.desktopHandoff;
 if(!ticket||!grant||policy.launchMode!=='headless'||!policy.enabled||!policy.paused||ticket!==grant.token||now<grant.at||now-grant.at>30000)throw Error('Background handoff expired or changed');
 const next={...policy,paused:false};delete next.desktopHandoff;atomic(target,next);
 // The desktop now owns the actual Electron profile lock. Publish its identity
 // before initialization so the monitor cannot race startup with another core.
 atomic(path.join(root,'lifecycle/heartbeat.json'),{pid:process.pid,dataRoot:root,at:now,processStarted:Math.round((Date.now()-process.uptime()*1000)/1000),protectedStorageReady:false});
}
module.exports={address,serve,request,completeHandoff};
