'use strict';
// Data-source connectors: point inferint at external corpora (an Obsidian vault,
// a SQLite/CSV file) and query them through one interface — keyword/text ranking
// plus property/field filters. Additive and dependency-free; wiring these into
// the chat tool surface is a deliberate follow-up once the shape is validated.
const { indexVault, walkVault, parseFrontmatter, parseProperties } = require('./vault.cjs');
const { indexSqlite, indexCsv, parseCsv } = require('./sqldb.cjs');
const { query, tokenize, scoreItem, matchesFilters, cosine, rankByVector } = require('./query.cjs');

// A tiny named registry so callers can hold several sources and query each by id.
class Sources {
  constructor() {
    this.sources = new Map();
  }
  add(id, indexed) {
    if (!indexed || !Array.isArray(indexed.items)) {
      throw Error('Source must be an indexed corpus with items');
    }
    this.sources.set(id, indexed);
    return this;
  }
  get(id) {
    return this.sources.get(id);
  }
  ids() {
    return [...this.sources.keys()];
  }
  query(id, options) {
    const source = this.sources.get(id);
    if (!source) throw Error('Unknown source: ' + id);
    return { source: { id, kind: source.kind, root: source.root, count: source.count }, results: query(source.items, options) };
  }
}

module.exports = {
  Sources,
  indexVault,
  walkVault,
  parseFrontmatter,
  parseProperties,
  indexSqlite,
  indexCsv,
  parseCsv,
  query,
  tokenize,
  scoreItem,
  matchesFilters,
  cosine,
  rankByVector,
};