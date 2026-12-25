'use strict';
// Data-source connector spike: Obsidian vault (Markdown + frontmatter) and
// lightweight DB (SQLite / CSV) indexed into a shared item shape, then queried
// by keyword text and by property/field filters.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { DatabaseSync } = require('node:sqlite');
const {
  Sources, indexVault, indexSqlite, indexCsv, query, parseFrontmatter,
} = require('../src/sources/index.cjs');

function withTemp(t, fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-sources-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return fn(root);
}

function writeVault(root) {
  fs.writeFileSync(
    path.join(root, 'butterflies.md'),
    '---\ntitle: Butterflies\ntags: [research, insects]\nstatus: open\n---\n' +
      'Monarch butterflies migrate thousands of miles. These research notes describe their lifecycle.\n',
  );
  fs.writeFileSync(
    path.join(root, 'moths.md'),
    '---\ntitle: Moths\ntags:\n  - research\n  - insects\nstatus: draft\n---\n' +
      'Moths are nocturnal. Comparative notes on wing structure and scale.\n',
  );
  fs.mkdirSync(path.join(root, 'sub'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'sub', 'beetles.md'),
    '---\ntitle: Beetles\n---\nBeetles have hardened forewings called elytra.\n',
  );
}

test('sources: parseFrontmatter handles scalars, inline lists, block lists, and absence', () => {
  const inline = parseFrontmatter('---\ntitle: T\ntags: [a, b]\n---\nbody');
  assert.equal(inline.properties.title, 'T');
  assert.deepEqual(inline.properties.tags, ['a', 'b']);
  assert.equal(inline.body, 'body');
  const block = parseFrontmatter('---\ntags:\n  - research\n  - insects\n---\nx');
  assert.deepEqual(block.properties.tags, ['research', 'insects']);
  const none = parseFrontmatter('just text, no frontmatter');
  assert.deepEqual(none.properties, {});
  assert.equal(none.body, 'just text, no frontmatter');
});

test('sources: vault walks notes recursively and indexes properties + body', (t) => {
  withTemp(t, (root) => {
    writeVault(root);
    const vault = indexVault(root);
    assert.equal(vault.count, 3);
    assert.equal(vault.kind, 'vault');
    const butterfly = vault.items.find((i) => i.title === 'Butterflies');
    assert.ok(butterfly);
    assert.deepEqual(butterfly.properties.tags, ['research', 'insects']);
    assert.equal(butterfly.properties.status, 'open');
    assert.match(butterfly.text, /Monarch butterflies migrate/);
    assert.match(butterfly.ref, /^vault:\/\//);
    // nested note is found and titled from frontmatter
    const beetle = vault.items.find((i) => i.title === 'Beetles');
    assert.ok(beetle);
    assert.equal(beetle.properties.title, 'Beetles');
  });
});

test('sources: vault text search ranks the relevant note first with a citation', (t) => {
  withTemp(t, (root) => {
    writeVault(root);
    const vault = indexVault(root);
    const results = query(vault.items, { text: 'butterfly migration', limit: 5 });
    assert.ok(results.length >= 1);
    assert.equal(results[0].title, 'Butterflies');
    assert.match(results[0].excerpt, /migrate|Monarch/i);
    assert.ok(results[0].ref.startsWith('vault://'));
  });
});

test('sources: vault property filters narrow by exact value and by contains', (t) => {
  withTemp(t, (root) => {
    writeVault(root);
    const vault = indexVault(root);
    const open = query(vault.items, { filters: { status: 'open' } });
    assert.equal(open.length, 1);
    assert.equal(open[0].title, 'Butterflies');
    const research = query(vault.items, { filters: { tags: { contains: 'research' } } });
    assert.equal(research.length, 2); // butterflies + moths; beetles has no tags
    const titles = research.map((r) => r.title).sort();
    assert.deepEqual(titles, ['Butterflies', 'Moths']);
  });
});

test('sources: SQLite tables become queryable items (field filter + text)', (t) => {
  withTemp(t, (root) => {
    const file = path.join(root, 'inventory.db');
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE items(sku TEXT, name TEXT, qty INTEGER, bin TEXT)');
    const ins = db.prepare('INSERT INTO items VALUES(?,?,?,?)');
    ins.run('SKU-1', 'Widget A', 10, 'A1');
    ins.run('SKU-2', 'Widget B', 5, 'B2');
    ins.run('SKU-3', 'Gadget C', 3, 'A2');
    db.close();
    const source = indexSqlite(file);
    assert.equal(source.kind, 'sqlite');
    assert.equal(source.count, 3);
    const byBin = query(source.items, { filters: { bin: 'A1' } });
    assert.equal(byBin.length, 1);
    assert.equal(byBin[0].properties.sku, 'SKU-1');
    const search = query(source.items, { text: 'widget' });
    assert.equal(search.length, 2);
    const bySku = query(source.items, { filters: { sku: 'SKU-3' } });
    assert.equal(bySku[0].properties.name, 'Gadget C');
  });
});

test('sources: CSV rows become queryable items including quoted fields', (t) => {
  withTemp(t, (root) => {
    const file = path.join(root, 'data.csv');
    fs.writeFileSync(file, 'sku,name,qty,bin\nSKU-1,Widget A,10,A1\nSKU-2,"Widget, B",5,B2\n');
    const source = indexCsv(file);
    assert.equal(source.kind, 'csv');
    assert.equal(source.count, 2);
    assert.equal(source.items[0].properties.sku, 'SKU-1');
    assert.equal(source.items[0].properties.name, 'Widget A');
    const quoted = source.items.find((i) => i.properties.sku === 'SKU-2');
    assert.equal(quoted.properties.name, 'Widget, B'); // comma inside quotes preserved
    const filtered = query(source.items, { filters: { bin: 'B2' } });
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].properties.sku, 'SKU-2');
  });
});

test('sources: registry holds named sources and queries them uniformly', (t) => {
  withTemp(t, (root) => {
    writeVault(root);
    const file = path.join(root, 'data.csv');
    fs.writeFileSync(file, 'sku,name,bin\nSKU-1,Widget A,A1\n');
    const sources = new Sources();
    sources.add('notes', indexVault(root));
    sources.add('inventory', indexCsv(file));
    assert.deepEqual(sources.ids().sort(), ['inventory', 'notes']);
    const notes = sources.query('notes', { text: 'beetles forewings' });
    assert.equal(notes.results[0].title, 'Beetles');
    assert.equal(notes.source.kind, 'vault');
    const inv = sources.query('inventory', { filters: { bin: 'A1' } });
    assert.equal(inv.results.length, 1);
    assert.throws(() => sources.query('missing', {}), /Unknown source/);
  });
});