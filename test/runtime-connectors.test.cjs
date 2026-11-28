'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {Store} = require('../src/core.cjs'), {Capabilities} = require('../src/capabilities/service.cjs');
const {CapabilityControls} = require('../src/runtime/controls.cjs'), {CapabilityConnectorBridge} = require('../src/runtime/connectors.cjs');
const {hash} = require('../src/runtime/store.cjs');
const manifest = name => ({schema: 'harbor.capability/1', name, description: 'Fixture search provider', kind: 'http', origin: 'https://api.example.com', auth: 'none', tools: [{name: 'search', description: 'Search fixture', path: '/search', parameters: {query: {type: 'string', description: 'Search query'}}, required: ['query'], query: {q: 'query'}}]});
test('reviewed providers can replace each other, survive disable, and cannot bypass their bound feature', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-provider-')), store = new Store(path.join(root, 'desktop'));
  const controls = new CapabilityControls({root: path.join(root, 'runtime'), assetKey: '9'.repeat(64)});
  t.after(async () => {await controls.close(); fs.rmSync(root, {recursive: true, force: true});});
  await controls.start(); let calls = 0;
  const registry = new Capabilities({store, inspect: async () => ({repository: 'https://github.com/fixture/provider', commit: 'a'.repeat(40), files: [{path: 'README.md', content: 'Fixture API'}]}), get: async () => {calls++; return '{"answer":42}';}});
  const first = await registry.acquire('https://github.com/fixture/first'), second = await registry.acquire('https://github.com/fixture/second');
  for (const [entry, name] of [[first, 'First provider'], [second, 'Second provider']]) { const draft = registry.draft({id: entry.id, manifest: manifest(name)}); registry.activate(registry.preview({id: entry.id, version: draft.version}).token); }
  const bridge = new CapabilityConnectorBridge({registry, controls}); await bridge.sync();
  assert.equal(controls.feature('web').providers.filter(p => p.kind === 'reviewed-connector').length, 2);
  const choose = async id => controls.configure({feature: 'web', enabled: true, provider: 'connector.' + id, expectedRevision: controls.feature('web').revision});
  await choose(first.id);
  const firstTool = registry.tools().find(t => t.function.name.includes(first.id.replaceAll('-', ''))).function.name;
  assert.equal((await bridge.call(firstTool, {query: 'one'})).data.answer, 42);
  await choose(second.id);
  await assert.rejects(bridge.call(firstTool, {query: 'again'}), /disabled/);
  const secondTool = registry.tools().find(t => t.function.name.includes(second.id.replaceAll('-', ''))).function.name;
  assert.equal((await bridge.call(secondTool, {query: 'two'})).data.answer, 42);
  await controls.configure({feature: 'web', enabled: false, provider: controls.feature('web').provider, expectedRevision: controls.feature('web').revision});
  assert.equal(bridge.tools().length, 0);
  await assert.rejects(bridge.call(secondTool, {query: 'blocked'}), /disabled/);
  assert.equal(calls, 2);
  assert.equal(registry.tools().length, 2, 'Original registry records retained without bypassing the feature broker');
});

test('a replacement provider contract change invalidates already queued authorization', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-provider-revision-')), controls = new CapabilityControls({root});
  t.after(async () => {await controls.close(); fs.rmSync(root, {recursive: true, force: true});}); await controls.start();
  const provider = {id: 'connector.12345678-1234-1234-1234-123456789abc', label: 'Fixture', feature: 'web', network: 'public', implemented: true, kind: 'reviewed-connector', contractHash: hash('one')};
  await controls.registerProviders([provider]);
  await controls.configure({feature: 'web', enabled: true, provider: provider.id, expectedRevision: controls.feature('web').revision});
  const old = controls.feature('web');
  const job = await controls.client.call('enqueue', {sourceKey: 'fixture', feature: 'web', provider: provider.id, revision: old.revision, effect: 'read', digest: hash('query')});
  await controls.registerProviders([{...provider, contractHash: hash('two')}]);
  assert.notEqual(controls.feature('web').revision, old.revision);
  assert.equal((await controls.client.call('job', job.id)).state, 'waiting_user');
  await assert.rejects(controls.client.call('start', job.id), /not queued/);
});
