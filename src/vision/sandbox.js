'use strict';
// Runs without Node/preload, in an isolated Chromium OS sandbox and private session.
globalThis.VisionSandbox={async run({method,data,mime,transform={rotation:0,crop:null},language='eng'}){
 const raw=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
 if(method==='normalize'){
  const bitmap=await createImageBitmap(new Blob([raw],{type:mime}),{imageOrientation:'from-image'});
  try{const w=bitmap.width,h=bitmap.height;if(!w||!h||w>12000||h>12000||w*h>16*1024**2)throw Error('Decoded image exceeds its pixel budget');const rotation=transform.rotation,rotated=new OffscreenCanvas(rotation%180?h:w,rotation%180?w:h),r=rotated.getContext('2d');r.translate(rotated.width/2,rotated.height/2);r.rotate(rotation*Math.PI/180);r.drawImage(bitmap,-w/2,-h/2);const crop=transform.crop||{x:0,y:0,width:rotated.width,height:rotated.height};if(crop.x+crop.width>rotated.width||crop.y+crop.height>rotated.height)throw Error('Crop is outside the oriented and rotated image');const scale=Math.min(1,3072/Math.max(crop.width,crop.height)),width=Math.max(1,Math.round(crop.width*scale)),height=Math.max(1,Math.round(crop.height*scale)),canvas=new OffscreenCanvas(width,height);canvas.getContext('2d').drawImage(rotated,crop.x,crop.y,crop.width,crop.height,0,0,width,height);const png=await canvas.convertToBlob({type:'image/png'});if(png.size>2*1024**2)throw Error('Normalized image exceeds 2 MiB. Choose a smaller crop or image');const bytes=new Uint8Array(await png.arrayBuffer());let encoded='';for(let at=0;at<bytes.length;at+=32768)encoded+=String.fromCharCode(...bytes.subarray(at,at+32768));return {data:btoa(encoded),width,height,orientedWidth:w,orientedHeight:h,rotation,crop,scale,recipe:'browser EXIF orientation; explicit rotation/crop; max edge 3072; PNG without original metadata'};
  }finally{bitmap.close();}
 }
 if(method==='ocr'){
  const started=performance.now(),worker=await Tesseract.createWorker(language,1,{workerPath:location.origin+'/worker.js',workerBlobURL:false,corePath:location.origin+'/core',langPath:location.origin+'/lang',gzip:false,cacheMethod:'none'});
  try{const initMs=performance.now()-started;await worker.setParameters({tessedit_pageseg_mode:'6'});const at=performance.now(),{data:result}=await worker.recognize(new Blob([raw],{type:'image/png'}),{}, {text:true,tsv:true}),all=(result.tsv||'').split('\n').slice(1).map(line=>line.split('\t')).filter(c=>c[0]==='5'&&c[11]?.trim()),words=all.slice(0,400).map(c=>({text:c[11].slice(0,100),confidence:Number(c[10]),x:Number(c[6]),y:Number(c[7]),width:Number(c[8]),height:Number(c[9])}));return {text:result.text.slice(0,24000),confidence:result.confidence,words,initMs,wallMs:performance.now()-at,coverage:result.text.length>24000||all.length>400?'Output truncated to the text/region budget':'Whole normalized image; OCR may miss or misread visible text'};
  }finally{await worker.terminate();}
 }
 throw Error('Unsupported vision sandbox operation');
}};
