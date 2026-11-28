'use strict';
const fs=require('node:fs'),path=require('node:path'),{DatabaseSync}=require('node:sqlite'),{PDF}=require('./pdf-policy.cjs'),{diskSpace}=require('./pdf-files.cjs');
const VERSION='pdf-index/1;pdfjs-'+require('pdfjs-dist/package.json').version;
const terms=query=>[...new Set((query.toLowerCase().match(/[\p{L}\p{N}_]+/gu)||[]).filter(t=>t.length>1&&!new Set(['the','and','what','does','this','that','from','with','about','please','document','file','pdf','summarize','summary','give','tell','which','how','are','for']).has(t)))].slice(0,24);
function split(text){const chunks=[];for(let at=0;at<text.length;){let end=Math.min(text.length,at+2000);if(end<text.length){const boundary=Math.max(text.lastIndexOf('\n',end),text.lastIndexOf(' ',end));if(boundary>at+1500)end=boundary+1;}chunks.push(text.slice(at,end));at=end;}return chunks;}
class PdfIndex{
 constructor(root,sha256){if(!/^[a-f0-9]{64}$/.test(sha256))throw Error('Invalid PDF identity');const file=require('../core.cjs').outputPath(root,'pdf-index/'+sha256+'/text.sqlite');this.directory=path.dirname(file);fs.mkdirSync(this.directory,{recursive:true});for(const name of [file,file+'-wal',file+'-shm'])if(fs.existsSync(name)&&fs.lstatSync(name).isSymbolicLink())throw Error('PDF index cannot traverse links');this.db=new DatabaseSync(file);this.db.exec("PRAGMA journal_mode=WAL; PRAGMA cache_size=-8192; PRAGMA temp_store=FILE; PRAGMA mmap_size=0; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS pages(page INTEGER PRIMARY KEY,chars INTEGER NOT NULL,provider TEXT NOT NULL,status TEXT NOT NULL); CREATE TABLE IF NOT EXISTS chunks(id INTEGER PRIMARY KEY,page INTEGER NOT NULL,text TEXT NOT NULL); CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(text,content='chunks',content_rowid='id',tokenize='unicode61');");const version=this.get('version');if(version&&version!==VERSION)this.reset();this.set('version',VERSION);this.set('sha256',sha256);}
 get(key){const row=this.db.prepare('SELECT value FROM metadata WHERE key=?').get(key);return row?JSON.parse(row.value):undefined;}
 reset(){this.db.exec("BEGIN IMMEDIATE; DELETE FROM chunks; DELETE FROM pages; INSERT INTO search(search) VALUES('rebuild'); DELETE FROM metadata WHERE key NOT IN ('version','sha256'); COMMIT;");}
 set(key,value){this.db.prepare('INSERT OR REPLACE INTO metadata VALUES (?,?)').run(key,JSON.stringify(value));}
 state(){return {pages:this.get('pages')||0,done:this.get('done')||0,chars:this.get('chars')||0,complete:this.get('complete')===true,unreadable:this.get('unreadable')||0};}
 begin(pages){if(!Number.isSafeInteger(pages)||pages<1||pages>PDF.pages)throw Error('PDF exceeds the 100,000-page processing ceiling');const previous=this.get('pages');if(previous&&previous!==pages)throw Error('Cached PDF page count changed');this.set('pages',pages);}
 append({page,text,provider,status='read'}){
  if(!Number.isSafeInteger(page)||page!==this.state().done+1||typeof text!=='string'||text.length>PDF.pageText)throw Error('Invalid PDF page checkpoint');const chars=this.get('chars')||0;if(chars+text.length>PDF.indexText)throw Error('PDF extracted-text index reached its 512 MiB character budget; progress saved');diskSpace(this.directory,PDF.freeDisk);
  this.db.exec('BEGIN IMMEDIATE');try{this.db.prepare('INSERT INTO pages VALUES (?,?,?,?)').run(page,text.length,JSON.stringify(provider),status);const insert=this.db.prepare('INSERT INTO chunks(page,text) VALUES (?,?)'),index=this.db.prepare('INSERT INTO search(rowid,text) VALUES (?,?)');for(const chunk of split(text)){const id=insert.run(page,chunk).lastInsertRowid;index.run(id,chunk);}this.set('chars',chars+text.length);this.set('done',page);if(status!=='read')this.set('unreadable',(this.get('unreadable')||0)+1);this.db.exec('COMMIT');}catch(error){this.db.exec('ROLLBACK');throw error;}
 }
 finish(){const s=this.state();if(s.done!==s.pages)throw Error('PDF processing is incomplete');this.set('complete',true);}
 select(query,maxChars=PDF.excerpt){
  maxChars=Math.max(1000,Math.min(PDF.excerpt,maxChars));const state=this.state();let rows,selection='complete',more=false;
  if(state.chars<=maxChars)rows=this.db.prepare('SELECT id,page,text FROM chunks ORDER BY page,id').all();
  else{selection='keyword excerpts';const words=terms(query);rows=words.length?this.db.prepare('SELECT c.id,c.page,c.text FROM search JOIN chunks c ON c.id=search.rowid WHERE search MATCH ? ORDER BY bm25(search),c.page LIMIT 32').all(words.map(w=>'"'+w+'"').join(' OR ')):[];
   if(!rows.length){selection='sampled overview';rows=[];const count=this.db.prepare('SELECT COUNT(*) AS n FROM chunks').get().n,samples=Math.min(12,count,Math.max(1,Math.floor(maxChars/2000)));for(let i=0;i<samples;i++){const row=this.db.prepare('SELECT id,page,text FROM chunks WHERE id=?').get(1+Math.floor(i*(count-1)/Math.max(1,samples-1)));if(row)rows.push(row);}}
   more=true;
  }
  const picked=[];let size=0;for(const row of rows){if(size+row.text.length>maxChars){more=true;continue;}size+=row.text.length;picked.push(row);}
  picked.sort((a,b)=>a.page-b.page||a.id-b.id);const pageNumbers=[...new Set(picked.map(r=>r.page))];
  return {text:picked.map(r=>'Page '+r.page+' [excerpt '+r.id+']:\n'+r.text).join('\n\n'),provider:'PDF.js disk index',pages:pageNumbers.map(page=>({page,provider:JSON.parse(this.db.prepare('SELECT provider FROM pages WHERE page=?').get(page).provider)})),coverage:(state.complete?'Processed':'Partially processed')+' '+state.done+'/'+state.pages+' pages; '+selection+' from '+pageNumbers.length+' pages. '+(more?'Only selected excerpts are supplied; the full extracted text remains indexed locally. ':'All extracted text is supplied. ')+state.unreadable+' pages had no readable evidence. Figures, layout and OCR accuracy are not verified.',index:{...state,selection,excerptPages:pageNumbers,partialSelection:more}};
 }
 close(){this.db.close();}
}
module.exports={PdfIndex,split,terms};
