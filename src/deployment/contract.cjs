'use strict';
const IO=require('./io.cjs');
const SCHEMA='inferint.deployment/1',MAX_FILES=200000,MAX_BYTES=2*1024**4;
function validate(m){
 function safe(value,depth=0){if(depth>80)throw Error('Deployment nesting limit');if(value&&typeof value==='object')for(const [k,v]of Object.entries(value)){if(['__proto__','prototype','constructor'].includes(k))throw Error('Unsafe deployment key');safe(v,depth+1);}}safe(m);
 if(!m||m.schema!==SCHEMA||![1,2].includes(m.reader)||!IO.HASH.test(m.id)||typeof m.name!=='string'||!m.name.trim()||m.name.length>150||!Array.isArray(m.files)||m.files.length>MAX_FILES||!Array.isArray(m.components)||m.components.length>1000||!m.configuration||typeof m.configuration!=='object'||Array.isArray(m.configuration))throw Error('Unsupported deployment manifest');
 const names=new Set(),ids=new Set();let total=0;for(const c of m.components){if(!c||typeof c.id!=='string'||!/^[-a-zA-Z0-9_.]{1,100}$/.test(c.id)||ids.has(c.id)||!(['harness','asset','remote','unresolved'].includes(c.provider)||require('./registry.cjs').get(c.provider))||!Array.isArray(c.requires)||c.requires.length>1000)throw Error('Invalid deployment component');ids.add(c.id);}
 for(const c of m.components)for(const id of c.requires)if(!ids.has(id)||id===c.id)throw Error('Invalid deployment dependency');
 for(const c of m.components)if(!['harness','asset','remote','unresolved'].includes(c.provider)){require('./registry.cjs').component(c);if(c.cpuCommand)IO.relative(c.cpuCommand);}
 const visiting=new Set(),done=new Set(),byId=new Map(m.components.map(c=>[c.id,c]));function visit(id){if(visiting.has(id))throw Error('Deployment dependency cycle');if(done.has(id))return;visiting.add(id);for(const d of byId.get(id).requires)visit(d);visiting.delete(id);done.add(id);}for(const id of ids)visit(id);
 for(const f of m.files){IO.relative(f.target);if(names.has(f.target.toLowerCase())||!IO.HASH.test(f.sha256)||!Number.isSafeInteger(f.bytes)||f.bytes<0||!ids.has(f.component))throw Error('Invalid or duplicate deployment artifact');names.add(f.target.toLowerCase());total+=f.bytes;if(!Number.isSafeInteger(total)||total>MAX_BYTES)throw Error('Deployment exceeds size budget');}
 if(m.totalBytes!==total||!['win32'].includes(m.platform)||m.arch!=='x64')throw Error('Deployment totals or platform invalid');
 if(m.configuration.portable){if(m.reader!==2)throw Error('Portable setup requires deployment reader 2');require('../portable/setup.cjs').validate(m.configuration.portable,m.files);}
 const copy={...m};delete copy.id;if(IO.hash(copy)!==m.id)throw Error('Deployment manifest identity mismatch');return m;
}
function seal(value){const m={...value};delete m.id;return {...m,id:IO.hash(m)};}
function ordered(m){validate(m);const by=new Map(m.components.map(c=>[c.id,c])),out=[],done=new Set();function add(c){if(done.has(c.id))return;for(const id of c.requires)add(by.get(id));done.add(c.id);out.push(c);}m.components.forEach(add);return out;}
module.exports={SCHEMA,MAX_FILES,MAX_BYTES,validate,seal,ordered};
