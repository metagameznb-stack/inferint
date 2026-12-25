'use strict';
// Lightweight DB connector. Reads a SQLite file (node:sqlite) or a CSV into the
// same item shape the vault connector produces, so the shared query layer works
// over structured data too. Each row becomes one item: `text` is the concatenation
// of its column values (for keyword search) and `properties` are the columns
// themselves (for field filters). Read-only; dependency-free beyond node:sqlite.
const fs = require('node:fs');
const path = require('node:path');

const UNIT_SEP = '\u001f'; // keep column values distinct when concatenating

function normalizeCell(value) {
  if (value === null || value === undefined) return '';
  // node:sqlite returns BLOBs as objects with a `.buffer`; decode as UTF-8 text.
  if (typeof value === 'object' && value && value.buffer) {
    try {
      return Buffer.from(value.buffer).toString('utf8');
    } catch {
      return String(value);
    }
  }
  return value;
}

function rowToItem(table, index, row, file) {
  const properties = {};
  const parts = [];
  for (const [key, value] of Object.entries(row)) {
    const normalized = normalizeCell(value);
    properties[key] = normalized;
    parts.push(String(normalized));
  }
  const label =
    properties.name || properties.title || properties.sku || `${table}[${index}]`;
  return {
    id: `${table}#${index}`,
    ref: `sqlite://${path.basename(file)}/${table}/${index}`,
    title: String(label),
    text: parts.join(` ${UNIT_SEP} `),
    properties,
  };
}

// Index a SQLite database (or a single table within it) into items.
function indexSqlite(file, { table = null } = {}) {
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = table
      ? [table]
      : db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
          )
          .all()
          .map((r) => r.name);
    const items = [];
    for (const name of tables) {
      let rows;
      try {
        rows = db.prepare(`SELECT * FROM "${name.replace(/"/g, '""')}"`).all();
      } catch {
        continue;
      }
      rows.forEach((row, i) => items.push(rowToItem(name, i, row, file)));
    }
    return { kind: 'sqlite', root: file, count: items.length, items };
  } finally {
    db.close();
  }
}

// Minimal CSV parser: handles quoted fields, escaped quotes (""), and CRLF.
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    if (row.length > 1 || row[0] !== '') rows.push(row);
  }
  return rows;
}

// Index a CSV file into items. First row is the header (property names).
function indexCsv(file) {
  const text = fs.readFileSync(file, 'utf8');
  const rows = parseCsv(text);
  if (!rows.length) return { kind: 'csv', root: file, count: 0, items: [] };
  const header = rows[0].map((h) => h.trim());
  const items = rows.slice(1).map((r, i) => {
    const properties = {};
    const parts = [];
    header.forEach((h, j) => {
      const value = r[j] ?? '';
      properties[h] = value;
      parts.push(value);
    });
    const label = properties.name || properties.title || properties[header[0]] || `row ${i}`;
    return {
      id: `csv#${i}`,
      ref: `csv://${path.basename(file)}/${i}`,
      title: String(label),
      text: parts.join(` ${UNIT_SEP} `),
      properties,
    };
  });
  return { kind: 'csv', root: file, count: items.length, items };
}

module.exports = { indexSqlite, indexCsv, parseCsv };