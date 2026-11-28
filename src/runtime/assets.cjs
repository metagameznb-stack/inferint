'use strict';
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const LIMIT = 25 * 1024 ** 2, CHUNK = 32768;
const uid = value => { if (typeof value !== 'string' || !/^[a-f0-9-]{36}$/.test(value)) throw Error('Invalid asset ID'); return value; };
const reference = value => typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,160}$/.test(value);
const mime = new Set(['text/plain', 'text/html', 'application/json', 'image/jpeg', 'image/png', 'image/webp', 'audio/wav', 'audio/mpeg', 'audio/ogg', 'video/mp4', 'video/webm']);
function folder(root) { fs.mkdirSync(root, {recursive: true, mode: 0o700}); if (fs.lstatSync(root).isSymbolicLink()) throw Error('Asset directory cannot be a link'); }
function base64(value) {
  if (typeof value !== 'string' || value.length > 44000 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw Error('Invalid bounded asset chunk');
  const bytes = Buffer.from(value, 'base64'); if (!bytes.length || bytes.length > CHUNK) throw Error('Invalid asset chunk size'); return bytes;
}
class AssetStore {
  constructor({root, db, key, now = () => Date.now()}) {
    this.db = db; this.now = now; this.root = path.join(root, 'assets'); this.pending = new Map();
    this.key = typeof key === 'string' && /^[a-f0-9]{64}$/.test(key) ? Buffer.from(key, 'hex') : null;
    folder(this.root); folder(path.join(this.root, 'staging')); folder(path.join(this.root, 'objects'));
    db.exec('CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, manifest TEXT NOT NULL, created INTEGER NOT NULL);');
    // Only our unpublished, generated staging files are eligible for cleanup.
    for (const name of fs.readdirSync(path.join(this.root, 'staging'))) if (/^[a-f0-9-]{36}\.partial$/.test(name)) fs.unlinkSync(path.join(this.root, 'staging', name));
  }
  available() { return !!this.key; }
  requireKey() { if (!this.key) throw Error('OS-protected asset key unavailable; plaintext asset fallback is disabled'); }
  begin(input) {
    this.requireKey();
    for (const [id, row] of this.pending) if (row.expires < this.now()) this.abort(id);
    if (!input || Object.keys(input).some(k => !['ownerId', 'audienceId', 'mime', 'bytes', 'sourceRef'].includes(k)) || !reference(input.ownerId) || !reference(input.audienceId) || !reference(input.sourceRef) || !mime.has(input.mime) || !Number.isSafeInteger(input.bytes) || input.bytes < 1 || input.bytes > LIMIT) throw Error('Invalid asset manifest or 25 MiB ingestion budget exceeded');
    if (this.pending.size >= 2) throw Error('Asset upload concurrency limit reached');
    const id = crypto.randomUUID(), file = path.join(this.root, 'staging', id + '.partial'), fd = fs.openSync(file, 'wx', 0o600);
    this.pending.set(id, {id, ...input, fd, file, length: 0, index: [], offset: 0, hash: crypto.createHash('sha256'), expires: this.now() + 300000});
    return {id, chunkBytes: CHUNK, maxBytes: LIMIT};
  }
  upload(id) { uid(id); const row = this.pending.get(id); if (!row) throw Error('Asset upload not found'); if (row.expires < this.now()) { this.abort(id); throw Error('Asset upload expired'); } return row; }
  write(input) {
    if (!input || Object.keys(input).some(k => !['id', 'sequence', 'data'].includes(k))) throw Error('Invalid upload chunk');
    const row = this.upload(input.id), bytes = base64(input.data);
    if (input.sequence !== row.index.length || row.length + bytes.length > row.bytes) throw Error('Asset sequence or size mismatch');
    const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(JSON.stringify([row.id, row.ownerId, row.audienceId, row.mime, row.sourceRef, input.sequence, row.bytes])));
    const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()]), record = Buffer.concat([iv, cipher.getAuthTag(), encrypted]);
    let at = 0;
    while (at < record.length) { const written = fs.writeSync(row.fd, record, at, record.length - at); if (!written) throw Error('Incomplete asset write'); at += written; }
    row.index.push({offset: row.offset, length: record.length}); row.offset += record.length;
    row.hash.update(bytes); row.length += bytes.length; row.expires = this.now() + 300000;
    return {id: row.id, sequence: input.sequence, received: row.length};
  }
  publish(id) {
    const row = this.upload(id);
    if (row.length !== row.bytes) throw Error('Asset upload is incomplete');
    fs.fsyncSync(row.fd); fs.closeSync(row.fd); row.fd = null;
    const manifest = {schema: 'inferint.asset/1', id: row.id, ownerId: row.ownerId, audienceId: row.audienceId, mime: row.mime, bytes: row.length, sha256: row.hash.digest('hex'), sourceRef: row.sourceRef, untrusted: true, created: this.now(), index: row.index};
    const file = path.join(this.root, 'objects', uid(id) + '.sealed');
    fs.renameSync(row.file, file);
    // File first, then atomic metadata publication. An orphan is never an authorized asset.
    try { this.db.prepare('INSERT INTO assets VALUES (?,?,?)').run(id, JSON.stringify(manifest), this.now()); }
    catch (e) { fs.unlinkSync(file); this.pending.delete(id); throw e; }
    this.pending.delete(id);
    const {index, ...safe} = manifest; return safe;
  }
  abort(id) {
    const row = this.pending.get(uid(id));
    if (row) { if (row.fd !== null) fs.closeSync(row.fd); fs.rmSync(row.file, {force: true}); this.pending.delete(id); }
    return {cancelled: true};
  }
  read(input) {
    this.requireKey();
    if (!input || Object.keys(input).some(k => !['id', 'ownerId', 'audienceId', 'sequence'].includes(k))) throw Error('Invalid asset read');
    const record = this.db.prepare('SELECT manifest FROM assets WHERE id=?').get(uid(input.id));
    if (!record) throw Error('Asset not found');
    const row = JSON.parse(record.manifest);
    if (row.ownerId !== input.ownerId || row.audienceId !== input.audienceId) throw Error('Asset audience denied');
    if (!Number.isSafeInteger(input.sequence) || input.sequence < 0 || input.sequence >= row.index.length) throw Error('Invalid asset chunk sequence');
    const chunk = row.index[input.sequence];
    if (!Number.isSafeInteger(chunk.length) || chunk.length < 29 || chunk.length > CHUNK + 28 || !Number.isSafeInteger(chunk.offset) || chunk.offset < 0) throw Error('Invalid encrypted asset index');
    const file = path.join(this.root, 'objects', uid(input.id) + '.sealed');
    if (fs.lstatSync(file).isSymbolicLink()) throw Error('Asset links are forbidden');
    const fd = fs.openSync(file, 'r'), bytes = Buffer.alloc(chunk.length);
    try { if (fs.readSync(fd, bytes, 0, bytes.length, chunk.offset) !== bytes.length) throw Error('Asset data is incomplete'); } finally { fs.closeSync(fd); }
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    decipher.setAAD(Buffer.from(JSON.stringify([row.id, row.ownerId, row.audienceId, row.mime, row.sourceRef, input.sequence, row.bytes])));
    const plain = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
    return {id: row.id, sequence: input.sequence, data: plain.toString('base64'), last: input.sequence === row.index.length - 1, sha256: row.sha256};
  }
  discard(id,ownerId,audienceId) {
    uid(id);const row=this.db.prepare('SELECT manifest FROM assets WHERE id=?').get(id);if(!row)return;
    const manifest=JSON.parse(row.manifest);if(manifest.ownerId!==ownerId||manifest.audienceId!==audienceId)throw Error('Transient asset audience denied');
    const file=path.join(this.root,'objects',id+'.sealed');if(fs.existsSync(file)){if(fs.lstatSync(file).isSymbolicLink())throw Error('Transient asset links are forbidden');fs.unlinkSync(file);}this.db.prepare('DELETE FROM assets WHERE id=?').run(id);
  }
  close() { for (const id of [...this.pending.keys()]) this.abort(id); this.key?.fill(0); }
}
module.exports = {AssetStore, LIMIT, CHUNK};
