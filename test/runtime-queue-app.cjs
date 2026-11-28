'use strict';
// Actual main/preload/renderer + utility runtime. Only model/provider responses are fixtures.
const {app} = require('electron'), fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const root = process.env.INFERINT_QUEUE_APP_DIR;
if (!root || fs.existsSync(root)) throw Error('Choose a fresh INFERINT_QUEUE_APP_DIR');
fs.mkdirSync(root, {recursive: true}); process.env.INFERINT_DATA_DIR = path.join(root, 'data');
let modelRequests = 0, providerCalls = 0, toolName;
const fail = error => { fs.writeFileSync(path.join(root, 'error.txt'), error.stack || String(error)); app.exit(1); };
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', bytes => {body += bytes;}); req.on('end', () => {
    if (req.url !== '/v1/chat/completions') {res.writeHead(404); return res.end('{}');}
    try {
      const value = JSON.parse(body); modelRequests++;
      assert.ok(value.tools.some(t => t.function.name === toolName));
      res.writeHead(200, {'Content-Type': 'text/event-stream'});
      if (modelRequests === 1) res.write('data: ' + JSON.stringify({choices: [{delta: {tool_calls: [{index: 0, id: 'call-queue-app', type: 'function', function: {name: toolName, arguments: JSON.stringify({query: 'private-input-marker'})}}]}}]}) + '\n\n');
      else { assert.equal(JSON.parse(value.messages.find(m => m.role === 'tool').content).data.answer, 42); res.write('data: ' + JSON.stringify({choices: [{delta: {content: 'INFERINT_OK'}}]}) + '\n\n'); }
      res.end('data: [DONE]\n\n');
    } catch (error) {res.destroy(); fail(error);}
  });
});
server.listen(0, '127.0.0.1', async () => {
  try {
    const {Store} = require('../src/core.cjs'), registryModule = require('../src/capabilities/service.cjs'), {RuntimeStore, hash} = require('../src/runtime/store.cjs');
    const Original = registryModule.Capabilities;
    registryModule.Capabilities = class FixtureProvider extends Original {
      constructor(options) {super({...options, get: async url => {assert.equal(url.origin, 'https://api.example.com'); assert.equal(url.searchParams.get('q'), 'private-input-marker'); providerCalls++; return '{"answer":42}';}});}
    };
    const store = new Store(process.env.INFERINT_DATA_DIR); store.state.advancedMode = true;
    store.state.connections = [{id: 'fixture', base: 'http://127.0.0.1:' + server.address().port, kind: 'generic', models: [{id: 'fixture-model'}], context: 100000}]; store.save();
    const registry = new Original({store, inspect: async () => ({repository: 'https://github.com/fixture/queue', commit: 'a'.repeat(40), files: [{path: 'README.md', content: 'Fixture'}]})});
    const entry = await registry.acquire('https://github.com/fixture/queue'); registry.draft({id: entry.id, manifest: {schema: 'harbor.capability/1', name: 'Queue app fixture', description: 'Read fixture', kind: 'http', origin: 'https://api.example.com', auth: 'none', tools: [{name: 'get_answer', description: 'Read fixture answer', path: '/answer', parameters: {query: {type: 'string', description: 'Query'}}, required: ['query'], query: {q: 'query'}}]}}); registry.activate(registry.preview({id: entry.id}).token); toolName = registry.tools()[0].function.name;
    const runtime = new RuntimeStore({root: path.join(store.root, 'runtime')});
    runtime.registerProviders([{id: 'connector.' + entry.id, feature: 'web', label: 'Queue app fixture', network: 'public', implemented: true, kind: 'reviewed-connector', contractHash: hash(registry.approved(registry.entry(entry.id)))}]);
    runtime.configure({feature: 'web', provider: 'connector.' + entry.id, enabled: true, expectedRevision: runtime.revision('web')}); runtime.close();
    app.on('will-quit', () => {
      try {
        const report = JSON.parse(fs.readFileSync(path.join(store.root, 'self-test.json'), 'utf8')), saved = JSON.parse(fs.readFileSync(store.file, 'utf8'));
        assert.deepEqual(report.renderErrors, []); assert.equal(report.liveChat.answer, 'INFERINT_OK'); assert.equal(providerCalls, 1); assert.equal(modelRequests, 2);
        const message = saved.chats.flatMap(c => c.messages).find(m => m.runtimeDelivery); assert.ok(message); assert.equal(message.runtimeDelivery.token, undefined);
        assert.ok(report.capabilityRuntime.queues.outputStates.some(r => r.state === 'delivered' && r.count === 1));
        fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify({passed: true, actualMainAndRenderer: true, actualUtilityRuntime: true, actualOSProtectedKey: report.capabilityRuntime.queues.available, persistedBeforeAck: true, modelRequests, providerCalls, modelSimulated: true, providerSimulated: true, renderErrors: report.renderErrors}, null, 2)); server.close();
      } catch (error) {fail(error);}
    });
    process.argv.push('--inferint-self-test', '--live-chat-test'); require('../src/main.cjs');
  } catch (error) {fail(error);}
});
setTimeout(() => fail(Error('Queue full-app qualification timed out')), 45000).unref();
