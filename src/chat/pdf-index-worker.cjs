'use strict';
const {parentPort,workerData}=require('node:worker_threads');
try{
 const index=new (require('./pdf-index.cjs').PdfIndex)(workerData.root,workerData.sha256);
 parentPort.on('message',({id,method,args})=>{try{if(!['state','begin','append','finish','select','reset','close'].includes(method))throw Error('Invalid PDF index operation');const value=index[method](...args);parentPort.postMessage({id,value});if(method==='close')parentPort.close();}catch(error){parentPort.postMessage({id,error:error.message});}});
 parentPort.postMessage({ready:true});
}catch(error){parentPort.postMessage({ready:false,error:error.message});parentPort.close();}
