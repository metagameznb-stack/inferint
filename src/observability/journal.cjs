'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');
const {AsyncLocalStorage} = require('node:async_hooks');
const activity = new AsyncLocalStorage(), journals = new Map(), session = crypto.randomUUID();
const MAX_BYTES = 512 * 1024 ** 2, MAX_RECORD = 64 * 1024;
const hash = value => crypto.createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex');
const secret = /secret|password|credential|authorization|cookie|api.?key|access.?token|auth.?token|^key$|^token$/i;
const content = /^(?:messages?|text|content|prompt|reasoning|query|body|raw|stdout|stderr|output|input|args|argv|arguments|command|commandLine|note|objective|description|error|reason|data|result|results|embeddings?|vectors?|logits|logprobs)$/i;
const textField = /^(?:id|.*Ids?|.*Hash|.*Sha256|fingerprint|.*Fingerprint|schema|kind|action|phase|state|status|code|type|unit|model|engine|version|driver|provider|feature|method|role|mode|source|category|confidence|level|scope|poolId|setting|gate|authority|.*_type|.*_format|gpu_layer_mode|workload|tokenCountSource|channel|name|arch|architecture|platform|release|applyMode|capability|support|topology|options|assessment|reasonCodes|checkCodes|purpose|quality)$/;
function clean(value, key = '', depth = 0) {
  if (secret.test(key)) return '[REDACTED]';
  if (content.test(key)||Array.isArray(value)&&/^(?:tokens|token_ids)$/i.test(key)) return {omitted: true, bytes: Buffer.byteLength(typeof value === 'string' ? value : JSON.stringify(value) || '')};
  if (value == null || typeof value === 'boolean') return value ?? null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (depth > 10) return {omitted: true, depthLimit: true};
  if (Array.isArray(value)) return value.slice(0, 128).map(v => clean(v, key, depth + 1));
  if (typeof value === 'object') return Object.fromEntries(Object.entries(value).slice(0, 160).map(([k,v]) => [k.slice(0,120), clean(v,k,depth+1)]));
  if (typeof value === 'string') {
    if(key==='compute'&&['cpu','cuda','vulkan','metal','rocm','auto','resident'].includes(value))return value;
    if (/^[a-f0-9]{64}$/.test(value)) return value;
    if(key==='base'){try{const u=new URL(value);if(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&!u.search&&!u.hash&&value.length<=300)return u.origin;}catch{}}
    if ((textField.test(key)||key==='engineClock') && /^[a-zA-Z0-9_.:/@+ -]{1,180}$/.test(value) && !/^(?:\/|[A-Za-z]:[\\/]|\.\.)/.test(value) && !/bearer|https?:|password|secret|api.key/i.test(value) && !/\b(?:sk|ghp|gho|ghu|ghs|ghr|github_pat|xox[baprs]|AKIA|AIza|ya29)[A-Za-z0-9_-]{6,}\b|\bey[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/i.test(value)) return value;
    return {omitted: true, bytes: Buffer.byteLength(value)};
  }
  return {omitted: true};
}
function safeId(value, name = 'identifier') {if (typeof value !== 'string' || !/^[a-zA-Z0-9_.:-]{1,180}$/.test(value)) throw Error('Invalid ' + name); return value;}
function safeKind(value) {if (typeof value !== 'string' || !/^[a-zA-Z0-9_.:-]{1,160}$/.test(value)) throw Error('Invalid diagnostic kind'); return value;}
class Journal {
  constructor(root, {maxBytes = MAX_BYTES, minimumFreeBytes = 256 * 1024 ** 2} = {}) {
    this.root = path.resolve(root, 'diagnostics'); this.file = path.join(this.root, 'activity.sqlite'); this.healthFile = path.join(this.root, 'health.json');
    this.maxBytes = maxBytes; this.minimumFreeBytes = minimumFreeBytes; this.failure = null;
  }
  failed(error) {
    if(this.failure)return null;
    try{const existing=JSON.parse(fs.readFileSync(this.healthFile,'utf8'));if(existing.healthy===false){this.failure=existing;return null;}}catch{}
    this.failure = {healthy: false, code: 'diagnostic_storage_unavailable', at: new Date().toISOString(), errorCode: /^[A-Z0-9_]+$/.test(error.code || '') ? error.code : 'STORAGE_ERROR'};
    try {fs.mkdirSync(this.root,{recursive:true,mode:0o700}); const fd=fs.openSync(this.healthFile,'w',0o600);try{fs.writeFileSync(fd,JSON.stringify(this.failure));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}} catch {}
    return null;
  }
  health() {
    let saved = null; try {saved = JSON.parse(fs.readFileSync(this.healthFile,'utf8'));} catch {}
    return this.failure || saved || {healthy: true, maxBytes: this.maxBytes, automaticDeletion: false};
  }
  keepOpen() {this.persistent=true;return this;}
  close() {this.connection?.close();this.connection=null;}
  db(work, {write = false} = {}) {
    let db;
    try {
      if (!this.health().healthy) throw Error('Diagnostic evidence has an unresolved storage gap');
      fs.mkdirSync(this.root,{recursive:true,mode:0o700});
      if (fs.lstatSync(this.root).isSymbolicLink() || fs.existsSync(this.file) && fs.lstatSync(this.file).isSymbolicLink()) throw Error('Diagnostic storage cannot traverse links');
      if (write && fs.statfsSync) {const d=fs.statfsSync(this.root);if(d.bavail*d.bsize<this.minimumFreeBytes)throw Error('Protected diagnostic disk floor');}
      db = this.connection || new DatabaseSync(this.file,{allowExtension:false});
      if(!this.connection){
      db.exec('PRAGMA busy_timeout=1000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA wal_autocheckpoint=128;');
      const v=db.prepare('PRAGMA user_version').get().user_version;if(v>1)throw Error('Unsupported diagnostic schema');
      db.exec(`CREATE TABLE IF NOT EXISTS events(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT UNIQUE NOT NULL,at TEXT NOT NULL,kind TEXT NOT NULL,record TEXT NOT NULL,previous_hash TEXT NOT NULL,hash TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS events_kind_seq ON events(kind,seq);
        CREATE TABLE IF NOT EXISTS suggestions(id TEXT PRIMARY KEY,updated TEXT NOT NULL,state TEXT NOT NULL,record TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS cursors(id TEXT PRIMARY KEY,record TEXT NOT NULL);
        PRAGMA user_version=1;`);
      if(this.persistent)this.connection=db;
      }
      const page=db.prepare('PRAGMA page_size').get().page_size;
      if (write) {const pages=db.prepare('PRAGMA page_count').get().page_count;if(pages*page>=this.maxBytes)throw Error('Diagnostic capacity reached; evidence preserved');db.exec('PRAGMA max_page_count='+Math.max(32,Math.floor(this.maxBytes/page)));db.exec('BEGIN IMMEDIATE');}
      try {this.working=(this.working||0)+1;const result=work(db);if(write)db.exec('COMMIT');return result;} catch(e) {if(write)db.exec('ROLLBACK');throw e;} finally {this.working=Math.max(0,(this.working||1)-1);}
    } catch(e) {this.failed(e);this.close();return null;} finally {if(db&&db!==this.connection){try{db.close();}catch{}}}
  }
  insert(db, kind, detail, options = {}) {
    safeKind(kind); const active=activity.getStore(), id=options.id || crypto.randomUUID();safeId(id);
    const record={schema:'inferint.activity/1',id,at:options.at || new Date().toISOString(),kind,sessionId:session,pid:process.pid,
      correlationId:options.correlationId || active?.correlationId || null,parentId:options.parentId || active?.parentId || null,
      source:options.source || 'harness',confidence:options.confidence || 'observed',context:clean(options.context || active?.context || {}),detail:clean(detail)};
    const text=JSON.stringify(record);if(Buffer.byteLength(text)>MAX_RECORD)throw Error('Diagnostic record too large');
    const duplicate=db.prepare('SELECT seq,hash,record FROM events WHERE id=?').get(id);if(duplicate){const old=JSON.parse(duplicate.record);if(old.kind!==record.kind||JSON.stringify(old.detail)!==JSON.stringify(record.detail))throw Error('Duplicate diagnostic identity changed');return {id,seq:duplicate.seq,hash:duplicate.hash};}
    const previous=db.prepare('SELECT hash FROM events ORDER BY seq DESC LIMIT 1').get()?.hash || '0'.repeat(64),digest=hash(previous+text);
    const seq=Number(db.prepare('INSERT INTO events(id,at,kind,record,previous_hash,hash) VALUES (?,?,?,?,?,?)').run(id,record.at,kind,text,previous,digest).lastInsertRowid);
    return {id,seq,hash:digest};
  }
  append(kind, detail = {}, options = {}) {return this.db(db=>this.insert(db,kind,detail,options),{write:true});}
  batch(work) {return this.db(db=>work({append:(k,d,o)=>this.insert(db,k,d,o),db}),{write:true});}
  events({after = 0, limit = 100, kind = null, latest = false} = {}) {
    if(typeof latest!=='boolean')throw Error('Invalid diagnostic ordering');if(!Number.isSafeInteger(after)||after<0||!Number.isSafeInteger(limit)||limit<1||limit>200)throw Error('Invalid diagnostic cursor');if(kind)safeKind(kind);
    return this.db(db=>{const order=latest?'DESC':'ASC',rows=(kind?db.prepare('SELECT * FROM events WHERE seq>? AND kind=? ORDER BY seq '+order+' LIMIT ?').all(after,kind,limit):db.prepare('SELECT * FROM events WHERE seq>? ORDER BY seq '+order+' LIMIT ?').all(after,limit));if(latest)rows.reverse();return rows.map(r=>({...JSON.parse(r.record),seq:r.seq,hash:r.hash}));}) || [];
  }
  evidence(ids) {
    if(!Array.isArray(ids)||!ids.length||ids.length>200||new Set(ids).size!==ids.length)throw Error('Provide distinct evidence identifiers');ids.forEach(id=>safeId(id));
    const result=this.db(db=>ids.map(id=>{const r=db.prepare('SELECT * FROM events WHERE id=?').get(id);if(!r)return {missing:true};if(hash(r.previous_hash+r.record)!==r.hash)return {damaged:true};return {...JSON.parse(r.record),seq:r.seq,hash:r.hash};}));
    if(!result)throw Error('Diagnostic evidence is unavailable');if(result.some(r=>r.damaged)){this.failed(Error('Damaged diagnostic evidence'));throw Error('Diagnostic evidence is unavailable');}if(result.some(r=>r.missing))throw Error('Diagnostic evidence is missing');return result;
  }
  summary() {const stats=this.db(db=>({events:db.prepare('SELECT COUNT(*) AS n FROM events').get().n,last:db.prepare('SELECT seq,at FROM events ORDER BY seq DESC LIMIT 1').get() || null,bytes:db.prepare('PRAGMA page_count').get().page_count*db.prepare('PRAGMA page_size').get().page_size}));return {schema:'inferint.diagnostic-status/1',...this.health(),...stats,maxBytes:this.maxBytes,contentPolicy:'metadata-only',automaticDeletion:false};}
}
function journal(root) {const key=path.resolve(root);if(!journals.has(key))journals.set(key,new Journal(key));return journals.get(key);}
function within(root, context, work, options = {}) {const prior=activity.getStore();return activity.run({journal:journal(root),correlationId:options.correlationId || crypto.randomUUID(),parentId:options.parentId ?? prior?.spanId ?? prior?.correlationId ?? null,spanId:options.spanId || null,sampled:options.sampled ?? prior?.sampled ?? false,context:{...prior?.context,...context}},work);}
function current() {return activity.getStore();}
function observe(root,kind,detail,options) {return journal(root).append(kind,detail,options);}
// Defense-in-depth for the durable audit ledger: redact secret-shaped query
// parameters (e.g. the speech realtime URL's ?api_key=) so a bare secret can
// never survive even if a connection URL is ever recorded. Non-secret params
// and bare hashes outside query strings are left untouched.
function redactQuerySecrets(text) {
  return String(text).replace(/([?&](?:api[_-]?key|key|token|secret|password)=)[^&\s"'\\]+/gi, '$1[REDACTED]');
}
module.exports={Journal,journal,within,current,observe,clean,redactQuerySecrets,hash,safeId};
