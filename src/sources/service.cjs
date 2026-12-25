'use strict';
// SourcesService exposes configured external data sources (an Obsidian vault,
// a SQLite/CSV file) to the chat model as a single `cap_source_search` tool.
// Modeled on the Recall service: has/tools/call, authority-gated, busy-aware.
//
// Vector (embedding) retrieval is OPTIONAL and injected: if an `embedder`
// object ({query, document}) is supplied — typically the memory layer's
// embedding provider via sources/embedder.cjs, once a local embedding profile
// is configured — queries are ranked by cosine similarity; otherwise lexical
// keyword search is used. This service never starts a model on its own — the
// embedder is the caller's responsibility, and a null/failed embedder falls
// back to lexical search rather than erroring the turn.
const { Sources, indexVault, indexSqlite, indexCsv } = require('./index.cjs');
const { query, rankByVector } = require('./query.cjs');

const TOOL = {
  type: 'function',
  function: {
    name: 'cap_source_search',
    description:
      'Search configured external data sources (Obsidian vaults, SQLite/CSV databases) by keyword and/or property filters. Use when the user references their notes, research, or a database. Returns matching items with citations.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Keywords to search for. Empty string lists/filters all items.',
        },
        source: {
          type: 'string',
          description: 'Optional: restrict to one source id. Defaults to all configured sources.',
        },
        filters: {
          type: 'object',
          description:
            'Optional property/field filters, e.g. {"status":"open"} or {"name":{"contains":"abc"}}.',
        },
        limit: { type: 'number', description: 'Max results (default 8).' },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
};

const CONFIGURE_TOOL = {
  type: 'function',
  function: {
    name: 'cap_source_configure',
    description:
      'Manage the configured data sources (Obsidian vaults, SQLite/CSV files). Actions: "list" shows them; "add" connects a new source (needs id, kind, path); "remove" disconnects one (needs id). Use when the user wants to connect, review, or disconnect their notes or a database.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'remove'], description: 'What to do.' },
        id: { type: 'string', description: 'Source id (required for remove).' },
        kind: { type: 'string', enum: ['vault', 'sqlite', 'csv'], description: 'Source type (for add).' },
        path: { type: 'string', description: 'Vault folder, or SQLite/CSV file path (for add).' },
      },
      required: ['action'],
      additionalProperties: false,
    },
  },
};
class SourcesService {
  constructor({ authority = () => {}, busy = () => false, embedder = null, config = null } = {}) {
    this.authority = authority;
    this.busy = busy;
    this.config = config; // SourceConfig manager (owns sources.json); null disables the configure tool
    // Embedder is an object { query(text,signal)->vector|null, document(text,signal)->vector|null }.
    // A null return (no embedding profile configured) or a throw (server down)
    // both fall back to lexical search — see searchSource.
    this.embedder =
      embedder && typeof embedder.query === 'function' && typeof embedder.document === 'function'
        ? embedder
        : null;
    this.sources = new Sources();
    this.vectorCache = new Map(); // sourceId -> Map(item.ref -> vector)
  }
  has(name) {
    return name === TOOL.function.name || name === CONFIGURE_TOOL.function.name;
  }
  tools() {
    try {
      this.authority();
    } catch {
      return [];
    }
    const tools = [];
    if (this.sources.ids().length) tools.push(TOOL);
    if (this.config) tools.push(CONFIGURE_TOOL);
    return tools;
  }
  // sources: [{ id, kind: 'vault'|'sqlite'|'csv', path }]. Replaces any prior
  // configuration. Refuses while inference is active (like Recall).
  configure({ sources } = {}) {
    if (this.busy()) throw Error('Wait for active inference before changing sources');
    if (!Array.isArray(sources)) throw Error('sources must be an array');
    const registry = new Sources();
    for (const s of sources) {
      if (!s || typeof s.id !== 'string' || !s.id) throw Error('each source needs an id');
      if (s.kind === 'vault') registry.add(s.id, indexVault(s.path));
      else if (s.kind === 'sqlite') registry.add(s.id, indexSqlite(s.path));
      else if (s.kind === 'csv') registry.add(s.id, indexCsv(s.path));
      else throw Error('unknown source kind: ' + s.kind);
    }
    this.sources = registry;
    this.vectorCache.clear();
    return this.sources.ids();
  }
  async call(name, args, { signal, context } = {}) {
    if (name === CONFIGURE_TOOL.function.name) return this.handleConfigure(args, { signal });
    if (!this.has(name)) throw Error('Unknown source tool');
    return this.search(args, { signal });
  }
  // cap_source_configure: list/add/remove data sources via the SourceConfig manager.
  async handleConfigure(args = {}, { signal } = {}) {
    if (!this.config) throw Error('Source configuration is not available');
    if (this.busy()) throw Error('Wait for active inference before changing sources');
    const action = args && args.action;
    if (action === 'list') return { sources: this.config.list() };
    if (action === 'add')
      return { sources: this.config.add({ id: args.id, kind: args.kind, path: args.path }) };
    if (action === 'remove') return { sources: this.config.remove(args.id) };
    throw Error('unknown action: ' + String(action));
  }
  async search(args = {}, { signal } = {}) {
    const q = args.query;
    if (typeof q !== 'string') throw Error('A query string is required');
    const filters =
      args.filters && typeof args.filters === 'object' && !Array.isArray(args.filters)
        ? args.filters
        : null;
    const limit = Number.isFinite(args.limit) && args.limit > 0 ? args.limit : 8;
    const ids = args.source ? [args.source] : this.sources.ids();
    const results = [];
    for (const id of ids) {
      const source = this.sources.get(id);
      if (!source) continue;
      results.push(...(await this.searchSource(id, source.items, { q, filters, limit, signal })));
    }
    results.sort((a, b) => b.score - a.score);
    return { sources: ids, results: results.slice(0, limit) };
  }
  async searchSource(id, items, { q, filters, limit, signal }) {
    if (this.embedder) {
      try {
        const queryVector = await this.embedder.query(q, signal);
        if (queryVector) {
          const vectors = await this.vectorsFor(id, items, signal);
          return rankByVector(items, { queryVector, vectors, filters, limit }).map((r) => ({
            ...r,
            source: id,
          }));
        }
      } catch {
        // Embedding unavailable (server down, profile removed): fall back to lexical.
      }
    }
    return query(items, { text: q, filters, limit }).map((r) => ({ ...r, source: id }));
  }
  // Embed every item in a source once, then cache. Item vectors are keyed by
  // item.ref so rankByVector can look them up. A per-item embedding failure is
  // skipped (that item simply won't rank in the vector path).
  async vectorsFor(id, items, signal) {
    if (this.vectorCache.has(id)) return this.vectorCache.get(id);
    const vectors = new Map();
    for (const it of items) {
      try {
        const vector = await this.embedder.document(it.text, signal);
        if (vector) vectors.set(it.ref, vector);
      } catch {
        // skip this item's vector; lexical fallback covers the rest
      }
    }
    this.vectorCache.set(id, vectors);
    return vectors;
  }
}

module.exports = { SourcesService, TOOL, CONFIGURE_TOOL };