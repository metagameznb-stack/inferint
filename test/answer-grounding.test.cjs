'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const fs = require('node:fs'), vm = require('node:vm');
const {AnswerGrounding, safePublicQuery, citations, needsEvidence} = require('../src/chat/grounding.cjs');
const {parseHTML} = require('linkedom');
const offered = name => ({type: 'function', function: {name}});
const url = 'inferint-memory://source/selected/source?offset=0';
function fixture(question = 'What is the maintenance window?') {
  const chat = {id: crypto.randomUUID(), messages: [
    {id: crypto.randomUUID(), role: 'user', content: 'The maintenance window is 15 minutes.', status: 'complete'},
    {id: crypto.randomUUID(), role: 'assistant', content: 'The maintenance window is 30 minutes.', status: 'complete'}]};
  return {chat, g: new AnswerGrounding(chat, question)};
}
function check(overrides = {}) {return {claim: 'maintenance window duration', support: 'weak', sourceUrls: [], issues: [], supportQuery: 'maintenance window duration', challengeQuery: 'maintenance window corrections exceptions', publicSearchSafe: true, ...overrides};}
function memory(g, evidence = [{citationUrl: url, title: 'Runbook', text: 'Maintenance lasts 15 minutes.', sha256: 'hash'}]) {g.observe('cap_memory_search', {}, JSON.stringify({evidence, insufficient: !evidence.length}));}

test('conversation lookup excludes other chats, current turns, draft answers and summaries', () => {
  const {chat, g} = fixture();
  chat.messages.push({id: crypto.randomUUID(), role: 'assistant', status: 'complete', content: 'CURRENT_ANSWER_SENTINEL maintenance'});
  const result = g.historySearch({query: 'maintenance window', purpose: 'challenge'});
  assert.equal(result.evidence.length, 2); assert.equal(JSON.stringify(result).includes('CURRENT_ANSWER_SENTINEL'), false);
  assert.ok(result.evidence.every(e => e.citationUrl.startsWith('inferint-conversation://message/' + chat.id + '/')));
  assert.throws(() => g.historySearch({query: 'maintenance', purpose: 'support', chatId: 'other'}));
});
test('weak memory support triggers bounded supporting and challenging checks in fallback order', () => {
  const {g} = fixture(); g.check(check()); const tools = [offered('cap_memory_search'), offered('cap_web_research')];
  const actions = [];
  for (let i = 0; i < 8; i++) {
    const action = g.next(tools); if (!action) break; actions.push([action.name, action.purpose]);
    if (action.name === 'cap_memory_search') memory(g, []);
    else if (action.name === 'cap_conversation_search') g.historySearch(action.args);
    else g.observe(action.name, action.args, JSON.stringify({status: 'ok', sources: []}), action.purpose);
  }
  assert.deepEqual(actions, [['cap_memory_search', 'context'], ['cap_web_research', 'support'], ['cap_web_research', 'challenge'], ['cap_conversation_search', 'support'], ['cap_conversation_search', 'challenge']]);
  assert.equal(g.next(tools), null);
});
test('disabled web checks fall through to current history without enabling a provider', () => {
  const {g} = fixture(); g.check(check()); memory(g, []);
  const support = g.next([]); assert.equal(support.name, 'cap_conversation_search'); g.historySearch(support.args);
  const challenge = g.next([]); g.historySearch(challenge.args); assert.equal(g.next([]), null);
  const final = g.finish('The answer is not established.'); assert.equal(final.confidence, 'low');
  assert.ok(final.limitations.some(x => x.includes('Web support check unavailable'))); assert.match(final.footer, /Model inference/);
});
test('automatic public queries block credentials and personal details while allowing general concepts', () => {
  for (const query of ['our production password', 'password=hunter2', 'email a.person@example.org', 'server 192.168.1.42', 'Bearer ABCDEFGHIJKLMN', 'api_key=xxx']) assert.equal(safePublicQuery(query), false);
  assert.equal(safePublicQuery('What is a password manager?'), true);
  const {g} = fixture(); memory(g, []); g.check(check({supportQuery: 'our production password', publicSearchSafe: true}));
  const next = g.next([offered('cap_web_research')]); assert.equal(next.purpose, 'challenge'); assert.notEqual(next.args.query, 'our production password');
});
test('search previews and previous assistant assertions cannot upgrade themselves to sourced answers', () => {
  const {g} = fixture(); g.observe('cap_web_search', {}, JSON.stringify({results: [{url: 'https://example.org', text: '15 minutes'}]}));
  g.check(check({support: 'adequate', sourceUrls: ['https://example.org']})); assert.equal(g.finish('[Source](https://example.org)').confidence, 'low');
  const evidence = g.historySearch({query: '30 minutes', purpose: 'support'}).evidence;
  const assistant = evidence.find(e => e.speaker === 'assistant');
  g.check(check({support: 'adequate', sourceUrls: [assistant.citationUrl]}));
  assert.equal(g.finish('[Earlier answer](' + assistant.citationUrl + ')').confidence, 'low');
});
test('actual page reads, citations and a completed assessment are distinct from independent truth verification', () => {
  const {g} = fixture();
  g.observe('cap_web_open', {}, JSON.stringify({status: 'ok', sourceId: 'read-page', sourceType: 'page', title: 'Runbook', url: 'https://example.org/runbook', text: '15 minutes', anchors: [{id: 'c0'}]}));
  g.check(check({support: 'adequate', sourceUrls: ['https://example.org/runbook#c0']}));
  const final = g.finish('15 minutes. [Runbook](https://example.org/runbook#c0)');
  assert.equal(final.confidence, 'sourced'); assert.equal(final.semanticSupportIndependentlyVerified, false); assert.match(final.footer, /Web/);
});
test('missing claim citations, unresolved conflicts and invented source offsets remain low confidence', () => {
  const {g} = fixture(); memory(g); g.check(check({support: 'adequate', sourceUrls: [url]}));
  assert.equal(g.finish('15 minutes.').confidence, 'low');
  g.check(check({support: 'adequate', sourceUrls: [url], issues: ['Two revisions disagree']}));
  assert.equal(g.finish('[Runbook](' + url + ')').confidence, 'low');
  g.check(check({support: 'adequate', sourceUrls: [url.replace('offset=0', 'offset=999')]}));
  assert.equal(g.finish('[Runbook](' + url + ')').confidence, 'low');
});
test('correctly sourced memory does not require automatic web research', () => {
  const {g} = fixture(); memory(g); g.check(check({support: 'adequate', sourceUrls: [url]}));
  assert.equal(g.next([offered('cap_web_research')]), null);
  assert.equal(g.finish('15 minutes. [Runbook](' + url + ')').confidence, 'sourced');
});
test('a changed assessment cannot inherit verification from another claim', () => {
  const {g} = fixture(); memory(g); g.check(check({support: 'adequate', sourceUrls: [url]}));
  g.check(check({claim: 'some other claim', support: 'adequate', sourceUrls: [url]}));
  assert.equal(g.finish('[Runbook](' + url + ')').confidence, 'low');
});
test('citation syntax distinguishes Markdown delimiters from actual href or offset changes', () => {
  assert.equal(citations('`' + url + '`')[0].url, url);
  assert.equal(citations('[source](' + url + '`)')[0].url, url + '`');
  const nested = 'https://example.org/Policy_(version_2)';
  assert.equal(citations('[Policy](' + nested + ')')[0].url, nested);
  assert.equal(citations('See (' + nested + ').')[0].url, nested);
  assert.equal(citations('[Policy](<'+ nested + '> "title")')[0].url, nested);
});
test('casual conversation does not start automatic factual research', () => {
  for (const q of ['Hello', 'Thanks', 'How are you?', 'Write a poem']) assert.equal(needsEvidence(q), false);
  assert.equal(needsEvidence('What is the maintenance window?'), true);
});
test('continuation resumes the factual question while casual replies do not reopen old research', () => {
  const {chat} = fixture(); const question = 'What is the revised maintenance duration?';
  chat.messages.push({id: crypto.randomUUID(), role: 'user', content: question, status: 'complete'},
    {id: crypto.randomUUID(), role: 'assistant', content: '', tool_calls: [{function: {name: 'cap_web_research'}}], status: 'complete'});
  const resumed = new AnswerGrounding(chat, 'Continue'); assert.equal(resumed.active, true); assert.equal(resumed.question, question);
  chat.messages.push({id: crypto.randomUUID(), role: 'user', content: 'Continue', groundingQuestion: question, status: 'complete'});
  assert.equal(new AnswerGrounding(chat, 'Continue').question, question);
  const casual = new AnswerGrounding(chat, 'Thanks'); assert.equal(casual.active, false);
});
test('conversation citation viewer uses scoped recorded excerpts and preserves memory controls', () => {
  const {chat, g} = fixture(); const hit = g.historySearch({query: '15 minutes', purpose: 'support'}).evidence[0];
  const source = g.sources.get(hit.citationUrl), message = {id: crypto.randomUUID(), grounding: {sources: [source]}}; chat.messages.push(message);
  const {window, document} = parseHTML('<html><body><main><article class="message"><div class="content"></div></article></main></body></html>');
  const article = document.querySelector('article'); article.dataset.messageId = message.id;
  const content = article.querySelector('.content'), old = document.createElement('button'); old.textContent = 'Read saved source'; content.append(old, document.createTextNode(hit.citationUrl));
  vm.runInNewContext(fs.readFileSync(require.resolve('../src/renderer/conversation-citations.js'), 'utf8'), {window, document});
  window.InferintConversationCitations.citations(document.querySelector('main'), {chat});
  assert.equal(content.querySelectorAll('button').length, 2); assert.equal(content.firstChild, old);
  content.querySelectorAll('button')[1].onclick(); assert.match(document.querySelector('dialog').textContent, /15 minutes/);
  assert.match(document.querySelector('dialog').textContent, /not independent verification/);
});

test('standalone arithmetic needs no lookup while factual qualifiers retain source checks',()=>{
  for(const prompt of ['What is 21 / 3?', 'How much is ten minus six?', "What's 0.5 × 12? Show your work."]) assert.equal(needsEvidence(prompt),false);
  for(const prompt of ['What is 21 / 3 in current exchange rates?', 'What is ten minus six? Cite sources.', 'What is the price of two plus one tickets?'])assert.equal(needsEvidence(prompt),true);
});
