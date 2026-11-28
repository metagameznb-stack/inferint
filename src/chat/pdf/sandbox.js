import {getDocument,GlobalWorkerOptions,PDFDataRangeTransport} from '/build/pdf.mjs';
GlobalWorkerOptions.workerSrc='/build/pdf.worker.mjs';
let document,limits,loading;
globalThis.PdfSandbox={
 async open(length,bounds){
  limits=bounds;const read=async(begin,end)=>{const response=await fetch('/document',{headers:{Range:'bytes='+begin+'-'+(end-1)},cache:'no-store'});if(response.status!==206)throw Error('PDF range read failed');const data=new Uint8Array(await response.arrayBuffer());if(data.length!==end-begin)throw Error('Incomplete PDF range');return data;};
  const initial=await read(0,Math.min(length,limits.range));let aborted=false,queue=Promise.resolve();
  class Transport extends PDFDataRangeTransport{requestDataRange(begin,end){queue=queue.then(async()=>{for(let at=begin;at<end&&!aborted;at+=limits.range){const data=await read(at,Math.min(end,at+limits.range));if(!aborted)this.onDataRange(at,data);}}).catch(()=>{aborted=true;loading?.destroy().catch(()=>{});});}abort(){aborted=true;}}
  const range=new Transport(length,initial,true);
  document=await (loading=getDocument({range,length,rangeChunkSize:limits.range,disableAutoFetch:true,disableStream:true,isEvalSupported:false,enableXfa:false,disableFontFace:true,stopAtErrors:true,maxImageSize:16000000,canvasMaxAreaInBytes:16000000,cMapUrl:'/cmaps/',cMapPacked:true,standardFontDataUrl:'/standard_fonts/',wasmUrl:'/wasm/'})).promise;
  if(document.numPages>limits.pages)throw Error('PDF exceeds the '+limits.pages+'-page processing ceiling');return {pages:document.numPages};
 },
 async page(number,raster){
  const page=await document.getPage(number);
  try{
   const reader=page.streamTextContent().getReader();let text='';
   try{while(true){const result=await reader.read();if(result.done)break;for(const item of result.value.items){if(typeof item.str!=='string')continue;text+=item.str+(item.hasEOL?'\n':' ');if(text.length>limits.pageText)throw Error('PDF page exceeds its extracted-text budget; saved pages are retained');}}}finally{await reader.cancel().catch(()=>{});}
   if(text.trim()||!raster)return {text};
   const initial=page.getViewport({scale:1}),scale=Math.min(2,1600/Math.max(initial.width,initial.height),Math.sqrt(2000000/(initial.width*initial.height))),viewport=page.getViewport({scale});
   if(!Number.isFinite(viewport.width)||!Number.isFinite(viewport.height)||viewport.width<1||viewport.height<1)throw Error('Invalid PDF page dimensions');
   const canvas=globalThis.document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
   await page.render({canvasContext:canvas.getContext('2d'),viewport,background:'white'}).promise;
   const image=canvas.toDataURL('image/png').split(',')[1];canvas.width=canvas.height=0;if(image.length>Math.ceil(2*1024**2*4/3))throw Error('Scanned PDF page is too complex; use a smaller PDF.');return {text:'',image};
  }finally{page.cleanup();}
 }
};
