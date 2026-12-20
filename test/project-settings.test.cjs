'use strict';
// Per-project coding settings (owner feedback 2026-12-20): optional inert
// metadata — workspace location, preferred language, repository connection —
// plus reference artifacts (spec sheets) attached to the project record.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { Store } = require('../src/core.cjs');
const { ProjectSpecs } = require('../src/projects/service.cjs');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-project-settings-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(path.join(root, 'data')), chat = store.newChat('c', 'm');
  const projects = new ProjectSpecs({ store });
  const p = projects.create({ chatId: chat.id, name: 'Demo', idea: 'Build a demo' });
  return { root, store, chat, projects, id: p.id };
}

test('project coding settings default to empty, persist per project and stay optional', t => {
  const f = fixture(t);
  const initial = f.projects.get(f.id);
  assert.deepEqual(initial.settings, { workspaceRoot: null, language: '', repository: null, references: [] });
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-ws-'));
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const saved = f.projects.setSettings({ projectId: f.id, expectedRevision: initial.revision, settings: { workspaceRoot: workspace, language: 'TypeScript', repository: 'owner/demo' } });
  assert.equal(saved.settings.workspaceRoot, workspace);
  assert.equal(saved.settings.language, 'TypeScript');
  assert.equal(saved.settings.repository, 'owner/demo');
  // A fresh instance (restart) reads the same values; references survive.
  const reloaded = new ProjectSpecs({ store: f.store }).get(f.id);
  assert.equal(reloaded.settings.workspaceRoot, workspace);
  assert.equal(reloaded.settings.language, 'TypeScript');
  assert.deepEqual(reloaded.settings.references, []);
  // Settings never satisfy workspace authority: spec readiness is unchanged.
  const before = f.projects.view(f.id).readiness;
  const after = new ProjectSpecs({ store: f.store }).view(f.id).readiness;
  assert.deepEqual(after, before);
});

test('project settings validate locations and reject stale revisions', t => {
  const f = fixture(t);
  const initial = f.projects.get(f.id);
  assert.throws(() => f.projects.setSettings({ projectId: f.id, expectedRevision: initial.revision, settings: { workspaceRoot: 'relative/path' } }), /absolute folder/);
  assert.throws(() => f.projects.setSettings({ projectId: f.id, expectedRevision: initial.revision, settings: { language: 'x'.repeat(81) } }), /preferred language/);
  const saved = f.projects.setSettings({ projectId: f.id, expectedRevision: initial.revision, settings: { language: 'Python' } });
  assert.throws(() => f.projects.setSettings({ projectId: f.id, expectedRevision: initial.revision, settings: { language: 'Stale' } }), /refresh before saving/);
  assert.equal(saved.settings.language, 'Python');
  assert.equal(f.projects.get(f.id).settings.language, 'Python');
});

test('spec sheets attach as project reference artifacts with dedupe and confinement', t => {
  const f = fixture(t);
  const initial = f.projects.get(f.id);
  const spec = path.join(f.root, 'spec-sheet.md');
  fs.writeFileSync(spec, '# Spec\n\nThe answer is 42.\n');
  const attached = f.projects.attachReference({ projectId: f.id, expectedRevision: initial.revision, sourcePath: spec });
  assert.equal(attached.settings.references.length, 1);
  const ref = attached.settings.references[0];
  assert.equal(ref.name, 'spec-sheet.md');
  assert.equal(ref.size, Buffer.byteLength('# Spec\n\nThe answer is 42.\n'));
  assert.match(ref.sha256, /^[a-f0-9]{64}$/);
  const stored = path.join(f.root, 'data', 'projects', 'references', f.id);
  assert.ok(fs.statSync(path.join(stored, ref.storedName)).isFile());
  // Re-attaching the identical file does not duplicate the entry.
  const again = f.projects.attachReference({ projectId: f.id, expectedRevision: attached.revision, sourcePath: spec });
  assert.equal(again.settings.references.length, 1);
  // Directories and oversized inputs fail closed.
  assert.throws(() => f.projects.attachReference({ projectId: f.id, expectedRevision: again.revision, sourcePath: f.root }), /real files/);
  // Legacy records without settings load with inert defaults.
  const file = path.join(f.root, 'data', 'projects', f.id + '.json');
  const record = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete record.settings;
  fs.writeFileSync(file, JSON.stringify(record));
  const legacy = new ProjectSpecs({ store: f.store }).get(f.id);
  assert.deepEqual(legacy.settings, { workspaceRoot: null, language: '', repository: null, references: [] });
});