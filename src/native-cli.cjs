"use strict";
// Compile reviewed argument arrays without a shell. Arity comes from pinned
// declarations; custom parsers require an explicit full argument-array review.
const scalar=v=>['string','number','boolean'].includes(typeof v)&&!String(v).includes('\0')&&(!(typeof v==='number')||Number.isFinite(v));
function remove(args,names,many=false){const out=[];for(let i=0;i<args.length;i++){const flag=names.find(n=>args[i]===n||args[i].startsWith(n+'='));if(!flag){out.push(args[i]);continue;}if(args[i]===flag){while(i+1<args.length&&!/^-(?!\d)/.test(args[i+1])){i++;if(!many)break;}}}return out;}
function compile(args,key,value,definition={}){
 const cli=definition.cli||{},names=[definition.key||key,...(cli.aliases||[]),...(cli.negative?[cli.negative]:[])],out=remove(args,names,cli.arity==='many');
 if(cli.arity==='custom')throw Error('This native flag needs a reviewed $argv launch recipe: '+key);
 if(value===null)return out;
 if(cli.arity==='boolean-optional'){if(typeof value!=='boolean')throw Error('Expected native boolean');return [...out,value?definition.key:cli.negative];}
 if(cli.arity==='flag'){if(typeof value!=='boolean')throw Error('Expected native switch');return value===(cli.action==='store_false'?false:true)?[...out,definition.key||key]:out;}
 if(cli.arity==='json'||value&&typeof value==='object'&&(!definition.cli||cli.arity==='value'&&definition.type==='json'))return [...out,key,JSON.stringify(value)];
 if(cli.arity==='many'){if(!Array.isArray(value)||value.length<(cli.minArgs||0)||value.some(v=>!scalar(v)))throw Error('Expected native argument list: '+key);return [...out,key,...value.map(String)];}
 if(value===true&&(!definition.cli||cli.arity==='optional-value'))return [...out,key];
 if(value===false&&!definition.cli)return out;
 if(Array.isArray(value)&&!definition.cli){for(const v of value){if(!scalar(v))throw Error('Invalid repeated native CLI value');out.push(key,String(v));}return out;}
 if(!scalar(value))throw Error('Expected one native CLI value: '+key);return [...out,key,String(value)];
}
const lockedGroups=[['--host','--bind','--listen-host','--listen_host','--bind-address','--host-address','--server-name'],['--port','--listen-port','--http-port','--rest_port','--rest-port','--server-port','-p'],['--model','--model-path','--model_path','--model-name','--model_name','--model-id','--model_id','--revision','--code-revision','--tokenizer-revision','--native','-m'],['--config','--config-file','--config_file'],['--api-key','--api_key','--api-key-file','--admin-key','--admin-api-key','--agent-api-key','--adminpassword','--password','--ssl-keyfile-password','--token'],['--alias','--served-model-name','--mmproj']];
function occurrences(args,names){const out=[];for(let i=0;i<args.length;i++){const n=names.find(n=>args[i]===n||args[i].startsWith(n+'='));if(n)out.push([n,args[i]===n?args[++i]:args[i].slice(n.length+1)]);}return out;}
function recipe(previous,next){
 if(!Array.isArray(next)||!next.length||next.length>200||next.some(v=>typeof v!=='string'||v.length>50000||/[\0\r\n]/.test(v)))throw Error('$argv must be a bounded array of literal arguments');
 // Keep interpreter modules/scripts and positional model arguments fixed.
 const first=previous.findIndex(v=>v.startsWith('--')),prefix=first<0?previous.length:first;
 if(JSON.stringify(previous.slice(0,prefix))!==JSON.stringify(next.slice(0,prefix)))throw Error('Launch recipe cannot replace the interpreter/module or positional model');
 for(const group of lockedGroups)if(JSON.stringify(occurrences(previous,group))!==JSON.stringify(occurrences(next,group)))throw Error('Launch identity, credentials and endpoint arguments must remain unchanged');
 return [...next];
}
function humanInteger(v){if(Number.isSafeInteger(v))return v;if(typeof v!=='string'||v.length>32)return null;const m=/^(\d+(?:\.\d+)?)([kKmMgGtT])?$/.exec(v);if(!m)return null;const n=Number(m[1])*(m[2]?(/[A-Z]/.test(m[2])?1024:1000)**('kmgt'.indexOf(m[2].toLowerCase())+1):1);return Number.isSafeInteger(n)?n:null;}
const resources={context_tokens:['--ctx-size','--max-context','--context-length','--max-model-len','--contextsize','--max_seq_len','--session-len'],parallel:['--parallel','--parallelrequests'],threads:['--threads','-t'],threads_batch:['--threads-batch'],gpu_layers:['--gpu-layers','--n-gpu-layers','--gpulayers','-ngl'],batch_size:['--batch-size','--max-batch-prefill-tokens','--max_batch_size'],ubatch_size:['--ubatch-size']};
function resourceChanges(before,after){const changes=[];for(const [id,names]of Object.entries(resources)){const old=occurrences(before,names).at(-1)?.[1],next=occurrences(after,names).at(-1)?.[1];if(old!==undefined&&next===undefined)throw Error('Removing a resource setting needs an explicit replacement value: '+id);if(next!==undefined&&old!==next){const value=humanInteger(next);if(value==null)throw Error('Resource launch value needs an explicit bounded integer: '+id);changes.push({id,label:id,to:value});}}return changes;}
module.exports={compile,recipe,resourceChanges,humanInteger,lockedGroups};
