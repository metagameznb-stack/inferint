'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http'), crypto = require('node:crypto');
const {Store} = require('../src/core.cjs');
const {CapabilityControls} = require('../src/runtime/controls.cjs');
const {ExecutionBridge} = require('../src/runtime/execution-bridge.cjs');
const {TOOLS: MEMORY} = require('../src/memory/bridge.cjs');
const {TOOLS: WEB} = require('../src/web/tools.cjs');
test('real chat worker saves ordered fallback receipts, current-turn scope and provenance through restart', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-grounding-worker-')), store = new Store(root), chat = store.newChat('fixture', 'fixture');
  const prior = {id: crypto.randomUUID(), role: 'user', status: 'complete', content: 'The maintenance window was 15 minutes.'}; chat.messages.push(prior); store.save();
  const controls = new CapabilityControls({root: path.join(root, 'runtime'), assetKey: '7'.repeat(64)}); await controls.start();
  await controls.configure({feature: 'web', provider: 'legacy.strata', enabled: true, expectedRevision: controls.feature('web').revision});
  const server = http.createServer(async (req, res) => {
    let body = ''; for await (const part of req) body += part; const input = JSON.parse(body);
    const checkResults = input.messages.filter(m => m.role === 'tool').map(m => {try {return JSON.parse(m.content);} catch {return {};}}).filter(x => x.schema === 'inferint.answer-check/1');
    let delta;
    if (checkResults.length < 2) {
      const args = {claim: 'scheduled maintenance duration', support: checkResults.length ? 'adequate' : 'none', sourceUrls: checkResults.length ? ['https://example.org/runbook'] : [], issues: [],
        supportQuery: 'maintenance duration evidence', challengeQuery: 'maintenance duration corrections', publicSearchSafe: true};
      delta = {tool_calls: [{index: 0, id: crypto.randomUUID(), type: 'function', function: {name: 'cap_answer_check', arguments: JSON.stringify(args)}}]};
    } else delta = {content: '15 minutes. [Runbook](https://example.org/runbook)'};
    res.writeHead(200, {'Content-Type': 'text/event-stream'}); res.end('data: ' + JSON.stringify({choices: [{delta}]}) + '\n\ndata: [DONE]\n\n');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {await controls.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); fs.rmSync(root, {recursive: true, force: true});});
  const requests = [], acknowledgements = [];
  const host = async ({method, args, signal}) => {
    if (method === 'resolve') return {connection: {base: 'http://127.0.0.1:' + server.address().port, model: 'fixture', kind: 'llama.cpp', context: 100000}, key: '', system: 'Fixture', generation: {}, compression: {enabled: false}, tools: [...MEMORY, ...WEB], effects: Object.fromEntries([...MEMORY, ...WEB].map(t => [t.function.name, 'read']))};
    if (method === 'measure') return {tokens: 100};
    if (method === 'sessionOptions') return {};
    if (method === 'chatTool') {
      const turn = chat.messages.filter(m => m.role === 'user').at(-1);
      assert.equal(turn.content, 'What is the maintenance window?', 'Broker must receive the current user checkpoint before automatic web actions');
      assert.ok(chat.messages.some(m => m.tool_calls?.some(c => c.id === args.callId)), 'Automatic call must already be projected');
      requests.push({name: args.name, turnId: turn.id});
      const value = args.name === 'cap_memory_search' ? {insufficient: true, evidence: []} : {status: 'ok', sources: [{sourceId: 'read-page', sourceType: 'page', url: 'https://example.org/runbook', title: 'Public runbook', text: 'Maintenance lasts 15 minutes.'}]};
      let delivery;
      const content = await controls.operation('web', 'legacy.strata', {name: args.name, args: args.args}, async () => JSON.stringify(value), {signal, destination: {actorId: 'local-owner', audienceId: 'private', routeId: 'conversation', chatId: chat.id, callId: args.callId}, sourceKey: args.callId, format: 'text', onDelivery: receipt => {delivery = receipt;}});
      return {content, delivery};
    }
    if (method === 'capabilityAck') {
      const view = await controls.client.executionView(chat.id); assert.ok(view.value.chat.messages.some(m => m.runtimeDelivery?.id === args.id));
      acknowledgements.push(args.id); await controls.ackDelivery(args); return {};
    }
    throw Error('Unexpected worker broker method ' + method);
  };
  const bridge = new ExecutionBridge({controls, store, host});
  const outcome = await bridge.run(chat.id, {signal: new AbortController().signal, chatRequest: {text: 'What is the maintenance window?', action: 'send', trackTask: false}});
  assert.notEqual(outcome.runtimePid, process.pid); assert.deepEqual(requests.map(r => r.name), ['cap_memory_search', 'cap_web_research', 'cap_web_research']);
  assert.equal(new Set(requests.map(r => r.turnId)).size, 1); assert.equal(acknowledgements.length, 3);
  const answer = chat.messages.at(-1); assert.equal(answer.grounding.confidence, 'sourced'); assert.match(answer.content, /Basis: Web/);
  assert.equal(answer.grounding.checks.filter(c => c.kind === 'conversation').length, 2);
  await controls.close();
  const reopened = new Store(root).state.chats.find(c => c.id === chat.id);
  assert.deepEqual(reopened.messages.at(-1).grounding, answer.grounding);
  assert.equal(fs.readFileSync(path.join(root, 'runtime/runtime.sqlite')).includes(Buffer.from('maintenance window was 15 minutes')), false);
});
