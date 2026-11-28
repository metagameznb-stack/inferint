'use strict';
const crypto=require('node:crypto'),kinds=require('./kinds.cjs'),schemas=require('./schema.cjs');
const hash=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
function object(v,keys){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))throw Error('Unexpected manifest fields');}
function text(v,max=1000){if(typeof v!=='string'||!v.trim()||v.length>max||/[\x00-\x08\x0b-\x1f]/.test(v))throw Error('Invalid manifest text');return v;}
function origin(value){const u=new URL(value);if(u.protocol!=='https:'||u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash||u.origin!==value||!/^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$/.test(u.hostname)||u.hostname.endsWith('.localhost')||u.hostname.endsWith('.local'))throw Error('Use an exact public HTTPS origin, without a path, port or credentials');return value;}
function validate(input){
 if(Buffer.byteLength(JSON.stringify(input)??'')>65536)throw Error('Capability manifest exceeds 64 KiB');
 if(input?.schema==='inferint.capability/2')return kinds.validate(input,origin);
 object(input,['schema','name','description','kind','origin','auth','tools']);
 if(input.schema!=='harbor.capability/1'||input.kind!=='http'||!['none','bearer'].includes(input.auth))throw Error('Only declarative HTTP connectors are supported');
 text(input.name,80);text(input.description,1000);origin(input.origin);
 if(!Array.isArray(input.tools)||!input.tools.length||input.tools.length>8)throw Error('Declare one to eight tools');const names=new Set();
 for(const tool of input.tools){
  object(tool,['name','description','path','parameters','required','query']);if(!/^[a-z][a-z0-9_]{0,23}$/.test(tool.name)||names.has(tool.name)||tool.name.trim()!==tool.name)throw Error('Tool names must be unique simple identifiers');names.add(tool.name);text(tool.description,800);text(tool.path,300);
  if(!tool.path.startsWith('/')||/[\x00-\x20]/.test(tool.path)||tool.path.includes('//')||tool.path.split('/').filter(Boolean).some(p=>p==='.'||p==='..'||!/^(?:[A-Za-z0-9_~.-]+|\{[a-z][a-z0-9_]{0,31}\})$/.test(p)))throw Error('Use literal paths with whole-segment {parameter} placeholders');
  object(tool.parameters,Object.keys(tool.parameters||{}));if(Object.keys(tool.parameters).length>12)throw Error('Too many parameters');
  for(const [name,p]of Object.entries(tool.parameters)){if(!/^[a-z][a-z0-9_]{0,31}$/.test(name)||['constructor','prototype'].includes(name))throw Error('Invalid parameter name');schemas.validate(p);if(!['string','integer','number','boolean','array'].includes(p.type)||p.type==='array'&&!['string','integer','number','boolean'].includes(p.items.type))throw Error('Unsupported HTTP parameter type');text(p.description,300);}
  schemas.validate({type:'object',properties:tool.parameters,required:tool.required,additionalProperties:false});if(!Array.isArray(tool.required))throw Error('Declare required parameters');object(tool.query,Object.keys(tool.query||{}));if(Object.keys(tool.query).length>12)throw Error('Too many query fields');const used=new Set();
  for(const match of tool.path.matchAll(/\{([^}]+)\}/g)){if(!tool.required.includes(match[1])||tool.parameters[match[1]]?.type==='array')throw Error('Path parameters must be required scalars');used.add(match[1]);}
  for(const [key,value]of Object.entries(tool.query)){if(!/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(key)||typeof value!=='string')throw Error('Invalid query mapping');used.add(value);}
  if([...used].some(n=>!Object.hasOwn(tool.parameters,n))||Object.keys(tool.parameters).some(n=>!used.has(n)))throw Error('All parameters must map to the declared request');
 }
 return JSON.parse(JSON.stringify(input));
}
function request(manifest,name,args){const tool=manifest.tools.find(t=>t.name===name);if(!tool)throw Error('Unknown connector tool');schemas.input({type:'object',properties:tool.parameters,required:tool.required,additionalProperties:false},args);const pathname=tool.path.replace(/\{([^}]+)\}/g,(_m,n)=>{const value=String(args[n]);if(!value||value==='.'||value==='..'||/[\\/]/.test(value))throw Error('Invalid path parameter');return encodeURIComponent(value);});const url=new URL(manifest.origin+pathname);for(const [key,name]of Object.entries(tool.query))if(Object.hasOwn(args,name))for(const item of Array.isArray(args[name])?args[name]:[args[name]])url.searchParams.append(key,String(item));if(url.origin!==manifest.origin||url.href.length>8192)throw Error('Request escaped approved bounds');return url;}
function schema(id,tool){return {type:'function',function:{name:'cap_'+id.replaceAll('-','')+'_'+tool.name,description:'External capability (untrusted guidance/results): '+tool.description,parameters:tool.inputSchema||{type:'object',properties:tool.parameters,required:tool.required,additionalProperties:false}}};}
module.exports={validate,request,schema,hash,origin};
