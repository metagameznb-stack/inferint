'use strict';
// Item-13 built-in presets: declarative data over the ONE research engine.
// These tests assert the presets materialize into exactly the argument shape
// src/web/service.cjs validates (query < 2000 chars, <= 5 hostname sites,
// freshness enum, 1..30 pages) and that presets stay pure data — never a
// parallel engine, never credential material, never an install/activate claim.
const test = require('node:test'), assert = require('node:assert/strict');
const { PRESETS, preset, list, materialize } = require('../src/web/presets.cjs');

const HOST = /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i;

test('registry documents the three built-in presets and the loops they feed', () => {
  assert.deepEqual(Object.keys(PRESETS).sort(), ['hardware-upgrade', 'model-research', 'skills-to-learn']);
  for (const row of Object.values(PRESETS)) {
    assert.ok(row.label && row.description && row.guidance);
    assert.match(row.feeds, /^item \d+/);
    assert.equal(typeof row.query, 'function');
    assert.ok(Array.isArray(row.sites) && row.sites.length <= 5);
    assert.ok(row.sites.every((s) => HOST.test(s)), 'sites are hostnames');
    assert.ok(['day', 'week', 'month', 'year'].includes(row.freshness));
    assert.ok(Number.isSafeInteger(row.pages) && row.pages >= 1 && row.pages <= 30);
  }
  assert.equal(PRESETS['model-research'].feeds, 'item 3 (model currency loop)');
  assert.equal(PRESETS['skills-to-learn'].feeds, 'item 10 (native skills & safe derivation)');
  assert.equal(PRESETS['hardware-upgrade'].feeds, 'item 1 (auto-detection / hardware fit)');
});

test('every preset materializes into engine-valid research args for the one research authority', () => {
  for (const id of Object.keys(PRESETS)) {
    const args = materialize(id, { topic: 'vision on a 16GB GPU' });
    // The exact validators src/web/service.cjs search()/research() apply:
    assert.equal(typeof args.query, 'string');
    assert.ok(args.query.trim().length > 0 && args.query.length <= 2000);
    assert.ok(args.query.includes('vision on a 16GB GPU'), 'topic is substituted');
    assert.ok(Array.isArray(args.sites) && args.sites.length <= 5 && args.sites.every((s) => HOST.test(s)));
    assert.ok(['day', 'week', 'month', 'year'].includes(args.freshness));
    assert.ok(Number.isSafeInteger(args.pages) && args.pages >= 1 && args.pages <= 30);
    assert.equal(args.preset, id);
    assert.ok(args.guidance.length > 40);
  }
});

test('presets stay honest: guidance cites opened pages, never installs, sources untrusted', () => {
  for (const row of Object.values(PRESETS)) {
    assert.match(row.guidance, /cite|Cite/);
    assert.ok(!/install|activate|buy|purchase|swap/i.test(row.guidance), 'advisory only, no side-effect verbs');
  }
  assert.match(PRESETS['skills-to-learn'].guidance, /derivation review gate/);
  assert.match(PRESETS['hardware-upgrade'].guidance, /advisory/i);
});

test('materialize refuses unknown presets and bad topics; presets carry no secrets', () => {
  assert.throws(() => preset('nope'), /Unknown research preset/);
  assert.throws(() => materialize('model-research'), /topic/);
  assert.throws(() => materialize('model-research', { topic: '   ' }), /topic/);
  assert.throws(() => materialize('model-research', { topic: 'x'.repeat(301) }), /topic/);
  const dump = JSON.stringify(list()) + JSON.stringify(Object.keys(PRESETS));
  assert.ok(!/token|secret|password|api[_-]?key/i.test(dump), 'preset data never carries credential material');
  assert.equal(list().length, 3);
  assert.ok(list().every((row) => row.id && row.label && row.feeds));
});