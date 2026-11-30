"use strict";
// Bounded declarative checks: no downloaded validators, regex execution or code.
const types=new Set(['integer','number','boolean','string','array','object','null']);
function matchesType(v,t){return t==='null'?v===null:t==='integer'?Number.isSafeInteger(v):t==='number'?typeof v==='number'&&Number.isFinite(v):t==='array'?Array.isArray(v):t==='object'?v!==null&&typeof v==='object'&&!Array.isArray(v):typeof v===t;}
function canonical(v){return JSON.stringify(v&&typeof v==='object'?Array.isArray(v)?v.map(x=>JSON.parse(canonical(x))):Object.fromEntries(Object.keys(v).sort().map(k=>[k,JSON.parse(canonical(v[k]))])):v);}
function schema(value,definition,label='native setting',depth=0){
 if(depth>20)throw Error('Native validation exceeds nesting budget');
 if(!definition||typeof definition!=='object'||Array.isArray(definition))throw Error('Invalid native validation schema');
 if(definition.type){const ts=Array.isArray(definition.type)?definition.type:[definition.type];if(ts.some(t=>!types.has(t)))throw Error('Unsupported native schema type');if(!ts.some(t=>matchesType(value,t)))throw Error('Invalid native type: '+label);}
 if(definition.enum&&!definition.enum.some(x=>canonical(x)===canonical(value)))throw Error('Native value outside declared choices: '+label);
 if(Object.hasOwn(definition,'const')&&canonical(definition.const)!==canonical(value))throw Error('Native constant mismatch: '+label);
 for(const key of ['allOf','anyOf','oneOf'])if(definition[key]){const accepted=definition[key].map(d=>{try{schema(value,d,label,depth+1);return true;}catch{return false;}}).filter(Boolean).length;if(key==='allOf'?accepted!==definition[key].length:key==='oneOf'?accepted!==1:accepted===0)throw Error('Native value violates '+key+': '+label);}
 if(typeof value==='number')for(const [key,bad]of [['minimum',n=>value<n],['maximum',n=>value>n],['exclusiveMinimum',n=>value<=n],['exclusiveMaximum',n=>value>=n]])if(Number.isFinite(definition[key])&&bad(definition[key]))throw Error('Native numeric boundary violated: '+label);
 if(typeof value==='string')for(const [key,bad]of [['minLength',n=>[...value].length<n],['maxLength',n=>[...value].length>n]])if(Number.isSafeInteger(definition[key])&&bad(definition[key]))throw Error('Native string length violated: '+label);
 if(Array.isArray(value)){
  if(Number.isInteger(definition.minItems)&&value.length<definition.minItems||Number.isInteger(definition.maxItems)&&value.length>definition.maxItems)throw Error('Native array length violated: '+label);
  if(definition.uniqueItems&&new Set(value.map(canonical)).size!==value.length)throw Error('Native array requires unique values: '+label);
  if(definition.items)for(let i=0;i<value.length;i++)schema(value[i],definition.items,label+'['+i+']',depth+1);
 }
 if(value&&typeof value==='object'&&!Array.isArray(value)){
  for(const key of definition.required||[])if(!Object.hasOwn(value,key))throw Error('Required native field missing: '+label+'.'+key);
  for(const [key,v]of Object.entries(value)){if(Object.hasOwn(definition.properties||{},key))schema(v,definition.properties[key],label+'.'+key,depth+1);else if(definition.additionalProperties===false)throw Error('Unknown native property: '+label+'.'+key);else if(definition.additionalProperties&&typeof definition.additionalProperties==='object')schema(v,definition.additionalProperties,label+'.'+key,depth+1);}
 }
}
function rules(spec,native){for(const rule of spec||[]){const values=rule.scope.split('.').reduce((v,k)=>v&&Object.hasOwn(v,k)?v[k]:null,native)||{},present=k=>Object.hasOwn(values,k)&&values[k]!==null;
 if(rule.when&&(!present(rule.when.key)||Object.hasOwn(rule.when,'equals')&&canonical(values[rule.when.key])!==canonical(rule.when.equals)))continue;
 if(rule.atMostOne?.filter(present).length>1)throw Error('Mutually exclusive native settings: '+rule.atMostOne.join(', '));
 for(const key of rule.require||[])if(!present(key))throw Error('Native dependency required: '+key);
 for(const key of rule.forbid||[])if(present(key))throw Error('Native settings conflict: '+key);
 if(rule.lte&&rule.lte.every(present)&&typeof values[rule.lte[0]]==='number'&&typeof values[rule.lte[1]]==='number'&&values[rule.lte[0]]>values[rule.lte[1]])throw Error('Native ordering constraint: '+rule.lte.join(' <= '));
}}
// Preserve a supported JSON Schema subset. Anything omitted remains unresolved.
function project(def,resolve=x=>x,seen=new Set(),depth=0){
 if(depth>16)return {schema:{},complete:false};def=resolve(def);if(!def||typeof def!=='object'||seen.has(def))return {schema:{},complete:false};const next=new Set(seen);next.add(def);const out={};let complete=true;
 for(const key of Object.keys(def))if(!['type','enum','const','minimum','maximum','exclusiveMinimum','exclusiveMaximum','minLength','maxLength','minItems','maxItems','uniqueItems','items','properties','required','additionalProperties','anyOf','oneOf','allOf','title','description','default','nullable','examples','example','deprecated','format'].includes(key))complete=false;
 for(const key of ['type','enum','const','minimum','maximum','exclusiveMinimum','exclusiveMaximum','minLength','maxLength','minItems','maxItems','uniqueItems','required'])if(Object.hasOwn(def,key))out[key]=def[key];
 if(out.type==='null'){}else if(out.type&&!([].concat(out.type).every(t=>types.has(t)))){delete out.type;complete=false;}
 for(const key of ['anyOf','oneOf','allOf'])if(Array.isArray(def[key]))out[key]=def[key].map(d=>{const p=project(d,resolve,next,depth+1);complete&&=p.complete;return p.schema;});
 if(def.items){const p=project(def.items,resolve,next,depth+1);out.items=p.schema;complete&&=p.complete;}
 if(def.properties){out.properties={};for(const [key,d]of Object.entries(def.properties)){if(['__proto__','constructor','prototype'].includes(key))throw Error('Unsafe native schema key');const p=project(d,resolve,next,depth+1);out.properties[key]=p.schema;complete&&=p.complete;}}
 if(typeof def.additionalProperties==='boolean')out.additionalProperties=def.additionalProperties;else if(def.additionalProperties){const p=project(def.additionalProperties,resolve,next,depth+1);out.additionalProperties=p.schema;complete&&=p.complete;}
 if(def.nullable===true&&out.type&&!Array.isArray(out.type))out.type=[out.type,'null'];
 return {schema:out,complete};
}
module.exports={schema,rules,project};
