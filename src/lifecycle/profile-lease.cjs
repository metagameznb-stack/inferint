'use strict';
// Electron's Windows singleton is scoped to a logon session. A separate OS pipe
// lease protects the profile across batch/desktop sessions before any data opens.
// It carries no commands or data and disappears automatically on process exit.
const fs=require('node:fs'),net=require('node:net'),crypto=require('node:crypto');
function address(root,platform=process.platform){const resolved=fs.realpathSync.native(root),id=crypto.createHash('sha256').update(platform==='win32'?resolved.toLowerCase():process.getuid()+':'+resolved).digest('hex');return platform==='win32'?'\\\\.\\pipe\\inferint-profile-'+id:'\0inferint-profile-'+id;}
async function acquire(root){
 const server=net.createServer(socket=>socket.destroy());server.maxConnections=1;
 return new Promise((resolve,reject)=>{server.once('error',error=>error.code==='EADDRINUSE'||error.code==='EACCES'?resolve(null):reject(error));server.listen(address(root),()=>{server.unref();resolve(()=>server.close());});});
}
module.exports={address,acquire};
