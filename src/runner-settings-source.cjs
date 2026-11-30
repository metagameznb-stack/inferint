"use strict";
// Small lexical reader for a declarative Zod subset. Source is never evaluated.
function split(text,separator=','){
 const out=[];let start=0,depth=0,quote=null,escape=false;
 for(let i=0;i<text.length;i++){const c=text[i];if(quote){if(escape)escape=false;else if(c==='\\')escape=true;else if(c===quote)quote=null;continue;}if('"\'`'.includes(c)){quote=c;continue;}if('([{'.includes(c))depth++;if(')]}'.includes(c))depth--;if(c===separator&&depth===0){out.push(text.slice(start,i));start=i+1;}}
 out.push(text.slice(start));return out;
}
function balanced(text,start){let depth=0,quote=null,escape=false;for(let i=start;i<text.length;i++){const c=text[i];if(quote){if(escape)escape=false;else if(c==='\\')escape=true;else if(c===quote)quote=null;continue;}if('"\'`'.includes(c)){quote=c;continue;}if(c===text[start])depth++;if(c===({ '(':')','{':'}','[':']'})[text[start]]&&--depth===0)return text.slice(start+1,i);}throw Error('Unbalanced declarative source');}
function zodObject(source,pointer){
 if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(pointer))throw Error('Select an explicit Zod schema identifier');
 const clean=source.replace(/\/\*[\s\S]*?\*\//g,'').replace(/^\s*\/\/.*$/gm,''),seen=new Set();
 function expression(text,depth=0){
  if(depth>12)return null;let result,chain=text;
  const reference=/^([A-Za-z_][A-Za-z0-9_]*)/.exec(text)?.[1];
  if(reference&&reference!=='z'){
   if(seen.has(reference))return null;const match=new RegExp('(?:export\\s+)?const\\s+'+reference+'\\s*=\\s*').exec(clean);if(!match)return null;seen.add(reference);result=expression(split(clean.slice(match.index+match[0].length),';')[0],depth+1);seen.delete(reference);chain=text.slice(reference.length);
  }else if(/^z\s*\.\s*object\s*\(/.test(text)){
   const start=text.indexOf('{');if(start<0)return null;result={type:'object',properties:{}};const contents=balanced(text,start);chain=text.slice(start+contents.length+2).replace(/^\s*\)/,'');
   for(const field of split(contents)){const match=/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([\s\S]+)$/.exec(field);if(!match)continue;result.properties[match[1]]=expression(match[2],depth+1)||{};}
  }else{
   const primitive=/^z\s*\.\s*(number|string|boolean)\s*\(\s*\)/.exec(text);if(primitive){result={type:primitive[1]};chain=text.slice(primitive[0].length);}
   const literal=/^z\s*\.\s*literal\(\s*(false|true|-?\d+(?:\.\d+)?|"(?:[^"\\]|\\.)*")\s*\)/.exec(text);if(literal){try{result={const:JSON.parse(literal[1])};chain=text.slice(literal[0].length);}catch{return null;}}
   const enumeration=/^z\s*\.\s*enum\s*\(/.exec(text);if(enumeration){const args=balanced(text,text.indexOf('('));chain=text.slice(text.indexOf('(')+args.length+2);let values=args.trim();try{if(!values.startsWith('[')){const m=new RegExp('const\\s+'+values+'\\s*=\\s*').exec(clean);if(!m)return null;values='['+balanced(clean,clean.indexOf('[',m.index+m[0].length))+']';}result={enum:split(values.slice(1,-1)).filter(s=>s.trim()).map(s=>JSON.parse(s))};}catch{return null;}}
  }
  if(!result)return null;
  for(let calls=0;calls<24;calls++){
   const method=/^\s*\.\s*([A-Za-z]+)\s*\(/.exec(chain);if(!method)break;const start=chain.indexOf('(',method.index),args=balanced(chain,start),name=method[1];chain=chain.slice(start+args.length+2);
   if(name==='int')result.type='integer';
   else if(['min','max','gt','lt'].includes(name)){if(!/^\s*-?\d+(?:\.\d+)?\s*$/.test(args))result['x-inferint-unresolved']=true;else result[({min:result.type==='string'?'minLength':'minimum',max:result.type==='string'?'maxLength':'maximum',gt:'exclusiveMinimum',lt:'exclusiveMaximum'})[name]]=Number(args);}
   else if(name==='or'){const other=expression(args,depth+1);if(!other)return null;result={anyOf:[result,other]};}
   else if(!['optional','default','describe'].includes(name))result['x-inferint-unresolved']=true;
  }
  return result;
 }
 const root=expression(pointer);if(!root?.properties)throw Error('Zod declaration has no supported explicit object');return root;
}
module.exports={split,balanced,zodObject};
