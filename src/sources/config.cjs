'use strict';
// SourceConfig owns the sources.json config file: the list of configured data
// sources (Obsidian vaults, SQLite/CSV files). It is the single source of truth
// behind both management surfaces — the chat tool (cap_source_configure) and the
// settings screen — so add/remove/list behave identically wherever they're
// invoked. Changes are persisted atomically and applied to the live
// SourcesService through the injected `apply` callback.
const fs = require('node:fs');
const path = require('node:path');

const KINDS = new Set(['vault', 'sqlite', 'csv']);

function normalize(source) {
  if (!source || typeof source !== 'object') return null;
  const id = typeof source.id === 'string' ? source.id.trim() : '';
  const kind = source.kind;
  const srcPath = typeof source.path === 'string' ? source.path.trim() : '';
  if (!id || !KINDS.has(kind) || !srcPath) return null;
  return { id, kind, path: srcPath };
}

class SourceConfig {
  constructor({ file, apply = () => {} }) {
    if (!file || typeof file !== 'string') throw Error('SourceConfig needs a file path');
    this.file = file;
    this.apply = apply;
    this.sources = [];
  }
  // Read sources.json into memory and apply it. Malformed/absent file -> empty.
  load() {
    this.sources = [];
    try {
      if (fs.existsSync(this.file)) {
        const cfg = JSON.parse(fs.readFileSync(this.file, 'utf8'));
        if (cfg && Array.isArray(cfg.sources)) {
          this.sources = cfg.sources.map(normalize).filter(Boolean);
        }
      }
    } catch {
      this.sources = [];
    }
    this.apply(this.sources);
    return this.list();
  }
  list() {
    return this.sources.map((s) => ({ id: s.id, kind: s.kind, path: s.path }));
  }
  has(id) {
    return this.sources.some((s) => s.id === id);
  }
  add(source) {
    const s = normalize(source);
    if (!s) throw Error('invalid source: need id, kind (vault|sqlite|csv) and path');
    if (this.sources.some((x) => x.id === s.id)) throw Error('a source with that id already exists');
    this.sources = [...this.sources, s];
    this.persist();
    this.apply(this.sources);
    return this.list();
  }
  remove(id) {
    const next = this.sources.filter((s) => s.id !== id);
    if (next.length === this.sources.length) throw Error('no such source: ' + String(id));
    this.sources = next;
    this.persist();
    this.apply(this.sources);
    return this.list();
  }
  persist() {
    const dir = path.dirname(this.file);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ sources: this.sources }, null, 2) + '\n');
    fs.renameSync(tmp, this.file);
  }
}

module.exports = { SourceConfig, KINDS, normalize };