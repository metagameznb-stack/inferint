'use strict';
const path=require('node:path');
// Shared launch contract. A profile becomes usable only after a real image probe.
function cpuArguments({model,projector,threads=4,context=4096,imageTokens=1024}){
 for(const file of [model,projector])if(typeof file!=='string'||!path.isAbsolute(file)||!file.toLowerCase().endsWith('.gguf'))throw Error('Vision requires local model and projector GGUF paths');
 if(model===projector)throw Error('Select a model and its separate compatible projector');
 if(!Number.isInteger(threads)||threads<1||threads>8||!Number.isInteger(context)||context<2048||context>8192||!Number.isInteger(imageTokens)||imageTokens<64||imageTokens>2048)throw Error('Vision CPU budget is outside supported bounds');
 return ['--model',model,'--mmproj',projector,'--device','none','--gpu-layers','0','--no-mmproj-offload','--no-kv-offload','--no-op-offload','--fit','off','--threads',String(threads),'--threads-batch',String(threads),'--ctx-size',String(context),'--parallel','1','--batch-size','256','--ubatch-size','128','--image-max-tokens',String(imageTokens),'--no-webui'];
}
function defaultProfile(profiles){const profile=profiles.find(p=>p.compute==='cpu'&&p.probed===true&&p.qualified===true);if(!profile)throw Error('No qualified CPU vision profile is available; select and qualify one explicitly');return profile.id;}
function visionArguments(config){const args=cpuArguments(config);if(!config.compute||config.compute==='cpu')return args;if(config.compute!=='cuda')throw Error('Unsupported vision compute mode');for(const flag of ['--no-mmproj-offload','--no-kv-offload','--no-op-offload'])args.splice(args.indexOf(flag),1);args[args.indexOf('--device')+1]='CUDA0';args[args.indexOf('--gpu-layers')+1]='999';args.push('--mmproj-offload','--kv-offload','--op-offload','--flash-attn','on');return args;}
function target(bundle,platform=process.platform,arch=process.arch){if(bundle?.target?.platform!==platform||bundle?.target?.arch!==arch)throw Error('Stage native vision binaries for '+platform+'/'+arch);}
module.exports={cpuArguments,visionArguments,defaultProfile,target};
