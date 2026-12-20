'use strict';
// UA-F02: runtime-store migration and ownership contract.
// Sole-writer policy: the desktop app enforces one runtime worker per profile
// (single-instance lock + dedicated worker); these tests pin the store-level
// guarantees that make that safe: atomic backup-then-migrate, safe refusal on
// unknown future schemas, and consistency under concurrent openers.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), execFileSync = require('node:child_process').execFileSync;
const {DatabaseSync} = require('node:sqlite');
const {RuntimeStore} = require('../src/runtime/store.cjs');
const D = require('../src/automations/definition.cjs');
const KEY = '7'.repeat(64);
function root(t) { const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-migration-')); t.after(() => { removeDirectory(directory); }); return directory; }
function downgrade(directory, version) { const db = new DatabaseSync(path.join(directory, 'runtime.sqlite')); db.exec(`PRAGMA user_version=${version}`); db.close(); }
function inspect(directory, run) { const db = new DatabaseSync(path.join(directory, 'runtime.sqlite'), {readOnly: true}); try { return run(db); } finally { db.close(); } }
// Fault injection for "backup cannot be written": POSIX denies via directory
// mode; Windows ignores directory modes, so deny write through the ACL instead.
// Unlock must be verified (a stale deny ACE would make rmSync throw EPERM), so
// probe writability and retry before giving up; final teardown is best-effort.
function canWrite(directory) {
  const probe = path.join(directory, '.f02-write-probe');
  try { fs.writeFileSync(probe, 'x'); fs.rmSync(probe, {force: true}); return true; }
  catch { return false; }
}
function lockDirectory(directory) {
  if (process.platform === 'win32') execFileSync('icacls', [directory, '/deny', `${process.env.USERNAME}:W`], {stdio: 'ignore'});
  else fs.chmodSync(directory, 0o555);
}
function unlockDirectory(directory) {
  for (let attempt = 0; attempt < 5; attempt++) {
    if (process.platform === 'win32') { try { execFileSync('icacls', [directory, '/remove:d', process.env.USERNAME], {stdio: 'ignore'}); } catch {} }
    else { try { fs.chmodSync(directory, 0o755); } catch {} }
    if (canWrite(directory)) return true;
  }
  return canWrite(directory);
}
function removeDirectory(directory) {
  unlockDirectory(directory);
  try { fs.rmSync(directory, {recursive: true, force: true, maxRetries: 5, retryDelay: 50}); }
  catch { try { fs.chmodSync(directory, 0o755); } catch {} try { fs.rmSync(directory, {recursive: true, force: true, maxRetries: 5, retryDelay: 50}); } catch {} }
}

test('a newer runtime schema fails safely without touching the stored profile', t => {
  const directory = root(t);
  let store = new RuntimeStore({root: directory, assetKey: KEY});
  store.db.prepare("INSERT OR REPLACE INTO meta VALUES ('installation','f02-newer')").run();
  store.close();
  downgrade(directory, 10);
  assert.throws(() => new RuntimeStore({root: directory, assetKey: KEY}), /newer than this application; no migration attempted/);
  const state = inspect(directory, db => ({version: db.prepare('PRAGMA user_version').get().user_version, check: db.prepare('PRAGMA quick_check').get().quick_check, installation: db.prepare("SELECT value FROM meta WHERE key='installation'").get().value}));
  assert.equal(state.version, 10);
  assert.equal(state.check, 'ok');
  assert.equal(state.installation, 'f02-newer');
});

test('reopening a current-schema profile is a no-op and repeated downgrades each keep a checked backup', t => {
  const directory = root(t);
  let store = new RuntimeStore({root: directory, assetKey: KEY});
  const installation = store.db.prepare("SELECT value FROM meta WHERE key='installation'").get().value;
  store.close();
  const backups = () => fs.readdirSync(directory).filter(n => n.startsWith('runtime.pre-'));
  store = new RuntimeStore({root: directory, assetKey: KEY});
  assert.equal(store.db.prepare('PRAGMA user_version').get().user_version, 9);
  assert.equal(store.db.prepare("SELECT value FROM meta WHERE key='installation'").get().value, installation);
  assert.deepEqual(backups(), []);
  store.close();
  downgrade(directory, 8);
  store = new RuntimeStore({root: directory, assetKey: KEY});
  assert.equal(store.db.prepare('PRAGMA user_version').get().user_version, 9);
  assert.equal(backups().length, 1);
  store.close();
  downgrade(directory, 8);
  store = new RuntimeStore({root: directory, assetKey: KEY});
  assert.equal(store.db.prepare('PRAGMA user_version').get().user_version, 9);
  assert.equal(backups().length, 2);
  assert.equal(store.db.prepare("SELECT value FROM meta WHERE key='installation'").get().value, installation);
  store.close();
});

test('a migration that cannot write its checked backup preserves the profile and retries cleanly', t => {
  const directory = root(t);
  let store = new RuntimeStore({root: directory, assetKey: KEY});
  store.db.prepare("INSERT OR REPLACE INTO meta VALUES ('installation','f02-preserved')").run();
  store.close();
  downgrade(directory, 8);
  lockDirectory(directory);
  try {
    assert.throws(() => new RuntimeStore({root: directory, assetKey: KEY}));
  } finally { unlockDirectory(directory); }
  const state = inspect(directory, db => ({version: db.prepare('PRAGMA user_version').get().user_version, check: db.prepare('PRAGMA quick_check').get().quick_check}));
  assert.equal(state.version, 8);
  assert.equal(state.check, 'ok');
  store = new RuntimeStore({root: directory, assetKey: KEY});
  assert.equal(store.db.prepare('PRAGMA user_version').get().user_version, 9);
  assert.equal(store.db.prepare("SELECT value FROM meta WHERE key='installation'").get().value, 'f02-preserved');
  assert.ok(fs.readdirSync(directory).some(n => n.startsWith('runtime.pre-automations-v8-')));
  store.close();
});

test('two openers on one runtime root coexist without corrupting committed data', t => {
  // Documents the store-level guarantee: SQLite WAL keeps both connections
  // consistent. Exclusive ownership is an app-level concern (single instance +
  // one runtime worker), not a store lock.
  const directory = root(t);
  const a = new RuntimeStore({root: directory, assetKey: KEY});
  const b = new RuntimeStore({root: directory, assetKey: KEY});
  a.db.prepare("INSERT OR REPLACE INTO meta VALUES ('competing','from-a')").run();
  assert.equal(b.db.prepare("SELECT value FROM meta WHERE key='competing'").get().value, 'from-a');
  b.close();
  a.close();
  assert.equal(inspect(directory, db => db.prepare('PRAGMA quick_check').get().quick_check), 'ok');
});

test('migration preserves automation definitions without claiming or firing them', t => {
  const directory = root(t), now = Date.parse('2026-12-01T00:00:00Z');
  let store = new RuntimeStore({root: directory, assetKey: KEY, now: () => now});
  const definition = D.validate({title: 'F02 fixture', kind: 'reminder', prompt: 'FIXTURE_TEXT', sourceChatId: null, schedule: {type: 'interval', timeZone: 'America/Halifax', minutes: 5, anchor: now + 300000}});
  const binding = {value: {identity: 'route-1'}, hash: D.hash({identity: 'route-1'}), review: {}};
  const job = store.automations.save({definition, binding, creator: 'desktop'});
  const before = store.db.prepare('SELECT state,revision,next_due,requested_at FROM automation_jobs WHERE id=?').get(job.id);
  store.close();
  downgrade(directory, 8);
  store = new RuntimeStore({root: directory, assetKey: KEY, now: () => now});
  const after = store.db.prepare('SELECT state,revision,next_due,requested_at FROM automation_jobs WHERE id=?').get(job.id);
  assert.deepEqual(after, before);
  assert.equal(store.automations.job(job.id).definition.title, 'F02 fixture');
  assert.equal(store.db.prepare('SELECT count(*) n FROM automation_fires').get().n, 0);
  assert.equal(store.db.prepare('SELECT count(*) n FROM automation_outputs').get().n, 0);
  store.close();
});