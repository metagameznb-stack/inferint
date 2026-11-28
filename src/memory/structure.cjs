'use strict';

// All offsets are UTF-16 offsets into the unchanged source. Derived data stays in memory.
const RECIPE='paragraph-section/2',TARGET=1600,MAX_CHUNK=3200,MAX_EXCERPT=6000,MAX_BLOCKS=4096;
const key=value=>value.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[.)\]:;,]+$/,'');
const slug=value=>value.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[^\p{L}\p{N}\s_-]/gu,'').trim().replace(/\s+/g,'-');
const TOKEN='(?:\\d{1,4}(?:\\.\\d{1,4}){1,5}[a-z]?|[A-Za-z][A-Za-z0-9]{1,24}[-_]\\d{1,10}|[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]+)';
const labels='(?:sections?|clauses?|rules?|appendi(?:x|ces)|figures?|tables?|requirements?|issues?|tickets?|errors?|steps?|chapters?)';
function identifiers(text){
 const found=new Set();for(const m of text.matchAll(new RegExp('(?<![\\p{L}\\p{N}_.-])('+TOKEN+')(?![\\p{L}\\p{N}_.-])','giu')))found.add(key(m[1]));
 for(const m of text.matchAll(new RegExp('(?:\\b'+labels+'\\s+|§\\s*)([A-Za-z]|\\d{1,4})(?![\\p{L}\\p{N}_.-])','giu')))found.add(key(m[1]));return [...found].slice(0,4);
}
function references(text){
 const found=[];
 for(const m of text.matchAll(/\[[^\]\r\n]{1,200}\]\(#([^\s)]+)\)/g)){try{found.push({id:decodeURIComponent(m[1]).toLocaleLowerCase('en-US'),kind:'fragment'});}catch{}}
 const pattern=new RegExp('\\b(?:see|refer(?:ring)? to|according to|as (?:defined|described|specified) in|under|except (?:as |in )?)\\s+(?:(?:'+labels+'|§)\\s+)?('+TOKEN+'|\\d{1,4}|[A-Z])(?:\\b|(?=[.,;:)\\s]))','giu');
 for(const m of text.matchAll(pattern))found.push({id:key(m[1]),kind:'identifier'});
 return found.filter((r,i,a)=>a.findIndex(x=>x.id===r.id&&x.kind===r.kind)===i).slice(0,4);
}
function lineInfo(text){
 const trimmed=text.trim(),markdown=/^(#{1,6})\s+(.+?)(?:\s+#+)?$/.exec(trimmed);
 if(markdown)return {heading:true,level:markdown[1].length,title:markdown[2],id:null};
 const numbered=/^(?:§\s*|(?:section|clause|chapter|appendix|figure|table|requirement|issue|ticket|error|step)\s+)?((?:\d{1,4}(?:\.\d{1,4}){0,5}[a-z]?|[A-Za-z][A-Za-z0-9]{1,24}[-_]\d{1,10}|[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]+|[A-Z]))(?:[.):=]|\s+[-–—:]|\s)\s*(\S.*)$/i.exec(trimmed);
 if(!numbered)return null;
 const id=key(numbered[1]);if(/^[a-z]$/i.test(id)&&! /^(?:(?:appendix|section|clause|step)\s|§)/i.test(trimmed))return null;
 const title=numbered[2],heading=title.length<=100&&!/[.!?]$/.test(title)&&!/^\d+(?:\.\d+)+[a-z]$/i.test(id);
 return {id,heading,level:id.split('.').length,title:heading?title:null};
}
function analyze(body){
 const blocks=[];let current=null,fence=null,overflow=false;
 const flush=()=>{if(current){if(blocks.length<MAX_BLOCKS)blocks.push(current);else if(!overflow){blocks.push({start:current.start,end:body.length,opaque:true});overflow=true;}current=null;}};
 for(const m of body.matchAll(/[^\n]*(?:\n|$)/g)){if(!m[0].length)continue;const raw=m[0],line=raw.replace(/[\r\n]+$/,''),start=m.index,end=start+raw.length,marker=/^\s*(`{3,}|~{3,})/.exec(line);
  if(fence){current.end=end;if(marker&&marker[1][0]===fence[0]&&marker[1].length>=fence.length){fence=null;flush();}continue;}
  if(marker){flush();fence=marker[1];current={start,end,code:true};continue;}
  if(!line.trim()){flush();continue;}
  const info=lineInfo(line);if(info){flush();current={start,end,...info};if(info.heading)flush();}
  else if(current)current.end=end;else current={start,end};
 }
 flush();
 const anchors=new Map(),headings=[];for(const block of blocks){block.refs=block.code||block.opaque?[]:references(body.slice(block.start,block.end));
  if(block.id){const list=anchors.get(block.id)||[];list.push(block);anchors.set(block.id,list);}
  if(block.heading){block.fragment=slug(block.title);headings.push(block);}
 }
 return {length:body.length,blocks,anchors,headings};
}
function safeEnd(body,end){return end<body.length&&/[\uD800-\uDBFF]/.test(body[end-1])?end-1:end;}
function split(body,layout=analyze(body)){
 const result=[];let start=0;
 while(start<body.length){let end=Math.min(start+TARGET,body.length);
  if(end<body.length){
   const crossing=layout.blocks.find(b=>b.start<end&&b.end>end);
   if(crossing&&crossing.end-start<=MAX_CHUNK)end=crossing.end;
   else {const boundary=layout.blocks.filter(b=>b.start>start+400&&b.start<=end).at(-1)?.start;if(boundary)end=boundary;else{const nl=body.lastIndexOf('\n',end);if(nl>start+400)end=nl+1;}}
  }
  end=safeEnd(body,end);if(end<=start)end=safeEnd(body,Math.min(start+TARGET,body.length));
  result.push({ordinal:result.length,start,end,text:body.slice(start,end)});if(end===body.length)break;
  // Overlap only when a single long block has to be divided; structural boundaries remain intact.
  const divided=layout.blocks.some(b=>b.start<end&&b.end>end);start=divided?Math.max(start+1,end-160):end;if(/[\uDC00-\uDFFF]/.test(body[start]))start--;
 }
 return result;
}
function expandedSpan(layout,start,end){
 const blocks=layout.blocks.filter(b=>b.start<end&&b.end>start);if(!blocks.length)return {start,end};
 const begin=Math.min(start,blocks[0].start),finish=Math.max(end,blocks.at(-1).end);return finish-begin<=MAX_EXCERPT?{start:begin,end:finish}:{start,end};
}
function parentId(id){if(/\d[a-z]$/i.test(id))return id.slice(0,-1);const dot=id.lastIndexOf('.');return dot<0?null:id.slice(0,dot);}
module.exports={RECIPE,TARGET,MAX_CHUNK,MAX_EXCERPT,MAX_BLOCKS,analyze,split,identifiers,references,expandedSpan,parentId};
