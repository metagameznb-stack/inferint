'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createRegistry } = require('../src/tools/registry.cjs');
const { buildHostRegistry, registerSurface } = require('../src/tools/host-bridge.cjs');

const desc = (name) => ({
  type: 'function',
  function: {
    name,
    description: 'd',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
      additionalProperties: false,
    },
  },
});

// A mock native tool surface: tools() lists descriptors, call() records the name.
const mockSurface = (names, log) => ({
  tools: () => names.map(desc),
  call: (name) => {
    log.push(name);
    return { ok: true, name };
  },
});

test('registerSurface registers each tool and delegates calls to the surface', async () => {
  const log = [];
  const registry = registerSurface(createRegistry(), mockSurface(['alpha', 'beta'], log));
  assert.equal(registry.size(), 2);
  assert.ok(registry.has('alpha'));
  assert.ok(registry.has('beta'));
  const result = await registry.get('alpha').adapter({ q: 1 }, {});
  assert.deepEqual(result, { ok: true, name: 'alpha' });
  assert.deepEqual(log, ['alpha']);
});

test('buildHostRegistry combines native surfaces and the capability bridge', () => {
  const registry = buildHostRegistry({
    surfaces: [mockSurface(['native_y'], [])],
    capabilityBridge: mockSurface(['cap_x'], []),
  });
  assert.equal(registry.size(), 2);
  assert.ok(registry.has('native_y'));
  assert.ok(registry.has('cap_x'));
});

test('native surfaces win over the capability bridge for a duplicate name', () => {
  const registry = buildHostRegistry({
    surfaces: [mockSurface(['shared'], [])],
    capabilityBridge: mockSurface(['shared'], []),
  });
  // One entry, no throw — the duplicate is resolved, not stacked.
  assert.equal(registry.size(), 1);
  assert.ok(registry.has('shared'));
});

test('extra registrations add tools the surfaces do not expose', async () => {
  const registry = buildHostRegistry({
    surfaces: [],
    extra: [{ descriptor: desc('create_file'), adapter: async () => ({ created: true }) }],
  });
  assert.ok(registry.has('create_file'));
  assert.deepEqual(await registry.get('create_file').adapter({}, {}), { created: true });
});

test('an absent or malformed surface is skipped, never fatal', () => {
  const registry = registerSurface(createRegistry(), { tools: null });
  assert.equal(registry.size(), 0);
  const combined = buildHostRegistry({ surfaces: [null, undefined], capabilityBridge: null });
  assert.equal(combined.size(), 0);
});

test('the bridge registry feeds the execution authority end-to-end', async () => {
  const { createToolAuthority } = require('../src/tools/execute.cjs');
  const registry = buildHostRegistry({ surfaces: [mockSurface(['read_tool'], [])] });
  const authority = createToolAuthority({ registry, yolo: false });
  // read_tool has no explicit kind on its descriptor; the bridge preserves it.
  assert.ok(registry.has('read_tool'));
  const result = await authority.execute('read_tool', {});
  assert.deepEqual(result, { ok: true, name: 'read_tool' });
});