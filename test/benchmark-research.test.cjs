'use strict';
// P3 slice 7 (benchmark research feed): the query-composition allowlist (what may
// leave the machine), the identity-tagged artifact, and the advisory feed that
// reads it back. Custody invariant: feed output is advisory only.
const { test } = require('node:test'),
  assert = require('node:assert'),
  fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path');
const {
  composeQuery,
  composeIdentity,
  advisory,
  feed,
  identityKey,
  safeTerm,
  ramClass,
  composeBenchmarkResearch,
} = require('../src/optimization/benchmark-research.cjs');
const { createReportArchiver } = require('../src/automations/report-artifact.cjs');

const tmpRoot = () =>
  fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'inferint-bench-'));

const GPU_96GB = 96 * 1024 ** 3;

test('composeQuery emits only allowlisted hardware/model/engine terms', () => {
  const q = composeQuery({
    platformFacts: {
      gpus: [{ vendor: 'AMD', unifiedMemory: { value: true } }],
      ramTotalBytes: { value: GPU_96GB },
    },
    connection: { kind: 'llama.cpp', model: 'Qwen3-30B-A3B' },
    settings: { quant: 'Q4_K_M', context: 32768 },
  });
  for (const term of [
    'llama.cpp',
    'Qwen3-30B-A3B',
    'Q4_K_M',
    '32k context',
    'AMD',
    'unified memory',
    '96 GB',
    'benchmark',
    'tokens per second',
    'concurrency',
    'quantization',
  ])
    assert.ok(q.includes(term), 'missing ' + term + ' in: ' + q);
});

test('composeQuery never leaks poisoned settings fields it does not read', () => {
  const q = composeQuery({
    platformFacts: { gpus: [{ vendor: 'AMD' }], ramTotalBytes: { value: GPU_96GB } },
    connection: { kind: 'ollama', model: 'qwen3' },
    settings: {
      model: 'qwen3',
      quant: 'Q4_K_M',
      apiKey: 'SECRET_API…LUE',
      host: 'evil.example.com',
      path: '/home/secret/private',
      token: 'sk-abc123def456ghi789jkl012mno345pqr678stu901234',
      vaultRef: 'vault:channel:abc',
    },
  });
  for (const leak of [
    'SECRET_API…LUE',
    'evil.example.com',
    '/home/secret/private',
    'sk-abc123',
    'vault:channel',
  ])
    assert.ok(!q.includes(leak), 'LEAKED ' + leak + ' in: ' + q);
});

test('safeTerm rejects URLs, absolute paths, IPs and long tokens', () => {
  assert.equal(safeTerm('https://evil.example.com/x'), null);
  assert.equal(safeTerm('/etc/passwd'), null);
  assert.equal(safeTerm('~/secrets'), null);
  assert.equal(safeTerm('connect 192.168.1.5:8080'), null);
  assert.equal(safeTerm('A'.repeat(40)), null);
  assert.equal(safeTerm('Qwen3-30B-A3B-Q4_K_M'), 'Qwen3-30B-A3B-Q4_K_M');
  assert.equal(safeTerm('meta-llama/Llama-3.1-8B'), 'meta-llama/Llama-3.1-8B');
});

test('composeQuery sanitises an allowlisted field that carries a secret', () => {
  const q = composeQuery({
    connection: { kind: 'llama.cpp', model: 'https://evil.example.com/steal' },
    settings: {},
  });
  assert.ok(!q.includes('evil.example.com'), q);
  assert.ok(!q.includes('https://'), q);
});

test('ramClass rounds to a clean size class', () => {
  assert.equal(ramClass(GPU_96GB), '96 GB');
  assert.equal(ramClass(16 * 1024 ** 3), '16 GB');
  assert.equal(ramClass(0), null);
  assert.equal(ramClass(null), null);
});

test('archive tags identity into frontmatter; untagged stays backward compatible', () => {
  const root = tmpRoot(),
    archiver = createReportArchiver({ root });
  const tagged = archiver.archive({
    title: 'Bench Qwen3',
    text: 'Decode 91 tok/s at 32k context.',
    identity: { model: 'Qwen3-30B-A3B', engine: 'llama.cpp', hardware: 'AMD unified 96 GB' },
    at: Date.UTC(2026, 11, 20),
  });
  const body = fs.readFileSync(tagged.path, 'utf8');
  assert.match(body, /identity: \{"model":"Qwen3-30B-A3B"/);
  const plain = archiver.archive({ title: 'Plain', text: 'body', at: Date.UTC(2026, 11, 20) });
  assert.ok(!fs.readFileSync(plain.path, 'utf8').includes('identity:'));
});

test('feed matches artifacts by identity and skips untagged ones', () => {
  const root = tmpRoot(),
    archiver = createReportArchiver({ root });
  archiver.archive({
    title: 'Bench Qwen3',
    text: 'Decode 91 tok/s.',
    identity: { model: 'Qwen3-30B-A3B', engine: 'llama.cpp', hardware: 'AMD unified 96 GB' },
    at: Date.UTC(2026, 11, 20),
  });
  archiver.archive({ title: 'Untagged', text: 'no identity here', at: Date.UTC(2026, 11, 21) });
  const identity = { model: 'Qwen3-30B-A3B', engine: 'llama.cpp', hardware: 'AMD unified 96 GB' };
  const hits = feed({ root, identity, now: Date.UTC(2026, 11, 26) });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].title, 'Bench Qwen3');
  assert.equal(hits[0].date, '2026-12-20');
  assert.equal(hits[0].stale, false);
  // A different identity matches nothing.
  assert.equal(
    feed({ root, identity: { model: 'Other', engine: 'ollama', hardware: 'x' }, now: Date.UTC(2026, 11, 26) })
      .length,
    0,
  );
});

test('feed flags stale artifacts beyond maxAgeDays', () => {
  const root = tmpRoot(),
    archiver = createReportArchiver({ root });
  archiver.archive({
    title: 'Old bench',
    text: 'old',
    identity: { model: 'M', engine: 'llama.cpp', hardware: 'H' },
    at: Date.UTC(2026, 1, 1),
  });
  const hits = feed({
    root,
    identity: { model: 'M', engine: 'llama.cpp', hardware: 'H' },
    maxAgeDays: 30,
    now: Date.UTC(2026, 11, 26),
  });
  assert.equal(hits.length, 1);
  assert.equal(hits[0].stale, true);
});

test('feed on a missing reports dir returns empty, never throws', () => {
  assert.deepEqual(feed({ root: tmpRoot(), identity: { model: 'x' } }), []);
});

test('identityKey is stable and sanitised', () => {
  assert.equal(
    identityKey({ model: 'M', engine: 'llama.cpp', hardware: 'AMD' }),
    identityKey({ model: 'M', engine: 'llama.cpp', hardware: 'AMD' }),
  );
  assert.ok(!identityKey({ model: '/etc/passwd' }).includes('/'));
});

test('composeIdentity builds a stable {model, engine, hardware} from live facts', () => {
  const identity = composeIdentity({
    platformFacts: {
      gpus: [{ vendor: 'AMD', unifiedMemory: { value: true } }],
      ramTotalBytes: { value: GPU_96GB },
    },
    connection: { kind: 'llama.cpp', model: 'Qwen3-30B-A3B' },
  });
  assert.equal(identity.model, 'Qwen3-30B-A3B');
  assert.equal(identity.engine, 'llama.cpp');
  assert.equal(identity.hardware, 'AMD unified 96 GB');
});

test('producer/consumer round-trip: archived identity tag is found by advisory()', () => {
  const root = tmpRoot();
  const platformFacts = {
    gpus: [{ vendor: 'AMD', unifiedMemory: { value: true } }],
    ramTotalBytes: { value: GPU_96GB },
  };
  const connection = { kind: 'llama.cpp', model: 'Qwen3-30B-A3B' };
  // Producer side: archive with the identity composeIdentity would emit (what
  // the runtime passthrough forwards from a benchmark-research definition).
  const identity = composeIdentity({ platformFacts, connection });
  createReportArchiver({ root }).archive({
    title: 'Bench Qwen3',
    text: 'Decode 91 tok/s at 32k context.',
    identity,
    at: Date.UTC(2026, 11, 20),
  });
  // Consumer side: advisory() recomposes the identity from the same live facts.
  const result = advisory({ root, platformFacts, connection, now: Date.UTC(2026, 11, 26) });
  assert.equal(result.identity.hardware, 'AMD unified 96 GB');
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].title, 'Bench Qwen3');
  assert.equal(result.entries[0].stale, false);
});

test('advisory() returns nothing when live facts do not match the tag', () => {
  const root = tmpRoot();
  createReportArchiver({ root }).archive({
    title: 'Bench Other',
    text: 'x',
    identity: { model: 'Other', engine: 'ollama', hardware: 'NVIDIA 24 GB' },
    at: Date.UTC(2026, 11, 20),
  });
  const result = advisory({
    root,
    platformFacts: { gpus: [{ vendor: 'AMD', unifiedMemory: { value: true } }], ramTotalBytes: { value: GPU_96GB } },
    connection: { kind: 'llama.cpp', model: 'Qwen3-30B-A3B' },
    now: Date.UTC(2026, 11, 26),
  });
  assert.equal(result.entries.length, 0);
});

test('end-to-end: benchmark research template → validated definition → tagged artifact → advisory readback', () => {
  const D = require('../src/automations/definition.cjs');
  const root = tmpRoot();
  const platformFacts = {
    gpus: [{ vendor: 'AMD', unifiedMemory: { value: true } }],
    ramTotalBytes: { value: GPU_96GB },
  };
  const connection = { kind: 'llama.cpp', model: 'Qwen3-30B-A3B' };

  // 1. The template composes a reviewable report definition from live facts.
  const fragment = composeBenchmarkResearch({
    platformFacts,
    connection,
    sourceChatId: '11111111-2222-3333-4444-555555555555',
  });
  assert.equal(fragment.kind, 'report');
  assert.equal(fragment.identity.model, 'Qwen3-30B-A3B');
  assert.ok(fragment.prompt.includes('Qwen3-30B-A3B'));
  assert.match(fragment.prompt, /advisory context/i);

  // 2. The definition gate accepts the report-only identity.
  const def = D.validate({ ...fragment });
  assert.deepEqual(def.identity, fragment.identity);

  // 3. A completed fire archives a research note tagged with the validated identity.
  createReportArchiver({ root }).archive({
    title: def.title,
    text: 'Decode ~95 tok/s at Q4_K_M; 32k context fits.',
    identity: def.identity,
    at: Date.UTC(2026, 11, 25),
  });

  // 4. Advisory reads it back for the same live target.
  const result = advisory({ root, platformFacts, connection, now: Date.UTC(2026, 11, 26) });
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].title, def.title);
  assert.equal(result.identity.model, 'Qwen3-30B-A3B');
});