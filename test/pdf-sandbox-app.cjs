'use strict';
const {app,BrowserWindow,session,protocol}=require('electron'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {PdfSandbox,SCHEME}=require('../src/chat/pdf-sandbox.cjs');
protocol.registerSchemesAsPrivileged([SCHEME]);app.disableHardwareAcceleration();
app.on('window-all-closed',()=>{});
const root=process.env.INFERINT_PDF_APP_DIR;if(!root)throw Error('Set INFERINT_PDF_APP_DIR');fs.mkdirSync(root,{recursive:true});app.setPath('userData',path.join(root,'data'));
const read=name=>fs.readFileSync(path.join(__dirname,'fixtures/chat-pdf',name));
app.whenReady().then(async()=>{
 const sandbox=new PdfSandbox({BrowserWindow,session});let scans=0,blocked=0;
 try{
  const text=await sandbox.extract(read('spec.pdf'));assert.match(text.text,/PDF_COMPOSER_42/);assert.match(text.text,/Second page/);assert.equal(text.pages.length,2);
  const scan=await sandbox.extract(read('scan.pdf'),{ocr:async({bytes,mode})=>{assert.equal(bytes.readUInt32BE(0),0x89504e47);assert.equal(mode,'ocr');scans++;return {text:'OCR E42',provider:{label:'Fixture OCR'}};}});assert.equal(scans,1);assert.match(scan.text,/OCR E42/);assert.match((await sandbox.extract(read('scan.pdf'))).text,/OCR is required/);
  await assert.rejects(sandbox.extract(read('locked.pdf')),/password protected/);
  const constrained=new PdfSandbox({BrowserWindow,session,limits:{pages:40}});await assert.rejects(constrained.extract(read('too-many-pages.pdf')),/40-page/);
  let indexed=0;const expanded=await sandbox.extract(read('too-many-pages.pdf'),{onPage:()=>indexed++});assert.equal(indexed,41);assert.equal(expanded.stats.pages,41);
  await assert.rejects(sandbox.extract(Buffer.from('%PDF-1.7\ninvalid')));
  const controller=new AbortController();await assert.rejects(sandbox.extract(read('scan.pdf'),{signal:controller.signal,ocr:async()=>{controller.abort(Error('User stopped PDF'));return {text:'late'};}}),/User stopped PDF/);
  const memoryLimited=new PdfSandbox({BrowserWindow,session,workingSet:()=>2**42});await assert.rejects(memoryLimited.extract(read('scan.pdf'),{ocr:async({signal})=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))}),/working-memory budget/);
  const active=await sandbox.extract(read('active.pdf'));assert.match(active.text,/PDF_COMPOSER_42/);assert.equal(BrowserWindow.getAllWindows().length,0);assert.equal(sandbox.active.size,0);
  // The same partition network policy rejects arbitrary hosts and sibling origins.
  const wrapped={fromPartition(name){const p=session.fromPartition(name),register=p.webRequest.onBeforeRequest.bind(p.webRequest);p.webRequest.onBeforeRequest=(filter,handler)=>register(filter,(d,cb)=>handler(d,cb));return p;}};
  const guarded=new PdfSandbox({BrowserWindow,session:{fromPartition(name){const p=wrapped.fromPartition(name),register=p.webRequest.onBeforeRequest.bind(p.webRequest);p.webRequest.onBeforeRequest=(filter,handler)=>{for(const url of ['https://invalid.example/','file:///C:/Windows/win.ini','inferint-pdf://other/sandbox.js'])handler({url},result=>{assert.equal(result.cancel,true);blocked++;});return register(filter,handler);};return p;}}});
  await guarded.extract(read('spec.pdf'));assert.equal(blocked,3);
  fs.writeFileSync(path.join(root,'result.json'),JSON.stringify({passed:true,textPages:2,scannedPageRasterized:scans,passwordRejected:true,pageBudgetEnforced:true,corruptRejected:true,cancelled:true,activeContentNotExecuted:true,blockedForeignRequests:blocked},null,2));
 }finally{sandbox.close();}app.quit();
}).catch(error=>{fs.writeFileSync(path.join(root,'error.txt'),error.stack);app.exit(1);});
setTimeout(()=>{fs.writeFileSync(path.join(root,'error.txt'),'PDF sandbox check timed out');app.exit(1);},150000).unref();
