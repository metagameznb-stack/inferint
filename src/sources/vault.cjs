'use strict';
// Obsidian vault connector. A vault is just a folder of Markdown notes plus
// YAML frontmatter (properties). This walks the folder, splits frontmatter from
// body, parses the common property shapes, and emits indexable items that feed
// the shared query layer (text search + property/field filters). Dependency-free
// by design so it runs anywhere the runtime does.
const fs = require('node:fs');
const path = require('node:path');

// Split a note into {properties, body}. Handles the frontmatter block delimited
// by `---`. Property parsing covers the shapes Obsidian actually emits: scalars,
// inline lists `[a, b]`, and block lists (`- a`). Deeper nesting is preserved as
// raw strings rather than fully modelled — spike scope.
function parseFrontmatter(raw) {
  const text = String(raw ?? '');
  const m = /^\ufeff?---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { properties: {}, body: text };
  return { properties: parseProperties(m[1]), body: text.slice(m[0].length) };
}

function parseProperties(yaml) {
  const props = {};
  let currentKey = null;
  for (const line of String(yaml).split(/\r?\n/)) {
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const list = /^\s*-\s+(.*)$/.exec(line);
    if (list && currentKey) {
      (props[currentKey] ||= []).push(unquote(list[1]));
      continue;
    }
    const kv = /^([A-Za-z0-9_][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    const key = kv[1];
    const value = kv[2].trim();
    if (value === '') {
      currentKey = key;
      props[key] ||= [];
      continue;
    }
    currentKey = null;
    if (value.startsWith('[') && value.endsWith(']')) {
      props[key] = value
        .slice(1, -1)
        .split(',')
        .map(unquote)
        .filter((s) => s !== '');
    } else {
      props[key] = unquote(value);
    }
  }
  // Drop block-list keys that never received an item.
  for (const k of Object.keys(props)) {
    if (Array.isArray(props[k]) && props[k].length === 0) delete props[k];
  }
  return props;
}

function unquote(value) {
  const s = String(value).trim();
  if (
    (s.startsWith('"') && s.endsWith('"') && s.length > 1) ||
    (s.startsWith("'") && s.endsWith("'") && s.length > 1)
  ) {
    return s.slice(1, -1);
  }
  return s;
}

// Recursively collect .md files under a directory, skipping dot-directories and
// common noise folders. Sorted for deterministic ordering.
function walkVault(dir, { ignore = ['.obsidian', 'node_modules', '.git'] } = {}) {
  const out = [];
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (ignore.includes(entry.name)) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && /\.md$/i.test(entry.name)) out.push(full);
    }
  }
  return out.sort();
}

// Index a vault into items. Each note becomes one item: text = body, properties
// = frontmatter, ref = a stable vault:// citation.
function indexVault(dir, options = {}) {
  const files = walkVault(dir, options);
  const items = [];
  for (const file of files) {
    const raw = fs.readFileSync(file, 'utf8');
    const { properties, body } = parseFrontmatter(raw);
    const rel = path.relative(dir, file);
    const title =
      properties.title || properties.name || path.basename(file, '.md');
    items.push({
      id: rel,
      ref: 'vault://' + rel.split(path.sep).join('/'),
      title: String(title),
      text: body,
      properties,
    });
  }
  return { kind: 'vault', root: dir, count: items.length, items };
}

module.exports = { parseFrontmatter, parseProperties, walkVault, indexVault };