'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { defineTool, validateArguments, KINDS } = require('../src/tools/contract.cjs');
const { createRegistry } = require('../src/tools/registry.cjs');
const { createToolAuthority, redact } = require('../src/tools/execute.cjs');
const { buildCatalog, FAMILIES } = require('../src/tools/catalog.cjs');

test('defineTool emits the canonical descriptor and carries the permission kind', () => {
  const descriptor = defineTool({
    name: 'web_search',
    description: 'Search the web.',
    kind: 'read',
    properties: { query: { type: 'string' } },
    required: ['query'],
  });
  assert.equal(descriptor.type, 'function');
  assert.equal(descriptor.function.name, 'web_search');
  assert.equal(descriptor.kind, 'read');
  assert.equal(descriptor.function.parameters.additionalProperties, false);
  assert.deepEqual(descriptor.function.parameters.required, ['query']);
});

test('defineTool fails fast on bad specs', () => {
  assert.throws(() => defineTool({ description: 'd', properties: {} }), /name is required/);
  assert.throws(() => defineTool({ name: 'x' }), /description is required/);
  assert.throws(
    () => defineTool({ name: 'x', description: 'd', kind: 'nope' }),
    /Unknown tool kind/,
  );
  assert.throws(() =>
    defineTool({ name: 'x', description: 'd', properties: { 'not a name': { type: 'string' } } }),
  );
});

test('validateArguments enforces required fields and types', () => {
  const descriptor = defineTool({
    name: 't',
    description: 'd',
    kind: 'read',
    properties: { query: { type: 'string' } },
    required: ['query'],
  });
  assert.doesNotThrow(() => validateArguments(descriptor, { query: 'hi' }));
  assert.throws(() => validateArguments(descriptor, {}), /Missing required argument/);
  assert.throws(() => validateArguments(descriptor, { query: 5 }), /Invalid argument type/);
});

test('registry.add is a one-liner and duplicate names are conflicts', () => {
  const registry = createRegistry();
  registry.add({ name: 'dup', description: 'd', kind: 'read', properties: {} }, () => 'a');
  assert.equal(registry.size(), 1);
  assert.ok(registry.has('dup'));
  assert.throws(
    () => registry.add({ name: 'dup', description: 'd', kind: 'read', properties: {} }, () => 'b'),
    /already registered/,
  );
});

test('register requires an adapter function', () => {
  const registry = createRegistry();
  assert.throws(
    () => registry.register(defineTool({ name: 'x', description: 'd', properties: {} }), null),
    /adapter function/,
  );
});

test('unknown tools throw — there are no parallel paths', async () => {
  const authority = createToolAuthority({ registry: createRegistry() });
  await assert.rejects(() => authority.execute('ghost', {}), /not registered/);
});

test('reads run unasked; writes are gated when YOLO is off', async () => {
  const registry = createRegistry();
  registry.add({ name: 'r', description: 'd', kind: 'read', properties: {} }, () => 'read-ok');
  registry.add({ name: 'w', description: 'd', kind: 'write', properties: {} }, () => 'write-ok');
  const authority = createToolAuthority({ registry, yolo: false });
  assert.equal(await authority.execute('r', {}), 'read-ok');
  await assert.rejects(() => authority.execute('w', {}), /requires approval/);
});

test('writes run under YOLO and are journaled', async () => {
  const records = [];
  const registry = createRegistry();
  registry.add({ name: 'w', description: 'd', kind: 'write', properties: {} }, () => 'write-ok');
  const authority = createToolAuthority({
    registry,
    yolo: true,
    journal: { record: (event) => records.push(event) },
  });
  assert.equal(await authority.execute('w', {}), 'write-ok');
  assert.equal(records.length, 1);
  assert.equal(records[0].tool, 'w');
  assert.equal(records[0].kind, 'write');
});

test('a custom authorize callback can approve a gated write', async () => {
  const registry = createRegistry();
  registry.add({ name: 'w', description: 'd', kind: 'write', properties: {} }, () => 'ok');
  const authority = createToolAuthority({
    registry,
    yolo: false,
    authorize: ({ tool, kind }) => ({ approved: tool === 'w' && kind === 'write' }),
  });
  assert.equal(await authority.execute('w', {}), 'ok');
});

test('journal redaction masks credential-shaped fields and values', () => {
  const redacted = redact({
    apiKey: 'sk-abcdef0123456789',
    nested: { token: 'hunter2', safe: 'ok' },
    list: ['Bearer abcdefgh12345678', 'plain'],
  });
  assert.equal(redacted.apiKey, '[redacted]');
  assert.equal(redacted.nested.token, '[redacted]');
  assert.equal(redacted.nested.safe, 'ok');
  assert.equal(redacted.list[0], '[redacted]');
  assert.equal(redacted.list[1], 'plain');
});

test('the broad catalog registers every core family once a handler is supplied', () => {
  const handlers = Object.fromEntries(FAMILIES.map((f) => [f.name, () => ({ ok: true })]));
  const registry = buildCatalog(handlers);
  assert.equal(registry.size(), FAMILIES.length);
  for (const family of FAMILIES) assert.ok(registry.has(family.name));
});

test('the catalog omits families the host cannot service', () => {
  const registry = buildCatalog({ web_search: () => ({}) });
  assert.ok(registry.has('web_search'));
  assert.ok(!registry.has('create_file'));
});

test('a catalog read tool executes end-to-end through the authority', async () => {
  const registry = buildCatalog({ web_search: (args) => ({ results: args.query }) });
  const authority = createToolAuthority({ registry, yolo: false });
  assert.deepEqual(await authority.execute('web_search', { query: 'hello' }), {
    results: 'hello',
  });
});

test('the catalog covers the core families with sensible permission kinds', () => {
  const byName = Object.fromEntries(FAMILIES.map((f) => [f.name, f.kind]));
  assert.equal(byName.web_search, 'read');
  assert.equal(byName.create_file, 'write');
  assert.equal(byName.run_scoped_command, 'effect');
  assert.equal(byName.generate_image, 'effect');
});