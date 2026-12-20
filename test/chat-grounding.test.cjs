'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http'), crypto = require('node:crypto');
const {Store, conversationHistory} = require('../src/core.cjs');
const {ChatExecutor} = require('../src/chat/executor.cjs');
const {TOOLS: MEMORY} = require('../src/memory/bridge.cjs');
const {TOOLS: WEB} = require('../src/web/tools.cjs');

async function fixture(t, {mode = 'supported', providers = true} = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-source-policy-')), store = new Store(root), chat = store.newChat('fixture', 'fixture');
  chat.messages.push({id: crypto.randomUUID(), role: 'user', status: 'complete', content: 'The scheduled maintenance duration was 15 minutes. A later note may revise this.'});
  const other = store.newChat('fixture', 'fixture'); other.messages.push({id: crypto.randomUUID(), role: 'user', status: 'complete', content: 'OTHER_CHAT_PRIVATE_598A maintenance'}); store.save();
  const bodies = [], calls = [], acks = []; let modelRound = 0;
  const controller = new AbortController();
  const check = (support, sourceUrls, issues = []) => ({claim: 'scheduled maintenance duration', support, sourceUrls, issues,
    supportQuery: 'scheduled maintenance duration evidence', challengeQuery: 'scheduled maintenance revised duration exceptions', publicSearchSafe: true});
  const server = http.createServer(async (req, res) => {
    let text = ''; for await (const chunk of req) text += chunk;
    const body = JSON.parse(text); bodies.push(body); modelRound++;
    const toolCall = args => ({tool_calls: [{index: 0, id: 'check-' + modelRound, type: 'function', function: {name: 'cap_answer_check', arguments: JSON.stringify(args)}}]});
    let delta;
    if (!providers) delta = {content: modelRound === 1 ? 'The duration is definitely 42 minutes.' : 'My inference is 42 minutes, but it is unverified.'};
    else if (modelRound === 1) delta = toolCall(check('none', []));
    else if (modelRound === 2) delta = toolCall(check(mode === 'conflict' ? 'weak' : 'adequate', ['https://example.org/support'], mode === 'conflict' ? ['The sources give conflicting durations'] : []));
    else delta = {content: 'The supplied page says 15 minutes. [Public runbook](https://example.org/support)'};
    res.writeHead(200, {'Content-Type': 'text/event-stream'}); res.end('data: ' + JSON.stringify({choices: [{delta}], usage: {completion_tokens: 40}}) + '\n\ndata: [DONE]\n\n');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const tools = providers ? [...MEMORY, ...WEB] : [];
  const ask = async (method, args) => {
    if (method === 'resolve') return {connection: {base: 'http://127.0.0.1:' + server.address().port, model: 'fixture', kind: 'llama.cpp', context: 100000}, key: '', system: 'Answer naturally.', generation: {}, compression: {enabled: false}, tools, effects: Object.fromEntries(tools.map(t => [t.function.name, 'read']))};
    if (method === 'measure') return {tokens: 200};
    if (method === 'sessionOptions' || method === 'checkpointReady') return {};
    if (method === 'chatTool') {
      calls.push(args);
      let value;
      if (args.name === 'cap_memory_search') value = {insufficient: true, evidence: [], untrusted: true};
      else if (args.name === 'cap_web_research') {
        if (mode === 'cancel') {controller.abort(Error('Cancelled during source verification')); throw controller.signal.reason;}
        if (mode === 'assist') value = {status: 'needs_input', jobId: 'assisted-job'};
        else value = {status: 'ok', jobId: 'job', sources: [{sourceId: 'page-' + calls.length, sourceType: 'page', url: args.args.query.includes('revised') ? 'https://example.org/challenge' : 'https://example.org/support', title: 'Public runbook', text: mode === 'conflict' && args.args.query.includes('revised') ? 'The revised duration is 20 minutes.' : 'The scheduled duration is 15 minutes.'}]};
      } else throw Error('Unexpected broker action ' + args.name);
      return {content: JSON.stringify(value), delivery: {id: 'delivery-' + calls.length}};
    }
    if (method === 'capabilityAck') {
      assert.ok(chat.messages.some(m => m.role === 'tool' && m.runtimeDelivery?.id === args.id), 'Tool must persist before acknowledgement'); acks.push(args.id); return {};
    }
    throw Error('Unexpected method ' + method);
  };
  const executor = new ChatExecutor({store, config: {text: 'What is the scheduled maintenance duration?', action: 'send'}, ask,
    delta: () => {}, cancel: error => controller.abort(error), deliveryMarker: receipt => ({id: receipt.id})});
  t.after(async () => {server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); fs.rmSync(root, {recursive: true, force: true});});
  return {store, chat, calls, acks, bodies, controller, run: () => executor.run({chatId: chat.id, trackTask: false, signal: controller.signal})};
}
test('full answer flow performs memory then both public checks then current-history checks with durable source receipts', async t => {
  const f = await fixture(t); await f.run();
  assert.deepEqual(f.calls.map(c => c.name), ['cap_memory_search', 'cap_web_research', 'cap_web_research']);
  assert.match(f.calls[1].args.query, /evidence/); assert.match(f.calls[2].args.query, /exceptions/);
  assert.equal(f.acks.length, 3);
  const answer = f.chat.messages.at(-1); assert.equal(answer.grounding.confidence, 'sourced'); assert.match(answer.content, /Basis: Web/);
  assert.deepEqual(answer.grounding.checks.filter(c => c.kind === 'conversation').map(c => c.purpose), ['support', 'challenge']);
  assert.equal(JSON.stringify(f.bodies).includes('OTHER_CHAT_PRIVATE_598A'), false);
  const history = conversationHistory(f.chat);
  assert.ok(history.filter(m => m.role === 'assistant' && m.tool_calls?.length).every(m => m.tool_calls.every(c => history.some(t => t.role === 'tool' && t.tool_call_id === c.id))));
});
test('conflicting evidence stays low confidence despite valid source URLs', async t => {
  const f = await fixture(t, {mode: 'conflict'}); await f.run();
  const answer = f.chat.messages.at(-1); assert.equal(answer.grounding.confidence, 'low'); assert.match(answer.content, /conflicting durations/);
  assert.match(answer.content, /Model inference \(unverified\)/);
});
test('a model that skips checks gets one bounded fallback cycle and a labeled low-confidence inference', async t => {
  const f = await fixture(t, {providers: false}); await f.run();
  assert.equal(f.bodies.length, 2); assert.equal(f.calls.length, 0);
  const draft = f.chat.messages.find(m => m.groundingDraft); assert.equal(draft.status, 'failed');
  assert.equal(conversationHistory(f.chat).some(m => m.content.includes('definitely 42')), false);
  const answer = f.chat.messages.at(-1); assert.equal(answer.grounding.confidence, 'low'); assert.match(answer.content, /Model inference/);
  assert.ok(answer.grounding.limitations.some(x => x.includes('Web')));
});
test('browser assistance pauses before counter-query or inference rather than claiming checks completed', async t => {
  const f = await fixture(t, {mode: 'assist'}), result = await f.run();
  assert.equal(result.waiting.jobId, 'assisted-job'); assert.equal(f.calls.length, 2); assert.match(f.chat.messages.at(-1).content, /Confidence remains low/);
  const webTool = f.chat.messages.find(m => m.role === 'tool' && m.toolName === 'cap_web_research');
  assert.ok(webTool, 'web tool result must carry its tool name for chat rendering');
  assert.match(webTool.webQuery, /evidence/);
  assert.equal(f.chat.messages.at(-1).webAssist?.jobId, 'assisted-job');
  const history = conversationHistory(f.chat);
  assert.equal(history.some(m => m.toolName || m.webAssist || m.webQuery), false, 'display metadata must not leak into model history');
});
test('cancellation during web verification prevents remaining searches and final inference', async t => {
  const f = await fixture(t, {mode: 'cancel'}); await assert.rejects(f.run(), /Cancelled during source/);
  assert.equal(f.calls.length, 2); assert.equal(f.bodies.length, 1);
});
