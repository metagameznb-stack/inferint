'use strict';
const BAD=new Set(['__proto__','prototype','constructor']);
function validate(schema,depth=0,budget={nodes:0}){
 if(!schema||typeof schema!=='object'||Array.isArray(schema)||depth>4||++budget.nodes>100)throw Error('Tool schema exceeds supported structure');
 const keys=['type','description','title','enum','minimum','maximum','minLength','maxLength','items','minItems','maxItems','properties','required','additionalProperties','$schema','default'];
 if(schema.$schema!==undefined&&!['https://json-schema.org/draft/2020-12/schema','http://json-schema.org/draft-07/schema#'].includes(schema.$schema))throw Error('Unsupported schema dialect');
 if(Object.keys(schema).some(k=>!keys.includes(k)))throw Error('Unsupported tool schema keyword');
 if(!['string','integer','number','boolean','object','array'].includes(schema.type))throw Error('Unsupported tool schema type');
 for(const key of ['description','title'])if(schema[key]!==undefined&&(typeof schema[key]!=='string'||schema[key].length>1000))throw Error('Invalid schema description');
 for(const key of ['minimum','maximum'])if(schema[key]!==undefined&&(!['integer','number'].includes(schema.type)||!Number.isFinite(schema[key])))throw Error('Invalid numeric bound');
 for(const key of ['minLength','maxLength','minItems','maxItems'])if(schema[key]!==undefined&&(!Number.isSafeInteger(schema[key])||schema[key]<0||schema[key]>(key.includes('Length')?2048:32)||schema.type!==(key.includes('Length')?'string':'array')))throw Error('Invalid size bound');
 for(const [min,max]of [['minimum','maximum'],['minLength','maxLength'],['minItems','maxItems']])if(schema[min]!==undefined&&schema[max]!==undefined&&schema[min]>schema[max])throw Error('Schema bounds are inverted');
 if(schema.enum!==undefined){if(!Array.isArray(schema.enum)||!schema.enum.length||schema.enum.length>32||['object','array'].includes(schema.type))throw Error('Invalid enum');for(const value of schema.enum)argument({...schema,enum:undefined},value,depth);}
 if(schema.type==='object'){if(!schema.properties||typeof schema.properties!=='object'||Array.isArray(schema.properties)||Object.keys(schema.properties).length>24||schema.additionalProperties!==undefined&&schema.additionalProperties!==false)throw Error('Objects must declare bounded properties');for(const [key,value]of Object.entries(schema.properties)){if(!/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(key)||/[\x00-\x20]/.test(key)||BAD.has(key))throw Error('Unsafe parameter name');validate(value,depth+1,budget);}if(schema.required!==undefined&&(!Array.isArray(schema.required)||new Set(schema.required).size!==schema.required.length||schema.required.some(k=>!Object.hasOwn(schema.properties,k))))throw Error('Invalid required fields');}
 else if(schema.properties!==undefined||schema.required!==undefined||schema.additionalProperties!==undefined)throw Error('Object keywords on a non-object');
 if(schema.type==='array')validate(schema.items,depth+1,budget);else if(schema.items!==undefined)throw Error('Array items on a non-array');
 if(Object.hasOwn(schema,'default'))argument(schema,schema.default,depth);
 return schema;
}
function argument(schema,value,depth=0){if(depth>4)throw Error('Arguments exceed depth limit');const type=schema.type;if(type==='object'){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!Object.hasOwn(schema.properties,k)))throw Error('Unexpected argument fields');for(const key of schema.required||[])if(!Object.hasOwn(value,key))throw Error('Missing required argument: '+key);for(const [key,v]of Object.entries(value))argument(schema.properties[key],v,depth+1);}
 else if(type==='array'){if(!Array.isArray(value)||value.length<(schema.minItems||0)||value.length>Math.min(schema.maxItems??32,32))throw Error('Array argument exceeds bounds');for(const item of value)argument(schema.items,item,depth+1);}
 else{if(type==='integer'?!Number.isSafeInteger(value):type==='number'?!Number.isFinite(value):typeof value!==type)throw Error('Invalid argument type');if(type==='string'&&(value.length<(schema.minLength||0)||value.length>Math.min(schema.maxLength??2048,2048)||/[\x00-\x1f]/.test(value)))throw Error('String argument exceeds bounds');if(['integer','number'].includes(type)&&(schema.minimum!==undefined&&value<schema.minimum||schema.maximum!==undefined&&value>schema.maximum))throw Error('Number argument exceeds bounds');if(schema.enum!==undefined&&!schema.enum.includes(value))throw Error('Argument is outside enum');}return value;}
function input(schema,args){validate(schema);if(schema.type!=='object')throw Error('Tool input must be an object');if(Buffer.byteLength(JSON.stringify(args)??'')>32768)throw Error('Tool arguments exceed 32 KiB');argument(schema,args);return args;}
module.exports={validate,argument,input};
