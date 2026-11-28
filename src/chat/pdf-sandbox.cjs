'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {PDF,estimate}=require('./pdf-policy.cjs'),{range}=require('./pdf-files.cjs');
const SCHEME={scheme:'inferint-pdf',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}};
class PdfSandbox{
 constructor({BrowserWindow,session,workingSet=()=>0,limits={}}){Object.assign(this,{BrowserWindow,session,workingSet});this.limits={...PDF,...limits};this.active=new Set();this.library=path.dirname(require.resolve('pdfjs-dist/package.json'));this.busy=false;}
 async extract(source,{signal,ocr,onProgress=()=>{},onPage,startPage=1,endPage=Infinity,onOpen=()=>{}}={}){
  const limits=this.limits,bytes=Buffer.isBuffer(source)?source.length:source?.bytes,handle=Buffer.isBuffer(source)?{read:async(buffer,offset,length,position)=>{source.copy(buffer,offset,position,position+length);return {bytesRead:length};}}:source?.handle;
  if(!handle||!Number.isSafeInteger(bytes)||bytes<8||bytes>limits.bytes)throw Error('PDFs must be at most 2 GiB');signal?.throwIfAborted();if(this.busy)throw Error('Another PDF is processing; wait or stop it first');this.busy=true;
  const identity=crypto.randomBytes(16).toString('hex'),origin='inferint-pdf://'+identity,partition=this.session.fromPartition('pdf-'+identity),controller=new AbortController(),budget=estimate(bytes);let win,timer,watchdog,pageTimer,readBytes=0;
  const abort=()=>controller.abort(signal?.reason||Error('PDF extraction cancelled')),destroy=()=>win&&!win.isDestroyed()&&win.destroy();
  signal?.addEventListener('abort',abort,{once:true});controller.signal.addEventListener('abort',destroy,{once:true});
  partition.setPermissionRequestHandler((_w,_p,cb)=>cb(false));partition.setPermissionCheckHandler(()=>false);
  partition.webRequest.onBeforeRequest({urls:['<all_urls>']},(d,cb)=>cb({cancel:!d.url.startsWith(origin+'/')}));
  partition.protocol.handle('inferint-pdf',async request=>{
   const url=new URL(request.url);let file;
   if(url.hostname!==identity||request.method!=='GET'||url.search||controller.signal.aborted)return new Response('Unavailable',{status:403});
   if(url.pathname==='/document'){
    try{const row=await range(handle,bytes,request.headers.get('range'));if(!row)return new Response('A bounded byte range is required',{status:416});readBytes+=row.data.length;return new Response(row.data,{status:206,headers:{'Content-Type':'application/pdf','Content-Length':String(row.data.length),'Content-Range':'bytes '+row.start+'-'+row.end+'/'+bytes,'Accept-Ranges':'bytes','Cache-Control':'no-store'}});}catch(error){controller.abort(error);return new Response('PDF read failed',{status:500});}
   }
   if(['/sandbox.html','/sandbox.js'].includes(url.pathname))file=path.join(__dirname,'pdf',url.pathname.slice(1));
   else if(['/build/pdf.mjs','/build/pdf.worker.mjs'].includes(url.pathname)||/^\/(standard_fonts|cmaps|wasm)\/[a-zA-Z0-9_.-]+$/.test(url.pathname))file=path.join(this.library,url.pathname.slice(1));
   if(!file)return new Response('Unavailable',{status:403});
   try{return new Response(await fs.readFile(file),{headers:{'Content-Type':file.endsWith('.html')?'text/html':/\.m?js$/.test(file)?'text/javascript':file.endsWith('.wasm')?'application/wasm':'application/octet-stream','Content-Security-Policy':"default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; img-src data:; object-src 'none'; base-uri 'none'"}});}catch{return new Response('Unavailable',{status:404});}
  });
  try{
   timer=setTimeout(()=>controller.abort(Error('PDF processing paused at its 30-minute work budget; send again to resume saved pages')),limits.jobMs);
   watchdog=setInterval(()=>{try{if(win&&!win.isDestroyed()&&this.workingSet(win.webContents.getOSProcessId())>budget.workingSetBudgetBytes)controller.abort(Error('PDF processing exceeded its working-memory budget; saved pages can be resumed'));}catch{controller.abort(Error('PDF memory monitoring failed; saved pages can be resumed'));}},500);
   const run=async(method,...args)=>{controller.signal.throwIfAborted();pageTimer=setTimeout(()=>controller.abort(Error('PDF '+method+' timed out; saved pages are retained')),method==='open'?limits.openMs:limits.pageMs);try{const result=await win.webContents.executeJavaScript('globalThis.PdfSandbox.'+method+'(...'+JSON.stringify(args)+')');controller.signal.throwIfAborted();return result;}finally{clearTimeout(pageTimer);}};
   const open=async()=>{destroy();win=new this.BrowserWindow({show:false,width:1,height:1,webPreferences:{session:partition,sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true,backgroundThrottling:false}});const created=win;this.active.add(created);created.once('closed',()=>this.active.delete(created));win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());await win.loadURL(origin+'/sandbox.html');return run('open',bytes,limits);};
   const info=await open();await onOpen(info.pages);const pages=[];let size=0,start=Date.now(),processed=0;
   for(let page=startPage;page<=Math.min(info.pages,endPage);page++){
    if(processed&&processed%limits.batch===0)await open();
    const elapsed=Date.now()-start,remaining=processed?Math.round(elapsed/processed*(info.pages-page+1)/1000):null;onProgress({label:'Reading PDF page '+page+' of '+info.pages+(remaining!==null?' · about '+remaining+' s remaining':''),percent:Math.round(page/info.pages*95),page,pages:info.pages,rangeBytes:readBytes});
    const row=await run('page',page,!!ocr);let text=row.text,provider='PDF text layer',status='read';
    if(!text.trim()){
     if(ocr){const result=await ocr({bytes:Buffer.from(row.image,'base64'),name:'PDF page '+page+'.png',signal:controller.signal,mode:'ocr'});controller.signal.throwIfAborted();text=result?.text||'';provider=result?.provider||'OCR';if(!text.trim()){text='[No readable text returned for this page.]';status='unreadable';}}
     else{text='[No text layer on this page; OCR is required to read scanned content.]';status='needs-ocr';}
    }
    const result={page,text,provider,status};if(onPage)await onPage(result);else{size+=text.length;if(size>limits.excerpt)throw Error('PDF exceeds the direct-preview text budget; use indexed ingestion');pages.push(result);}processed++;
   }
   return {text:pages.map(p=>'Page '+p.page+':\n'+p.text).join('\n\n'),pages,provider:'PDF.js '+require('pdfjs-dist/package.json').version,coverage:'Processed pages '+startPage+'-'+Math.min(info.pages,endPage)+' of '+info.pages+'. Text layer plus OCR where enabled; figures, spatial layout and OCR accuracy are not verified.',stats:{pages:info.pages,rangeBytes:readBytes,estimate:budget}};
  }catch(error){controller.signal.throwIfAborted();if(/password/i.test(error.message))throw Error('This PDF is password protected. Attach an unlocked copy.');throw error;}
  finally{clearTimeout(timer);clearTimeout(pageTimer);clearInterval(watchdog);signal?.removeEventListener('abort',abort);destroy();await partition.protocol.unhandle('inferint-pdf');await partition.clearStorageData();this.busy=false;}
 }
 close(){for(const win of this.active)if(!win.isDestroyed())win.destroy();this.active.clear();}
}
module.exports={PdfSandbox,SCHEME,LIMITS:PDF};
