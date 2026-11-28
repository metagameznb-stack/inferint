'use strict';
const fs=require('node:fs/promises'),crypto=require('node:crypto'),{verifyPins}=require('../speech/profiles.cjs');
const SCHEME={scheme:'inferint-vision',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}};
function registerScheme(protocol){protocol.registerSchemesAsPrivileged([SCHEME]);}
class VisionSandbox{
 constructor({BrowserWindow,session,assets}){Object.assign(this,{BrowserWindow,session,assets});this.active=new Set();}
 async run(payload,{signal,languagePin=null,language='eng'}={}){
  signal?.throwIfAborted();await verifyPins(Object.values(this.assets),true);if(languagePin)await verifyPins([languagePin],true);signal?.throwIfAborted();const identity=crypto.randomBytes(16).toString('hex'),origin='inferint-vision://'+identity,partition=this.session.fromPartition('vision-'+identity),assets={...this.assets,...(languagePin?{['/lang/'+language+'.traineddata']:languagePin}:{})};let win,timer;
  const abort=()=>win&&!win.isDestroyed()&&win.destroy();
  partition.setPermissionRequestHandler((_w,_p,callback)=>callback(false));partition.setPermissionCheckHandler(()=>false);
  partition.webRequest.onBeforeRequest({urls:['<all_urls>']},(details,callback)=>callback({cancel:!(details.url.startsWith(origin+'/')||details.url.startsWith('blob:'+origin+'/')||details.url.startsWith('data:image/'))}));
  partition.protocol.handle('inferint-vision',async request=>{const url=new URL(request.url),pin=assets[url.pathname];if(url.protocol!=='inferint-vision:'||url.hostname!==identity||request.method!=='GET'||url.search||!pin)return new Response('Unavailable',{status:403});const type=url.pathname.endsWith('.wasm')?'application/wasm':url.pathname.endsWith('.js')?'text/javascript':url.pathname.endsWith('.html')?'text/html':'application/octet-stream';return new Response(await fs.readFile(pin.path),{headers:{'Content-Type':type,'Content-Security-Policy':"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'self' blob:; img-src data: blob:; object-src 'none'; base-uri 'none'"}});});
  try{win=new this.BrowserWindow({show:false,width:1,height:1,webPreferences:{session:partition,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:false}});this.active.add(win);win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',event=>event.preventDefault());signal?.addEventListener('abort',abort,{once:true});timer=setTimeout(abort,payload.method==='ocr'?30000:10000);await win.loadURL(origin+'/sandbox.html');signal?.throwIfAborted();const result=await win.webContents.executeJavaScript('globalThis.VisionSandbox.run('+JSON.stringify({...payload,language})+')');signal?.throwIfAborted();return result;
  }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);if(win){this.active.delete(win);if(!win.isDestroyed())win.destroy();}await partition.protocol.unhandle('inferint-vision');await partition.clearStorageData();}
 }
 close(){for(const win of this.active)if(!win.isDestroyed())win.destroy();this.active.clear();}
}
module.exports={VisionSandbox,registerScheme,SCHEME};
