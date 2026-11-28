'use strict';
const path=require('node:path');
// Packaged bundles carry paths relative to their own manifest, never build-machine paths.
function resolveBundle(bundle,file){
 if(bundle?.relativePaths!==true)return bundle;
 const root=path.dirname(path.resolve(file));
 function visit(value){if(Array.isArray(value))return value.map(visit);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,v])=>[key,visit(v)]));if(typeof value!=='string')return value;if(value.startsWith('./')){if(value.includes('\\')||value.includes('\0'))throw Error('Invalid packaged asset path');const resolved=path.resolve(root,value),relative=path.relative(root,resolved);if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw Error('Packaged asset path escapes its bundle');return resolved;}if(path.isAbsolute(value)||/^[a-z]:/i.test(value))throw Error('Packaged bundle contains an absolute asset path');return value;}
 return visit(bundle);
}
module.exports={resolveBundle};
