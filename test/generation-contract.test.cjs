'use strict';
// UA-I01 stage 1: general generation contract + provider registry. Pins:
// typed bounded requests (operation gating — edit/upscale refused until
// verified), validated results (format/digest/dimension rules), honest
// provider discovery (unavailable reported with its reason), capability-
// matching dispatch, provider failure surfaced, cancellation honoured.
const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const {validateRequest, validateResult} = require('../src/generation/contract.cjs');
const {GenerationRegistry} = require('../src/generation/registry.cjs');
const uuid = () => crypto.randomUUID();
const sha = () => crypto.createHash('sha256').update('x').digest('hex');
const baseRequest = () => ({operation: 'generate', prompt: 'A watercolor lighthouse at dawn', width: 1024, height: 1024});
const baseResult = (overrides = {}) => ({artifactId: uuid(), sha256: sha(), format: 'png', width: 1024, height: 1024, provider: 'stub', elapsedMs: 1200, bytes: 4096, ...overrides});

test('requests are typed, bounded and frozen; bad inputs are refused', () => {
  const frozen = validateRequest(baseRequest());
  assert.equal(frozen.operation, 'generate');
  assert.equal(frozen.seed, null);
  assert.throws(() => validateRequest({...baseRequest(), surprise: 1}), /Unknown generation request field/);
  assert.throws(() => validateRequest({...baseRequest(), prompt: ''}), /Invalid generation prompt/);
  assert.throws(() => validateRequest({...baseRequest(), prompt: 'x'.repeat(4001)}), /Invalid generation prompt/);
  assert.throws(() => validateRequest({...baseRequest(), width: 63}), /Invalid width/);
  assert.throws(() => validateRequest({...baseRequest(), height: 4097}), /Invalid height/);
  assert.throws(() => validateRequest({...baseRequest(), seed: -1}), /Invalid seed/);
  assert.throws(() => validateRequest({...baseRequest(), options: {a: 'x'.repeat(9000)}}), /Invalid generation options/);
  assert.throws(() => validateRequest({...baseRequest(), sourceArtifactIds: [uuid()]}), /no source artifacts/, 'generate takes no sources');
  assert.throws(() => validateRequest({...baseRequest(), sourceArtifactIds: ['not-a-uuid']}), /Invalid source artifact IDs/);
  const withSeed = validateRequest({...baseRequest(), seed: 42, sourceArtifactIds: [], options: {steps: 20}});
  assert.equal(withSeed.seed, 42);
  assert.throws(() => { withSeed.prompt = 'changed'; }, TypeError, 'the request is frozen');
});

test('edit/upscale are not advertised until verified', () => {
  for (const operation of ['edit', 'upscale', 'inpaint'])
    assert.throws(() => validateRequest({...baseRequest(), operation, sourceArtifactIds: [uuid()]}), /not verified|Unsupported/);
});

test('results are validated against the request and the closed format set', () => {
  const request = validateRequest(baseRequest());
  const result = validateResult(baseResult(), request);
  assert.equal(result.format, 'png');
  assert.throws(() => validateResult(baseResult({sha256: 'nope'}), request), /digest/);
  assert.throws(() => validateResult(baseResult({format: 'tiff'}), request), /format/);
  assert.throws(() => validateResult(baseResult({width: 512}), request), /dimensions differ/);
  assert.throws(() => validateResult(baseResult({bytes: -1}), request), /size/);
  assert.throws(() => validateResult(baseResult({artifactId: 'x'}), request), /artifact ID/);
});

test('discovery reports availability honestly — reasons included', () => {
  const registry = new GenerationRegistry();
  registry.register({name: 'up', operations: ['generate'], probe: () => ({available: true, evidence: {backend: 'rocm'}}), generate: async () => baseResult()});
  registry.register({name: 'down', operations: ['generate'], probe: () => ({available: false, reason: 'GPU busy with another owner'}), generate: async () => baseResult()});
  registry.register({name: 'broken', operations: ['generate'], probe: () => { throw Error('probe crashed'); }, generate: async () => baseResult()});
  const discovered = registry.discover();
  const up = discovered.find((d) => d.provider === 'up');
  assert.equal(up.available, true);
  assert.equal(up.reason, null);
  assert.deepEqual(up.evidence, {backend: 'rocm'});
  const down = discovered.find((d) => d.provider === 'down');
  assert.equal(down.available, false);
  assert.equal(down.reason, 'GPU busy with another owner', 'the unavailability is reported accurately');
  const broken = discovered.find((d) => d.provider === 'broken');
  assert.equal(broken.available, false);
  assert.match(broken.reason, /probe crashed/);
});

test('dispatch matches capability, validates the result and surfaces failure', async () => {
  const registry = new GenerationRegistry();
  let called = 0;
  registry.register({name: 'edit-only', operations: ['edit'], probe: () => ({available: true}), generate: async () => { called++; return baseResult(); }});
  registry.register({name: 'generate-ok', operations: ['generate'], probe: () => ({available: true}), generate: async (request) => { called++; assert.equal(request.operation, 'generate'); return baseResult({provider: 'generate-ok'}); }});
  const result = await registry.generate(baseRequest());
  assert.equal(result.provider, 'generate-ok');
  assert.equal(called, 1, 'the capability-mismatched provider was never called');
  // Provider failure surfaces honestly (no silent substitution).
  const failing = new GenerationRegistry();
  failing.register({name: 'fails', operations: ['generate'], probe: () => ({available: true}), generate: async () => { throw Error('native exited 1'); }});
  await assert.rejects(() => failing.generate(baseRequest()), /native exited 1/);
  // Unavailable providers report their reason.
  const unavailable = new GenerationRegistry();
  unavailable.register({name: 'off', operations: ['generate'], probe: () => ({available: false, reason: 'not installed'}), generate: async () => baseResult()});
  await assert.rejects(() => unavailable.generate(baseRequest()), /unavailable: not installed/);
  await assert.rejects(() => new GenerationRegistry().generate(baseRequest()), /No generation provider registered/);
});

test('cancellation is honoured', async () => {
  const registry = new GenerationRegistry();
  registry.register({
    name: 'slow', operations: ['generate'], probe: () => ({available: true}),
    generate: (request, {signal}) => new Promise((resolve, reject) => {
      const abort = () => reject(Error('aborted'));
      if (signal.aborted) return abort();
      signal.addEventListener('abort', abort, {once: true});
    }),
  });
  const controller = new AbortController();
  const pending = registry.generate(baseRequest(), {signal: controller.signal});
  controller.abort();
  await assert.rejects(() => pending, /cancelled/i);
});

test('provider registration is bounded and duplicate-free', () => {
  const registry = new GenerationRegistry();
  const provider = (name) => ({name, operations: ['generate'], probe: () => ({available: true}), generate: async () => baseResult()});
  registry.register(provider('a'));
  assert.throws(() => registry.register(provider('a')), /already registered/);
  assert.throws(() => registry.register({name: 'b', operations: [], probe: () => ({}), generate: async () => ({})}), /operations/);
  assert.throws(() => registry.register({name: 'c', operations: ['generate'], probe: 1, generate: async () => ({})}), /probe and a generate/);
});