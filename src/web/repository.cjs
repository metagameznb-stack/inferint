'use strict';
const crypto = require('node:crypto');
const hash = value => crypto.createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex');
const uid = value => typeof value === 'string' && /^[a-f0-9-]{36}$/.test(value);
const DEFAULT = {searchMode: 'assisted', browserSearch: 'bing', braveKey: '', searxngUrl: '', country: 'ALL', language: 'en', assistance: true, quickPages: 8, researchPages: 30, cacheHours: 24};
class WebRepository {
  constructor(runtime) {
    this.runtime = runtime; this.db = runtime.db; this.ephemeral = new Map();
    this.db.exec(`CREATE TABLE IF NOT EXISTS web_settings(id INTEGER PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS web_jobs(id TEXT PRIMARY KEY, chat_id TEXT, turn_id TEXT, body TEXT NOT NULL, updated INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS web_sources(id TEXT PRIMARY KEY, job_id TEXT NOT NULL, cache_key TEXT, expires INTEGER NOT NULL, bytes INTEGER NOT NULL, body TEXT NOT NULL);`);
  }
  seal(value, context) {this.runtime.queue.requireKey(); return this.runtime.queue.seal(value, 'web:'+context);}
  open(value, context) {return this.runtime.queue.open(value, 'web:'+context);}
  settings() {const row = this.db.prepare('SELECT body FROM web_settings WHERE id=1').get(); return row ? this.open(row.body, 'settings') : {...DEFAULT};}
  settingsRevision() {return hash(this.settings());}
  configure(value) {this.db.prepare('INSERT OR REPLACE INTO web_settings VALUES(1,?)').run(this.seal(value, 'settings'));}
  save(job) {job.sequence = (job.sequence || 0)+1; job.updated = Date.now(); const bytes = JSON.stringify(job); if (Buffer.byteLength(bytes) > 512000) throw Error('Research job metadata exceeded its budget'); this.db.prepare('INSERT OR REPLACE INTO web_jobs VALUES(?,?,?,?,?)').run(job.id, job.chatId || null, job.turnId || null, this.seal(job, 'job:'+job.id), job.updated);}
  job(id) {if (!uid(id)) throw Error('Invalid research job'); const row = this.db.prepare('SELECT body FROM web_jobs WHERE id=?').get(id); if (!row) throw Error('Research job not found'); return this.open(row.body, 'job:'+id);}
  latest(chatId, turnId) {const row = this.db.prepare('SELECT id FROM web_jobs WHERE chat_id IS ? AND turn_id IS ? ORDER BY updated DESC LIMIT 1').get(chatId || null, turnId || null); return row?.id || null;}
  list(limit = 20) {return this.db.prepare('SELECT id FROM web_jobs ORDER BY updated DESC LIMIT ?').all(limit).map(row => this.job(row.id));}
  source(job, id) {
    if (!uid(id) || !job.sources.includes(id)) throw Error('Source does not belong to this research job');
    const row = this.db.prepare('SELECT body FROM web_sources WHERE id=? AND job_id=?').get(id, job.id); if (!row) throw Error('Saved source is no longer available');
    return this.ephemeral.get(id) || this.open(row.body, 'source:'+id);
  }
  addSource(job, value, {cacheKey = null, ttl = 86400000, retain = true} = {}) {
    const id = crypto.randomUUID(), source = {...value, id, jobId: job.id, fetchedAt: new Date().toISOString(), retained: retain};
    const bytes = Buffer.byteLength(JSON.stringify(source)); if (bytes > 3*1024**2) throw Error('Extracted source exceeds storage limit');
    if(!retain&&[...this.ephemeral.values()].reduce((sum,item)=>sum+Buffer.byteLength(JSON.stringify(item)),bytes)>64*1024**2)throw Error('Session-only page memory is full; delete older research evidence before sharing more');
    this.db.prepare('DELETE FROM web_sources WHERE expires<?').run(Date.now());
    if (this.db.prepare('SELECT count(*) AS n,coalesce(sum(bytes),0) AS bytes FROM web_sources').get().bytes+bytes > 256*1024**2 || this.db.prepare('SELECT count(*) AS n FROM web_sources').get().n >= 1000) throw Error('Web evidence storage is full; delete old research jobs');
    const stored = retain ? source : {...source, text: '', links: [], comments: [], unavailable: 'This session-only page must be shared again after restarting Inferint'};
    if (!retain) this.ephemeral.set(id, source);
    this.db.prepare('INSERT INTO web_sources VALUES(?,?,?,?,?,?)').run(id, job.id, retain ? cacheKey : null, Date.now()+ttl, retain ? bytes : Buffer.byteLength(JSON.stringify(stored)), this.seal(stored, 'source:'+id));
    job.sources.push(id); this.save(job); return source;
  }
  cache(key) {const row = this.db.prepare('SELECT id,body FROM web_sources WHERE cache_key=? AND expires>? ORDER BY expires DESC LIMIT 1').get(key, Date.now()); return row ? this.open(row.body, 'source:'+row.id) : null;}
  remove(job) {this.db.prepare('DELETE FROM web_sources WHERE job_id=?').run(job.id); this.db.prepare('DELETE FROM web_jobs WHERE id=?').run(job.id); for (const id of job.sources) this.ephemeral.delete(id);}
}
module.exports = {WebRepository, DEFAULT, hash, uid};
