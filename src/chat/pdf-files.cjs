'use strict';
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),{PDF}=require('./pdf-policy.cjs');
const signature=s=>[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':');
function diskSpace(directory,required){const s=fs.statfsSync(directory);if(s.bavail*s.bsize<required)throw Error('Not enough free disk space for this PDF and its processing reserve');}
async function hashHandle(handle,{signal,onProgress=()=>{}}={}){
 const before=await handle.stat(),hash=crypto.createHash('sha256'),buffer=Buffer.allocUnsafe(PDF.range);let position=0;
 while(position<before.size){signal?.throwIfAborted();const {bytesRead}=await handle.read(buffer,0,Math.min(buffer.length,before.size-position),position);if(!bytesRead)throw Error('PDF file changed while reading');hash.update(buffer.subarray(0,bytesRead));position+=bytesRead;onProgress(position,before.size);}
 if(signature(before)!==signature(await handle.stat()))throw Error('PDF file changed while reading');signal?.throwIfAborted();return {sha256:hash.digest('hex'),signature:signature(before),bytes:position};
}
async function copyPDF(source,target,{signal,onProgress=()=>{}}={}){
 const input=await fsp.open(source,'r');let output,committed=false;const temporary=target+'.partial';
 try{
  const before=await input.stat();if(!before.isFile()||before.size<8||before.size>PDF.bytes)throw Error('Choose a PDF up to 2 GiB');
  const header=Buffer.alloc(8);await input.read(header,0,8,0);if(!/^%PDF-\d\.\d/.test(header.toString('ascii')))throw Error('Choose a valid PDF');
  await fsp.mkdir(path.dirname(target),{recursive:true});diskSpace(path.dirname(target),before.size+PDF.freeDisk);output=await fsp.open(temporary,'wx',0o600);
  const buffer=Buffer.allocUnsafe(PDF.range),hash=crypto.createHash('sha256');let position=0;
  while(position<before.size){signal?.throwIfAborted();const {bytesRead}=await input.read(buffer,0,Math.min(buffer.length,before.size-position),position);if(!bytesRead)throw Error('PDF file changed while importing');hash.update(buffer.subarray(0,bytesRead));let written=0;while(written<bytesRead){const result=await output.write(buffer,written,bytesRead-written,position+written);if(!result.bytesWritten)throw Error('Could not write PDF');written+=result.bytesWritten;}position+=bytesRead;onProgress({label:'Copying PDF '+Math.round(position/before.size*100)+'%',percent:Math.round(position/before.size*95),bytes:position,totalBytes:before.size});}
  if(signature(before)!==signature(await input.stat()))throw Error('PDF file changed while importing');signal?.throwIfAborted();await output.sync();await output.close();output=null;await fsp.rename(temporary,target);committed=true;return {bytes:position,sha256:hash.digest('hex'),signature:signature(await fsp.stat(target))};
 }finally{await input.close();if(output)await output.close();if(!committed)await fsp.rm(temporary,{force:true}).catch(()=>{});}
}
async function range(handle,bytes,header){
 const match=/^bytes=(\d+)-(\d+)$/.exec(header||'');if(!match)return null;const start=Number(match[1]),end=Number(match[2]);
 if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<start||end>=bytes||end-start+1>PDF.range)return null;
 const data=Buffer.allocUnsafe(end-start+1);let offset=0;while(offset<data.length){const {bytesRead}=await handle.read(data,offset,data.length-offset,start+offset);if(!bytesRead)throw Error('PDF file changed during range read');offset+=bytesRead;}return {data,start,end};
}
module.exports={copyPDF,hashHandle,range,diskSpace,signature};
