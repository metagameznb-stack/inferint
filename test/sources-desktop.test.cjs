'use strict';
// Sources desktop wiring (data-source add-on): the settings screen registers
// sources-list / sources-configure over the shared SourceConfig — the same
// manager the chat tool (cap_source_configure) uses. Tests run a real
// SourceConfig over a temp file; no network, no secrets.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { register } = require('../src/sources/desktop.cjs');
const { SourceConfig } = require('../src/sources/config.cjs');

function harness(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-sources-desktop-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = { root };
  const handlers = new Map();
  const handle = (name, fn) => handlers.set(name, fn);
  const config = new SourceConfig({ file: path.join(root, 'sources.json') });
  config.load();
  const desktop = register({ store, handle, config });
  return { root, store, handlers, config, desktop };
}

test('desktop wiring registers the two sources handlers on the desktop surface', (t) => {
  const h = harness(t);
  for (const name of ['sources-list', 'sources-configure']) assert.ok(h.handlers.has(name), name + ' registered');
  const contract = require('../src/contracts/actions.cjs');
  for (const name of ['sources-list', 'sources-configure']) {
    assert.ok(contract.descriptors.has(name), name + ' is in the action contract');
    assert.ok(contract.portalNames.includes(name) === false, name + ' stays off the remote portal surface');
    assert.ok(contract.desktopNames.includes(name), name + ' is on the desktop surface');
  }
});

test('register refuses without a store and a SourceConfig', () => {
  assert.throws(() => register({ store: null, handle: () => {}, config: new SourceConfig({ file: '/tmp/x.json' }) }), /needs a store/);
  assert.throws(() => register({ store: { root: '/tmp' }, handle: () => {}, config: null }), /needs a store/);
});

test('sources-list returns the configured sources', (t) => {
  const h = harness(t);
  h.config.add({ id: 'notes', kind: 'vault', path: '/tmp/notes' });
  const list = h.handlers.get('sources-list')();
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'notes');
  assert.equal(list[0].kind, 'vault');
  assert.equal(list[0].path, '/tmp/notes');
});

test('sources-configure add persists to sources.json; remove drops it', (t) => {
  const h = harness(t);
  const afterAdd = h.handlers.get('sources-configure')({ action: 'add', id: 'db', kind: 'sqlite', path: '/tmp/db.sqlite' });
  assert.equal(afterAdd.length, 1);
  assert.equal(afterAdd[0].id, 'db');
  const onDisk = JSON.parse(fs.readFileSync(path.join(h.root, 'sources.json'), 'utf8'));
  assert.equal(onDisk.sources[0].id, 'db');
  const afterRemove = h.handlers.get('sources-configure')({ action: 'remove', id: 'db' });
  assert.equal(afterRemove.length, 0);
});

test('sources-configure rejects an unknown action and an invalid add', (t) => {
  const h = harness(t);
  assert.throws(() => h.handlers.get('sources-configure')({ action: 'frobnicate' }), /Unknown sources-configure action/);
  assert.throws(() => h.handlers.get('sources-configure')({ action: 'add', id: 'x', kind: 'ftp', path: '/y' }), /invalid source/);
  assert.throws(() => h.handlers.get('sources-configure')({}), /needs/);
});