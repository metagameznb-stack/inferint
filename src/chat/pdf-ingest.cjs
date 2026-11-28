'use strict';
const fs=require('node:fs/promises'),{AsyncPdfIndex}=require('./pdf-index-client.cjs'),{hashHandle,signature}=require('./pdf-files.cjs'),{PDF}=require('./pdf-policy.cjs');
class PdfIngest{
 constructor({root,extract}){Object.assign(this,{root,extract});this.verified=new Map();}
 remember(a,stamp){this.verified.set(a.path,{sha256:a.sha256,signature:stamp});}
 async withFile(a,options,fn){
  const handle=await fs.open(a.path,'r');let stamp;try{const before=await handle.stat();stamp=signature(before);if(!before.isFile()||before.size!==a.bytes)throw Error('PDF attachment changed');
   const known=this.verified.get(a.path);if(known?.signature!==stamp||known.sha256!==a.sha256){const result=await hashHandle(handle,{signal:options.signal,onProgress:(bytes,total)=>options.onProgress?.({label:'Verifying PDF '+Math.round(bytes/total*100)+'%',percent:Math.round(bytes/total*5)})});if(result.sha256!==a.sha256)throw Error('Attachment integrity check failed');this.remember(a,result.signature);}
   const result=await fn({handle,bytes:a.bytes});if(stamp!==signature(await handle.stat()))throw Error('PDF attachment changed during processing');return result;
  }finally{let changed=false;try{changed=!!stamp&&stamp!==signature(await handle.stat());if(changed){this.verified.delete(a.path);const index=await AsyncPdfIndex.open(this.root,a.sha256);try{await index.reset();}finally{await index.close();}}}finally{await handle.close();}if(changed)throw Error('PDF attachment changed during processing; cached pages were invalidated');}
 }
 async prepare(a,{query='',maxChars=PDF.excerpt,...options}={}){
  if(!this.extract)throw Error('PDF extraction is unavailable');
  return this.withFile(a,options,async source=>{const index=await AsyncPdfIndex.open(this.root,a.sha256);try{
   const before=await index.state();if(!before.complete){await this.extract(source,{...options,startPage:before.done+1,onOpen:pages=>index.begin(pages),onPage:page=>{options.signal?.throwIfAborted();return index.append(page);}});options.signal?.throwIfAborted();await index.finish();}
   return await index.select(query,maxChars);
  }finally{await index.close();}});
 }
 async preview(a,options={}){
  if(!this.extract)throw Error('PDF extraction is unavailable');
  const index=await AsyncPdfIndex.open(this.root,a.sha256);let cached;try{if((await index.state()).done)cached=await index.select('',PDF.preview);}finally{await index.close();}
  return this.withFile(a,options,async source=>{if(cached)return cached;const row=await this.extract(source,{...options,endPage:3});return {...row,coverage:'Preview of up to the first 3 pages; no OCR is run. Full processing and indexed retrieval happen when you send. '+row.coverage};});
 }
}
module.exports={PdfIngest};
