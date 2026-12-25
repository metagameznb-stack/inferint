'use strict';
// SourcesService: the cap_source_search tool surface over configured sources.
// Covers the tool interface, authority/busy gating, lexical search, the
// optional vector (embedding) path, and lexical fallback when embedding fails.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { SourcesService, TOOL } = require('../src/sources/service.cjs');
const { SourceConfig } = require('../src/sources/config.cjs');

function withTemp(t, fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-sources-svc-'));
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
    '---\ntitle: Moths\nstatus: draft\n---\n' +
      'Moths are nocturnal. Comparative notes on wing structure and scale.\n',
  );
}

// Deterministic keyword-indicator embedder: one dimension per keyword, set to 1
// when the text contains it. Enough to prove cosine ranking without a model.
// Shaped as the {query, document} embedder object SourcesService expects.
const DIMS = ['monarch', 'butterflies', 'migrate', 'nocturnal', 'elytra'];
function keywordVector(text) {
  const lower = String(text).toLowerCase();
  return DIMS.map((d) => (lower.includes(d) ? 1 : 0));
}
const keywordEmbedder = {
  query: (text) => keywordVector(text),
  document: (text) => keywordVector(text),
};

test('sources service: tool advertised only when sources are configured and authority allows', () => {
  const svc = new SourcesService();
  assert.equal(svc.has('cap_source_search'), true);
  assert.equal(svc.has('cap_other'), false);
  assert.deepEqual(svc.tools(), [], 'no sources -> no tool');
  // authority refusal hides the tool
  const gated = new SourcesService({ authority: () => { throw Error('policy'); } });
  gated.configure({ sources: [] });
  assert.deepEqual(gated.tools(), []);
});

test('sources service: configure indexes vault/csv and exposes the tool', (t) => {
  withTemp(t, (root) => {
    writeVault(root);
    const csv = path.join(root, 'data.csv');
    fs.writeFileSync(csv, 'sku,name,bin\nSKU-1,Widget A,A1\n');
    const svc = new SourcesService();
    const ids = svc.configure({
      sources: [
        { id: 'notes', kind: 'vault', path: root },
        { id: 'inv', kind: 'csv', path: csv },
      ],
    });
    assert.deepEqual(ids.sort(), ['inv', 'notes']);
    const tools = svc.tools();
    assert.equal(tools.length, 1);
    assert.equal(tools[0].function.name, TOOL.function.name);
  });
});

test('sources service: lexical search through call() ranks and cites', async (t) => {
  await withTemp(t, async (root) => {
    writeVault(root);
    const svc = new SourcesService();
    svc.configure({ sources: [{ id: 'notes', kind: 'vault', path: root }] });
    const out = await svc.call('cap_source_search', { query: 'butterfly migration', limit: 5 });
    assert.equal(out.sources[0], 'notes');
    assert.ok(out.results.length >= 1);
    assert.equal(out.results[0].title, 'Butterflies');
    assert.match(out.results[0].ref, /^vault:\/\//);
    assert.equal(out.results[0].source, 'notes');
  });
});

test('sources service: property filters compose with search', async (t) => {
  await withTemp(t, async (root) => {
    writeVault(root);
    const svc = new SourcesService();
    svc.configure({ sources: [{ id: 'notes', kind: 'vault', path: root }] });
    const out = await svc.call('cap_source_search', { query: '', filters: { status: 'open' } });
    assert.equal(out.results.length, 1);
    assert.equal(out.results[0].title, 'Butterflies');
  });
});

test('sources service: vector path ranks by cosine when an embedder is supplied', async (t) => {
  await withTemp(t, async (root) => {
    writeVault(root);
    const svc = new SourcesService({ embedder: keywordEmbedder });
    svc.configure({ sources: [{ id: 'notes', kind: 'vault', path: root }] });
    const out = await svc.call('cap_source_search', { query: 'monarch', limit: 5 });
    assert.ok(out.results.length >= 1);
    assert.equal(out.results[0].title, 'Butterflies');
    assert.ok(out.results[0].score > 0);
  });
});

test('sources service: a failing embedder falls back to lexical, not an error', async (t) => {
  await withTemp(t, async (root) => {
    writeVault(root);
    const svc = new SourcesService({
      embedder: {
        query: () => {
          throw Error('embedding server unavailable');
        },
        document: () => {
          throw Error('embedding server unavailable');
        },
      },
    });
    svc.configure({ sources: [{ id: 'notes', kind: 'vault', path: root }] });
    const out = await svc.call('cap_source_search', { query: 'butterfly migration', limit: 5 });
    assert.ok(out.results.length >= 1);
    assert.equal(out.results[0].title, 'Butterflies');
  });
});

test('sources service: an embedder that returns null (no profile) falls back to lexical', async (t) => {
  await withTemp(t, async (root) => {
    writeVault(root);
    const svc = new SourcesService({
      embedder: { query: async () => null, document: async () => null },
    });
    svc.configure({ sources: [{ id: 'notes', kind: 'vault', path: root }] });
    const out = await svc.call('cap_source_search', { query: 'butterfly migration', limit: 5 });
    assert.ok(out.results.length >= 1);
    assert.equal(out.results[0].title, 'Butterflies');
  });
});

test('sources service: configure refuses while inference is busy', () => {
  const svc = new SourcesService({ busy: () => true });
  assert.throws(() => svc.configure({ sources: [] }), /Wait for active inference/);
});

test('SourceConfig: add/remove/list persists to sources.json and applies changes', (t) => {
  withTemp(t, (root) => {
    const file = path.join(root, 'sources.json');
    const applied = [];
    const cfg = new SourceConfig({ file, apply: (sources) => applied.push(sources.map((s) => s.id)) });
    assert.deepEqual(cfg.load(), [], 'empty at start');
    cfg.add({ id: 'notes', kind: 'vault', path: root });
    cfg.add({ id: 'inv', kind: 'csv', path: path.join(root, 'data.csv') });
    assert.deepEqual(cfg.list().map((s) => s.id).sort(), ['inv', 'notes']);
    const onDisk = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(onDisk.sources.length, 2, 'persisted to disk');
    cfg.remove('inv');
    assert.deepEqual(cfg.list().map((s) => s.id), ['notes']);
    assert.deepEqual(applied.at(-1), ['notes'], 'apply saw the latest list');
  });
});

test('SourceConfig: rejects invalid sources, duplicate ids, and unknown removals', (t) => {
  withTemp(t, (root) => {
    const cfg = new SourceConfig({ file: path.join(root, 'sources.json') });
    assert.throws(() => cfg.add({ id: 'x', kind: 'bogus', path: '/p' }), /invalid source/);
    assert.throws(() => cfg.add({ id: '', kind: 'vault', path: '/p' }), /invalid source/);
    assert.throws(() => cfg.add({ id: 'x', kind: 'vault', path: '' }), /invalid source/);
    cfg.add({ id: 'x', kind: 'vault', path: '/p' });
    assert.throws(() => cfg.add({ id: 'x', kind: 'vault', path: '/q' }), /already exists/);
    assert.throws(() => cfg.remove('nope'), /no such source/);
  });
});

test('sources service: cap_source_configure lists/adds/removes through the config manager', async (t) => {
  await withTemp(t, async (root) => {
    writeVault(root);
    const svc = new SourcesService();
    const cfg = new SourceConfig({ file: path.join(root, 'sources.json'), apply: (sources) => svc.configure({ sources }) });
    svc.config = cfg;
    cfg.load();
    const names = svc.tools().map((tl) => tl.function.name);
    assert.ok(names.includes('cap_source_configure'), 'configure tool advertised once config present');
    const added = await svc.call('cap_source_configure', { action: 'add', id: 'notes', kind: 'vault', path: root });
    assert.equal(added.sources.length, 1);
    const listed = await svc.call('cap_source_configure', { action: 'list' });
    assert.equal(listed.sources[0].id, 'notes');
    const out = await svc.call('cap_source_search', { query: 'butterfly', limit: 3 });
    assert.ok(out.results.length >= 1, 'added source is searchable immediately');
    const removed = await svc.call('cap_source_configure', { action: 'remove', id: 'notes' });
    assert.equal(removed.sources.length, 0);
  });
});

test('sources service: configure refuses while inference is busy', async (t) => {
  await withTemp(t, async (root) => {
    const svc = new SourcesService({ busy: () => true });
    svc.config = new SourceConfig({ file: path.join(root, 'sources.json') });
    await assert.rejects(() => svc.call('cap_source_configure', { action: 'list' }), /Wait for active inference/);
  });
});