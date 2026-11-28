'use strict';
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const IO=require('./io.cjs');
async function verifyApp({release,data,installationId,signal}){
 const output=path.join(data,'deployment-verification.json');if(fs.existsSync(output))fs.unlinkSync(output);
 const env={...process.env,INFERINT_DATA_DIR:data};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(path.join(release,'app/Inferint.exe'),['--inferint-self-test','--deployment-verify'],{env,windowsHide:true,stdio:'ignore'});
 await new Promise((resolve,reject)=>{const abort=()=>{child.kill();reject(Error('Harness verification cancelled'));},timer=setTimeout(()=>{child.kill();reject(Error('Harness verification timed out'));},120000);signal?.addEventListener('abort',abort,{once:true});child.once('error',finish);child.once('exit',code=>finish(code===0?null:Error('Installed harness verification failed')));function finish(error){clearTimeout(timer);signal?.removeEventListener('abort',abort);error?reject(error):resolve();}});
 const result=await IO.json(output);if(!result.passed||result.installationId!==installationId)throw Error('Harness verification receipt does not match this installation');return result;
}
module.exports={verifyApp};
