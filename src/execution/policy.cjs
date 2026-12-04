'use strict';
const path=require('node:path'),os=require('node:os');
const {hash}=require('../tasks/service.cjs');
const DEFAULT_ENV=['SystemRoot','WINDIR','PATH','PATHEXT','TEMP','TMP','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','LANG','LC_ALL'];
let windowsIdentity;function localIdentity(){const info=os.userInfo();if(process.platform==='win32'&&!windowsIdentity){const {helperPath}=require('./native-runner.cjs');const probe=JSON.parse(require('node:child_process').execFileSync(helperPath(),['probe'],{windowsHide:true,timeout:5000,maxBuffer:16384,encoding:'utf8'}));if(probe.elevated)throw Error('Relaunch Inferint normally; administrator elevation is not a coding permission');if(!/^S-1-/.test(probe.sid))throw Error('Native worker did not return a valid controller SID');windowsIdentity=probe;}if(process.platform!=='win32'&&info.uid===0)throw Error('Run coding workers under a normal user account, not root');return {host:os.hostname(),platform:process.platform,user:info.username,uid:info.uid,...(windowsIdentity?{sid:windowsIdentity.sid}:{} )};}
function executionPolicy(config,{identity=localIdentity()}={}){
 const runtime={identity:'current-user',isolation:'none',network:'inherit-user',...(config.execution||{})};
 if(!['current-user','scoped-account'].includes(runtime.identity)||!['none','appcontainer','linux-worker'].includes(runtime.isolation))throw Error('Unsupported execution identity or isolation policy');
 if(Object.keys(runtime).some(key=>!['identity','isolation','network','accountId','includeDependencies','memoryMiB','cpuPercent','maxProcesses'].includes(key)))throw Error('Unknown execution policy capability');
 for(const [name,min,max]of [['memoryMiB',128,8192],['cpuPercent',1,100],['maxProcesses',1,256]])if(runtime[name]!==undefined&&(!Number.isSafeInteger(runtime[name])||runtime[name]<min||runtime[name]>max))throw Error('Invalid '+name+' limit');
 if(runtime.includeDependencies!==undefined&&typeof runtime.includeDependencies!=='boolean')throw Error('Invalid dependency permission');
 if(runtime.isolation==='none'&&runtime.network==='deny')throw Error('Network denial requires an isolation provider; host fallback is forbidden');
 if(!['inherit-user','deny'].includes(runtime.network))throw Error('Unsupported network policy');
 if(runtime.identity==='scoped-account'&&(typeof runtime.accountId!=='string'||!runtime.accountId))throw Error('A provisioned local worker identity is required');
 if(runtime.isolation!=='none'&&runtime.network!=='deny')throw Error('Isolated workers require an explicit deny-network policy');
 const env=config.environmentNames||DEFAULT_ENV;
 if(!Array.isArray(env)||env.length>100||env.some(n=>typeof n!=='string'||!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(n)))throw Error('Invalid environment allowlist');
 const policy={...(config.projectMap===true?{projectMap:true}:{}),schema:'harbor.execution-policy/1',owner:identity,chatId:config.chatId,root:path.resolve(config.root),commands:config.commands,verifications:config.verifications,verificationPins:config.verificationPins||null,maxMinutes:config.maxMinutes||30,runtime,environmentNames:[...new Set(env)].sort(),...(config.repository?{repository:config.repository}:{})};
 return {...policy,revision:hash(policy)};
}
function environmentFor(policy,source=process.env){
 const out={};for(const name of policy.environmentNames){const entry=Object.entries(source).find(([key])=>process.platform==='win32'?key.toLowerCase()===name.toLowerCase():key===name);if(entry)out[entry[0]]=entry[1];}
 return out;
}
function assertLocalPolicy(policy,config,options){const expected=executionPolicy(config,options);if(policy.schema!=='harbor.execution-policy/1'||policy.revision!==expected.revision)throw Error('Execution policy changed; review the run before continuing');return expected;}
function approvePolicy(config,options){const policy=executionPolicy(config,options);return {schema:'harbor.local-approval/1',owner:policy.owner,revision:policy.revision,at:new Date().toISOString()};}
function assertApproved(config,options){const policy=executionPolicy(config,options);if(config.approval?.schema!=='harbor.local-approval/1'||config.approval.revision!==policy.revision||hash(config.approval.owner)!==hash(policy.owner))throw Error('Execution policy changed or belongs to another local identity; review coding settings again');return policy;}
module.exports={approvePolicy,assertApproved,executionPolicy,environmentFor,assertLocalPolicy,localIdentity,DEFAULT_ENV};
