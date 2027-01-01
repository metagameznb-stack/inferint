'use strict';
// Creative + research skill sources (owner request 2027-01-01). Every skill under
// skills/ must be a valid, importable inferint skill: simple YAML frontmatter
// (name + description) plus an instruction body, parseable by the REAL parser the
// skill system uses (src/skills/sources.cjs parseSkill). This keeps the shipped
// skill sources from rotting and proves they can be imported through the normal
// import -> derive -> review -> activate lifecycle. These are instruction-only
// workflows; they grant no permissions and execute nothing.
const test = require('node:test'),
  assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
const { parseSkill } = require('../src/skills/sources.cjs');

const ROOT = path.join(__dirname, '..', 'resources', 'skills');
const skillDirs = fs.existsSync(ROOT)
  ? fs.readdirSync(ROOT).sort().filter((d) => fs.existsSync(path.join(ROOT, d, 'SKILL.md')))
  : [];

// The set of skill sources this workstream is expected to ship.
const EXPECTED = [
  'logo-vector-design',
  'blender-2d-to-3d',
  'godot-game-dev',
  'threejs-scene',
  'office-docs',
  'research-model',
  'research-skills',
  'research-hardware',
];

test('creative + research skill sources are present', () => {
  const present = new Set(skillDirs);
  for (const name of EXPECTED) {
    assert.ok(present.has(name), `missing skill source: skills/${name}/SKILL.md`);
  }
});

test('every skill source parses as a valid inferint skill', () => {
  assert.ok(skillDirs.length >= EXPECTED.length, `found ${skillDirs.length} skill dirs`);
  for (const d of skillDirs) {
    const content = fs.readFileSync(path.join(ROOT, d, 'SKILL.md'), 'utf8');
    const m = parseSkill({ files: [{ path: 'SKILL.md', content }] });
    assert.equal(m.kind, 'skill', `${d}: kind must be skill`);
    assert.match(m.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/, `${d}: name must be lowercase-hyphen`);
    assert.ok(m.name.length <= 64, `${d}: name too long`);
    assert.ok(m.description.trim().length > 0, `${d}: description required`);
    assert.ok(m.description.length <= 1000, `${d}: description too long`);
    assert.ok(m.instructions.trim().length > 0, `${d}: instructions required`);
  }
});

test('each skill name matches its directory and is unique', () => {
  const seen = new Set();
  for (const d of skillDirs) {
    const content = fs.readFileSync(path.join(ROOT, d, 'SKILL.md'), 'utf8');
    const m = parseSkill({ files: [{ path: 'SKILL.md', content }] });
    assert.equal(m.name, d, `${d}: frontmatter name must match the directory`);
    assert.ok(!seen.has(m.name), `duplicate skill name: ${m.name}`);
    seen.add(m.name);
  }
});
