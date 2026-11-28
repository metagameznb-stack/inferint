'use strict';
// Initial engineering budgets, not claims that every PDF below the ceiling fits.
const MiB=1024**2,GiB=1024**3;
const PDF=Object.freeze({bytes:2*GiB,range:MiB,pages:100000,pageText:MiB,batch:32,pageMs:60000,openMs:90000,jobMs:30*60000,indexText:512*MiB,freeDisk:128*MiB,memory:1024*MiB,preview:24000,excerpt:40000});
function estimate(bytes,freeMemory=require('node:os').freemem()){
 return {fileBytes:bytes,parserAddressSpaceBytes:bytes,copyBufferBytes:PDF.range,minimumFreeDiskBytes:bytes+PDF.freeDisk,workingSetBudgetBytes:Math.max(128*MiB,Math.min(PDF.memory,Math.floor(freeMemory/3))),qualification:'Estimates; PDF complexity and decompression may exceed budgets. PDF.js reserves a file-sized parser buffer.'};
}
module.exports={PDF,estimate};
