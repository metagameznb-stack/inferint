'use strict';
// One indexed location for artifacts produced or received across conversations.
// The registry stores metadata only (paths relative to the data root); the bytes
// stay where their subsystem put them (outputs/, chat-inputs/). Project
// association is explicit metadata, never a copy.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { atomic, outputPath } = require('../core.cjs');

const SCHEMA = 'inferint.artifact-registry/1';
const MAX_ENTRIES = 2000;
const MAX_LIST = 500;
const uuid = (v) => typeof v === 'string' && /^[a-f0-9-]{36}$/.test(v);
const KINDS = new Set(['output', 'input', 'export', 'report']);

class ArtifactRegistry {
  constructor({ root }) {
    if (typeof root !== 'string' || !path.isAbsolute(root)) throw Error('Registry needs an absolute data root');
    this.root = root;
    this.file = path.join(root, 'artifact-registry.json');
    this.data = this.load();
  }
  load() {
    try {
      const value = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (value?.schema !== SCHEMA || !Array.isArray(value.entries)) return { schema: SCHEMA, entries: [] };
      return {
        schema: SCHEMA,
        entries: value.entries
          .filter((e) => e && uuid(e.id) && typeof e.relative === 'string' && KINDS.has(e.kind))
          .slice(-MAX_ENTRIES),
      };
    } catch {
      return { schema: SCHEMA, entries: [] };
    }
  }
  save() {
    atomic(this.file, this.data);
  }
  record({ chatId = null, projectId = null, kind, name, relative, bytes = 0 }) {
    if (!KINDS.has(kind)) throw Error('Unknown artifact kind');
    if (chatId !== null && !uuid(chatId)) throw Error('Invalid conversation for artifact');
    if (projectId !== null && !uuid(projectId)) throw Error('Invalid project for artifact');
    if (typeof name !== 'string' || !name.trim() || name.length > 240) throw Error('Invalid artifact name');
    if (typeof relative !== 'string' || !relative.trim() || /[\\/]$/.test(relative)) throw Error('Invalid artifact path');
    outputPath(this.root, relative); // confinement: rejects traversal, absolute paths and links
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw Error('Invalid artifact size');
    let entry = this.data.entries.find((e) => e.relative === relative && e.kind === kind);
    if (!entry) {
      entry = { id: crypto.randomUUID(), at: new Date().toISOString() };
      this.data.entries.push(entry);
      if (this.data.entries.length > MAX_ENTRIES) this.data.entries.splice(0, this.data.entries.length - MAX_ENTRIES);
    }
    Object.assign(entry, { chatId, projectId, kind, name, relative, bytes, updated: new Date().toISOString() });
    this.save();
    return { ...entry };
  }
  list({ chatId = null, projectId = null, limit = 200 } = {}) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIST) throw Error('Invalid artifact list limit');
    let entries = this.data.entries;
    if (chatId) entries = entries.filter((e) => e.chatId === chatId);
    if (projectId) entries = entries.filter((e) => e.projectId === projectId);
    return entries.slice(-Math.min(limit, MAX_LIST)).reverse().map((e) => ({ ...e }));
  }
  get(id) {
    if (!uuid(id)) throw Error('Invalid artifact');
    const entry = this.data.entries.find((e) => e.id === id);
    if (!entry) throw Error('Artifact not found');
    return { ...entry };
  }
  associate({ id, projectId = null }) {
    if (projectId !== null && !uuid(projectId)) throw Error('Invalid project');
    const entry = this.get(id);
    const target = this.data.entries.find((e) => e.id === id);
    target.projectId = projectId;
    this.save();
    return { ...entry, projectId };
  }
  remove({ id }) {
    this.get(id);
    this.data.entries = this.data.entries.filter((e) => e.id !== id);
    this.save();
    return { removed: true };
  }
  resolve(id) {
    const entry = this.get(id);
    return outputPath(this.root, entry.relative);
  }
}

module.exports = { ArtifactRegistry, SCHEMA, MAX_ENTRIES, MAX_LIST };