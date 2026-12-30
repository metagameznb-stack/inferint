'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {TextDecoder}=require('node:util');
const ROOT=path.resolve(__dirname,'..'),PIN=require('./benchmark-input.cjs')('topic-memory-mtg/corpus.json');
const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
const TITLES=['1. Game Concepts','2. Parts of a Card','3. Card Types','4. Zones','5. Turn Structure','6. Spells, Abilities, and Effects','7. Additional Rules','8. Multiplayer Rules','9. Casual Variants','Glossary','Credits'];
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function prepare(bytes,pin=PIN){
 assert.equal(bytes.length,pin.bytes,'Rules file byte count differs from pinned edition');assert.equal(digest(bytes),pin.sha256,'Rules file SHA-256 differs from pinned edition');
 const body=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
 assert.match(body,/These rules are effective as of November 6, 2026\./);
 const headings=TITLES.map(title=>{const hits=[...body.matchAll(new RegExp('^'+escape(title)+'\\r?$','gm'))];assert.equal(hits.length,2,'Expected contents and body heading: '+title);return {title,start:hits[1].index};});
 const sections=[{title:'Introduction and contents',start:0},...headings],parts=[];
 for(let i=0;i<sections.length;i++){
  const section=sections[i],limit=sections[i+1]?.start??body.length;let at=section.start,ordinal=0;
  while(at<limit){
   let end=Math.min(limit,at+pin.importSourceBytes);
   while(Buffer.byteLength(body.slice(at,end),'utf8')>pin.importSourceBytes)end-=Math.max(1,Math.ceil((Buffer.byteLength(body.slice(at,end),'utf8')-pin.importSourceBytes)/3));
   if(end<limit){let cut=body.lastIndexOf('\n\n',end);if(cut<=at+(end-at)/2)cut=body.lastIndexOf('\n',end);assert.ok(cut>at,'No complete line fits source budget');end=cut+1;}
   const rawText=body.slice(at,end),text=rawText.trim(),start=at+(rawText.length-rawText.trimStart().length);
   assert.ok(text.length);parts.push({key:'part-'+String(parts.length+1).padStart(2,'0'),title:section.title+(ordinal?' (continued '+(ordinal+1)+')':''),section:section.title,rawStart:at,rawEnd:end,start,end:start+text.length,text,rawText,sha256:digest(text),bytes:Buffer.byteLength(text,'utf8')});at=end;ordinal++;
  }
 }
 assert.equal(parts.map(p=>p.rawText).join(''),body,'Source partition must preserve the entire decoded document');
 const rules=[...body.matchAll(/^(\d{3}\.\d+[a-z]?)(?:\.|(?=\s))[^\r\n]*/gm)].map(m=>{const start=m.index,end=start+m[0].length,part=parts.find(p=>p.start<=start&&p.end>=end);assert.ok(part,'Numbered rule was split or omitted: '+m[1]);return {id:m[1],part:part.key,start,end,sourceStart:start-part.start,sourceEnd:end-part.start};});
 assert.equal(rules.length,pin.expectedNumberedRules);assert.equal(new Set(rules.map(r=>r.id)).size,rules.length,'Duplicate rule anchors');
 return {body,parts,rules};
}
async function load(){
 const file=path.join(ROOT,PIN.cacheFile);let bytes;
 try{bytes=await fs.readFile(file);}catch(error){if(error.code!=='ENOENT')throw error;
  const response=await fetch(PIN.url,{redirect:'error',signal:AbortSignal.timeout(60000)});if(!response.ok)throw Error('Official rules download returned HTTP '+response.status);
  if(Number(response.headers.get('content-length'))>4*1024**2)throw Error('Rules download exceeds budget');const chunks=[];let size=0;
  for await(const chunk of response.body){size+=chunk.length;if(size>4*1024**2)throw Error('Rules download exceeds budget');chunks.push(chunk);}bytes=Buffer.concat(chunks);prepare(bytes);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes,{flag:'wx'});
 }
 return prepare(bytes);
}
async function main(){
 const prepared=await load(),target=path.join(ROOT,PIN.preparedDirectory);await fs.mkdir(target,{recursive:true});
 for(const part of prepared.parts)await fs.writeFile(path.join(target,part.key+'.txt'),part.text);
 const result={schema:'inferint.memory-corpus-preparation/1',corpusId:PIN.id,rawSha256:PIN.sha256,effectiveDate:PIN.effectiveDate,rawBytes:PIN.bytes,decodedCharacters:prepared.body.length,normalization:'Strict UTF-8 decoding removes initial BOM; line endings retained; only outer source whitespace trimmed for app import',completeDocumentPartition:true,numberedRules:prepared.rules.length,parts:prepared.parts.map(({text,rawText,...part})=>({...part,file:part.key+'.txt'})),rules:prepared.rules};
 await fs.writeFile(path.join(target,'manifest.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({prepared:true,corpusId:PIN.id,sources:prepared.parts.length,numberedRules:prepared.rules.length,rawBytes:PIN.bytes,fullDocumentPreserved:true,target}));
}
if(require.main===module)main().catch(error=>{console.error(error.stack);process.exitCode=1;});
module.exports={prepare,load,PIN};
