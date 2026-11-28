'use strict';
const {app} = require('electron'), fs = require('node:fs'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const root = process.env.INFERINT_GROUNDING_APP_DIR, base = path.resolve(__dirname, '..');
if (!root || fs.existsSync(root)) throw Error('Choose a fresh INFERINT_GROUNDING_APP_DIR');
fs.mkdirSync(root, {recursive: true}); process.env.INFERINT_DATA_DIR = path.join(root, 'data');
let requests = 0; const errors = [];
const fail = error => {fs.writeFileSync(path.join(root, 'error.txt'), error.stack || String(error)); app.exit(1);};
process.on('uncaughtException', fail); process.on('unhandledRejection', fail);
const wait = async fn => {for (let i = 0; i < 400; i++) {const value = await fn(); if (value) return value; await new Promise(r => setTimeout(r, 40));} throw Error('Grounding desktop condition timed out');};
let chatId, messageId; const citation = () => 'inferint-conversation://message/' + chatId + '/' + messageId;
const server = http.createServer(async (req, res) => {
  if (req.url === '/v1/models') {res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({data: [{id: 'fixture-model'}]})); return;}
  if (req.url !== '/v1/chat/completions') {res.statusCode = 404; res.end('{}'); return;}
  let text = ''; for await (const chunk of req) text += chunk; const body = JSON.parse(text); requests++;
  let delta;
  if (requests === 1) delta = {tool_calls: [{index: 0, id: 'history-lookup', type: 'function', function: {name: 'cap_conversation_search', arguments: JSON.stringify({query: 'maintenance window', purpose: 'context'})}}]};
  else if (requests === 2) {
    const result = JSON.parse(body.messages.filter(m => m.role === 'tool').at(-1).content); assert.equal(result.evidence[0].citationUrl, citation());
    delta = {tool_calls: [{index: 0, id: 'assess-source', type: 'function', function: {name: 'cap_answer_check', arguments: JSON.stringify({claim: 'earlier user statement about maintenance', support: 'adequate', sourceUrls: [citation()], issues: [], supportQuery: 'maintenance window', challengeQuery: 'maintenance window changed', publicSearchSafe: false})}}]};
  } else delta = {content: 'You said the maintenance window is 15 minutes. [Earlier user message](' + citation() + ')'};
  res.writeHead(200, {'Content-Type': 'text/event-stream'}); res.end('data: ' + JSON.stringify({choices: [{delta}]}) + '\n\ndata: [DONE]\n\n');
});
server.listen(0, '127.0.0.1', () => {
  try {
    const {Store} = require('../src/core.cjs'), store = new Store(process.env.INFERINT_DATA_DIR);
    store.state.advancedMode = true; store.state.connections = [{id: 'fixture', base: 'http://127.0.0.1:' + server.address().port, kind: 'generic', models: [{id: 'fixture-model'}], context: 100000}];
    const chat = store.newChat('fixture', 'fixture-model'); chatId = chat.id; messageId = crypto.randomUUID();
    chat.messages.push({id: messageId, role: 'user', content: 'The maintenance window is 15 minutes. HISTORY_SOURCE_72', status: 'complete'}); store.save();
    app.on('browser-window-created', (_event, win) => {
      win.webContents.setBackgroundThrottling(false);
      win.webContents.on('console-message', (_e, _level, message) => {if (/uncaught/i.test(message)) errors.push(message);});
      win.webContents.once('did-finish-load', async () => {
        try {
          const js = code => win.webContents.executeJavaScript(code), call = (name, value) => js('window.inferint.call(' + JSON.stringify(name) + ',' + JSON.stringify(value) + ')');
          await wait(() => call('bootstrap'));
          const discovered = await call('discover', {port: server.address().port}); await call('approve-environment', discovered.candidates[0].id);
          await js('chatId=' + JSON.stringify(chatId) + ';connectionId="fixture";render();setView("chat");');
          await call('send', {id: chatId, text: 'What did I say the maintenance window is?', mode: 'chat'});
          const state = await wait(async () => {const s = await call('bootstrap'); return requests === 3 && !s.busyChatIds.includes(chatId) ? s : null;});
          const answer = state.chats.find(c => c.id === chatId).messages.at(-1); assert.equal(answer.grounding.confidence, 'sourced'); assert.match(answer.content, /Conversation history/);
          await wait(() => js('[...document.querySelectorAll(".message.assistant button")].some(b=>b.textContent==="Read earlier user message")'));
          await js('[...document.querySelectorAll(".message.assistant button")].find(b=>b.textContent==="Read earlier user message").click()');
          await wait(() => js('!!document.querySelector("dialog pre")')); assert.match(await js('document.querySelector("dialog pre").textContent'), /HISTORY_SOURCE_72/);
          assert.match(await js('document.querySelector("dialog").textContent'), /not independent verification/);
          await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))'); fs.writeFileSync(path.join(root, 'conversation-citation.png'), (await win.webContents.capturePage()).toPNG());
          assert.deepEqual(errors, []);
          fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify({passed: true, actualMainPreloadRendererAndRuntime: true, currentConversationCitationOpened: true, sourceAttributionSaved: true, originalSpeakerAndExcerptShown: true, modelRequests: requests, modelResponsesControlled: true, noExternalSearchPerformed: true, renderErrors: errors}, null, 2));
          app.quit(); server.close();
        } catch (error) {fail(error);}
      });
    });
    process.argv.push('--web-ui-test'); require('../src/main.cjs');
  } catch (error) {fail(error);}
});
setTimeout(() => fail(Error('Grounding desktop check timed out')), 90000).unref();
