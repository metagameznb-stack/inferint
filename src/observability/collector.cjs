'use strict';
const fs=require('node:fs'),path=require('node:path'),{StringDecoder}=require('node:string_decoder'),{DatabaseSync}=require('node:sqlite');
const {journal,hash}=require('./journal.cjs');
const UNIT={B:1,KiB:1024,MiB:1024**2,GiB:1024**3,KB:1000,MB:1e6,GB:1e9};
function allocation(line) {
  // Engine text is untrusted: retain only a typed allocation observation, never arbitrary log text.
  const m=line.match(/^\s*(?:[A-Za-z0-9_:. -]{0,100}:\s*)?(CUDA\d+|CUDA_Host|CPU(?:_Mapped)?|Vulkan\d+|ROCm\d+|Metal)\s+(?:(KV|compute|model|output|recurrent|state|graph|RS|SSM)\s+)?buffer size\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*(B|KiB|MiB|GiB|KB|MB|GB)\s*$/i);
  if(!m)return null;const unit=Object.keys(UNIT).find(u=>u.toLowerCase()===m[4].toLowerCase()),bytes=Math.ceil(Number(m[3])*UNIT[unit]);
  if(!Number.isSafeInteger(bytes)||bytes<0)return null;
  return {poolId:m[1],category:(m[2]||'unspecified').toLowerCase(),bytes,engineClock:line.match(/^\s*(\d+\.\d+\.\d+\.\d+)\s+[DIWE]\s/)?.[1] || null,source:'engine-allocation-log',confidence:'reported'};
}
class Collector {
  constructor(root) {this.root=root;this.journal=journal(root);this.busy=false;}
  stream(identity, channel) {
    const decoder=new StringDecoder('utf8');let pending='',discarded=0;
    const write=text=>{pending+=text;let newline;while((newline=pending.indexOf('\n'))>=0){const line=pending.slice(0,newline).replace(/\r$/,'');pending=pending.slice(newline+1);this.line(identity,channel,line,discarded);discarded=0;}if(Buffer.byteLength(pending)>16384){discarded+=Buffer.byteLength(pending);pending='';}};
    return {write:bytes=>write(decoder.write(bytes)),end:()=>{write(decoder.end());if(pending||discarded)this.line(identity,channel,pending,discarded);pending='';}};
  }
  line(identity,channel,line,discarded=0,options={}) {
    const draft=speculation(line);if(draft)return this.journal.append('engine.speculation.reported',{...draft,channel,discardedBytes:discarded},{context:identity,source:'engine-output',confidence:'reported',...options});
    const detail=allocation(line);
    return this.journal.append(detail?'engine.allocation.reported':'engine.output.observed',detail?{...detail,channel,discardedBytes:discarded}:{channel,bytes:Buffer.byteLength(line),discardedBytes:discarded,code:/\b(?:out of memory|alloc.*fail|cuda.*error)\b/i.test(line)?'allocation_error':/^\s*(?:error|fatal)\b/i.test(line)?'engine_error':'unclassified'},
      {context:identity,source:'engine-output',confidence:'reported',...options});
  }
  async poll() {
    if(this.busy)return;this.busy=true;
    try {this.runtime();this.controlLogs();} finally {this.busy=false;}
  }
  runtime() {
    const file=path.join(this.root,'runtime','runtime.sqlite');if(!fs.existsSync(file)||fs.lstatSync(file).isSymbolicLink())return;
    let db;
    try {
      db=new DatabaseSync(file,{readOnly:true,allowExtension:false});db.exec('PRAGMA busy_timeout=100');
      const installation=db.prepare("SELECT value FROM meta WHERE key='installation'").get()?.value;if(!installation)return;
      const key='runtime:'+installation,prior=this.journal.db(out=>out.prepare('SELECT record FROM cursors WHERE id=?').get(key)),after=prior?JSON.parse(prior.record).seq:0;
      const rows=db.prepare('SELECT * FROM events WHERE seq>? ORDER BY seq LIMIT 200').all(after);if(!rows.length)return;
      this.journal.batch(({append,db:out})=>{
        for(const r of rows)append('runtime.'+r.kind,{jobId:r.job_id,...JSON.parse(r.detail)},{id:hash(key+':'+r.seq),at:new Date(r.time).toISOString(),source:'committed-runtime-ledger'});
        if(rows.length)out.prepare('INSERT OR REPLACE INTO cursors VALUES (?,?)').run(key,JSON.stringify({seq:rows.at(-1).seq}));
      });
    } catch(e) {this.journal.append('collector.runtime.deferred',{code:'runtime_read_unavailable'});} finally {db?.close();}
  }
  controlLogs() {
    const dir=path.join(this.root,'runner-control');if(!fs.existsSync(dir)||fs.lstatSync(dir).isSymbolicLink())return;
    const candidates=[];
    for(const name of fs.readdirSync(dir).filter(n=>/^process-[a-zA-Z0-9-]{1,100}\.log$/.test(n)).slice(0,32)) {
      const file=path.join(dir,name),s=fs.lstatSync(file);if(!s.isFile()||s.isSymbolicLink())continue;
      candidates.push({name,file,key:'engine-file:'+hash({name,ino:s.ino,birth:s.birthtimeMs}),s});
    }
    if(!candidates.length)return;
    // Read every cursor in one pass so an unchanged log costs no per-file DB open,
    // file read or hash. A file is skipped only when its size AND mtime match what
    // was last consumed: an append, truncate or rewrite changes size or mtime, and a
    // replacement changes ino/birth (a new cursor key), so real data is never skipped.
    const cursors=this.journal.db(db=>{const map={};for(const c of candidates){const row=db.prepare('SELECT record FROM cursors WHERE id=?').get(c.key);if(row)map[c.key]=JSON.parse(row.record);}return map;});
    if(!cursors)return;
    for(const {name,file,key,s} of candidates){
      const prior=cursors[key]||{};
      if(prior.seenSize===s.size&&prior.seenMtime===s.mtimeMs)continue;
      this.journal.batch(({append,db})=>{
        let offset=prior.offset || 0,generation=prior.generation || 0;
        let prefix=null;if(prior.prefixBytes){const b=Buffer.alloc(prior.prefixBytes),f=fs.openSync(file,'r');try{fs.readSync(f,b,0,b.length,0);}finally{fs.closeSync(f);}prefix=hash(b.toString('base64'));}
        if(s.size<offset||prior.prefixHash&&prefix!==prior.prefixHash){append('collector.engine.rotated',{code:'file_replaced_or_truncated'});offset=0;generation++;}
        if(s.size===offset)return;const bytes=Buffer.alloc(Math.min(256*1024,s.size-offset)),fd=fs.openSync(file,'r');let length;try{length=fs.readSync(fd,bytes,0,bytes.length,offset);}finally{fs.closeSync(fd);}
        let consumed=0;for(let i=0;i<length;i++)if(bytes[i]===10){const line=bytes.subarray(consumed,i).toString('utf8').replace(/\r$/,''),detail=allocation(line);append(detail?'engine.allocation.reported':'engine.output.observed',{...(detail||{bytes:i-consumed,code:'unclassified'}),lineOffset:offset+consumed,fileGeneration:generation},{id:hash(key+':'+generation+':'+offset+':'+consumed),context:{bindingId:name.slice(8,-4)},source:'engine-output',confidence:'reported'});consumed=i+1;}
        if(!consumed&&length===256*1024){append('collector.engine.line_omitted',{bytes:length,code:'oversized_engine_line'},{id:hash(key+':'+generation+':'+offset+':oversized')});consumed=length;}
        if(consumed){const prefixBytes=Math.min(64,offset+consumed),prefixBuffer=Buffer.alloc(prefixBytes),f=fs.openSync(file,'r');try{fs.readSync(f,prefixBuffer,0,prefixBytes,0);}finally{fs.closeSync(f);}db.prepare('INSERT OR REPLACE INTO cursors VALUES (?,?)').run(key,JSON.stringify({offset:offset+consumed,generation,prefixBytes,prefixHash:hash(prefixBuffer.toString('base64')),seenSize:s.size,seenMtime:s.mtimeMs}));}
      });
    }
  }
}
function speculation(line){const m=/^\s*(?:[0-9:.]+ [DIWE] )?slot\s+print_timing:\s+id\s+\d+\s*\|\s*task\s+\d+\s*\|\s*draft acceptance\s*=\s*([\d.]+)\s*\(\s*(\d+) accepted\s*\/\s*(\d+) generated\),\s*mean len\s*=\s*([\d.]+)\s*$/.exec(line);if(!m)return null;const [acceptance,accepted,generated,meanLength]=m.slice(1).map(Number);if(!Number.isFinite(acceptance)||acceptance<0||acceptance>1||!Number.isSafeInteger(accepted)||!Number.isSafeInteger(generated)||accepted>generated||!Number.isFinite(meanLength)||meanLength<0)return null;return {acceptance,accepted,generated,meanLength};}
module.exports={Collector,allocation,speculation};
