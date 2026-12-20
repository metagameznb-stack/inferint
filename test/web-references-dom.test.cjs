'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const { parseHTML } = require('linkedom');
const refs = require('../src/renderer/web-references.js');
const makeDoc = () => parseHTML('<!doctype html><html><body></body></html>').document;

test('card renders search references as links that open the validated URL', async () => {
  const doc = makeDoc(), opened = [];
  const m = { id: 'm1', role: 'tool', toolName: 'cap_web_search', webQuery: 'rust release', content: JSON.stringify({ status: 'ok', jobId: 'j1', results: [{ id: 'r1', url: 'https://example.org/a', title: 'A page' }, { id: 'r2', url: 'https://example.org/b', title: 'B' }] }) };
  const n = refs.card(m, { doc, call: async (name, p) => { opened.push([name, p.url]); }, notice: () => {} });
  assert.ok(n);
  assert.match(n.querySelector('.role').textContent, /WEB SEARCH · rust release/);
  const buttons = [...n.querySelectorAll('button')].map(b => b.textContent);
  assert.deepEqual(buttons.slice(0, 2), ['A page', 'B']);
  await n.querySelectorAll('button')[0].onclick();
  assert.deepEqual(opened, [['web-open-url', 'https://example.org/a']]);
  assert.match(n.textContent, /https:\/\/example\.org\/a/);
});

test('card shows the in-chat assistance handoff with reason and URL', () => {
  const doc = makeDoc();
  const m = { id: 'm2', role: 'tool', toolName: 'cap_web_search', content: JSON.stringify({ status: 'needs_input', jobId: 'j2', handoffId: 'h2', reason: 'challenge_required', url: 'https://example.org/x', message: 'Verify' }) };
  const n = refs.card(m, { doc, call: async () => {}, notice: () => {}, assist: () => {} });
  assert.equal(n.querySelector('.web-handoff strong').textContent, 'challenge required');
  assert.match(n.querySelector('.web-handoff p').textContent, /example\.org\/x/);
  assert.ok([...n.querySelectorAll('button')].some(b => b.textContent === 'Assist research'));
});

test('assist popup offers open-page, paste form and resume inside the chat', async () => {
  const doc = makeDoc(), calls = [];
  const job = { id: 'j3', sequence: 9, resumeReady: true, pending: [{ id: 'h3', url: 'https://example.org/y', reason: 'login_required' }] };
  const call = async (name, p) => { calls.push([name, p]); if (name === 'web-details') return job; if (name === 'web-share') return { status: 'ok', message: 'saved' }; if (name === 'web-resume') return { chatId: 'c1' }; return {}; };
  await refs.assist({ call, chatId: 'c1', jobId: 'j3', handoffId: 'h3', doc, refresh: async () => {}, notice: () => {}, openPanel: () => {}, onResumed: async () => {} });
  const dialog = doc.querySelector('dialog');
  assert.ok(dialog);
  const labels = [...dialog.querySelectorAll('button')].map(b => b.textContent);
  assert.ok(labels.includes('Open page in my browser'), JSON.stringify(labels));
  assert.ok(labels.includes('Share page text'));
  assert.ok(labels.includes('Resume research'));
  assert.ok(labels.includes('Open Web research page'));
  assert.equal(dialog.querySelector('.web-handoff strong').textContent, 'login required');
  assert.match(dialog.querySelector('.web-handoff p').textContent, /example\.org\/y/);
  const resume = [...dialog.querySelectorAll('button')].find(b => b.textContent === 'Resume research');
  await resume.onclick();
  assert.ok(calls.some(c => c[0] === 'web-resume' && c[1].expectedSequence === 9));
});

test('citations linkify markdown web links without flattening other citation buttons', async () => {
  const doc = makeDoc(), opened = [];
  const article = doc.createElement('article'); article.className = 'message assistant';
  const content = doc.createElement('div'); content.className = 'content';
  content.textContent = 'Answer text. Sources consulted: [Runbook](https://example.org/r) · [Guide](https://example.org/g)';
  article.append(content); doc.body.append(article);
  refs.citations(article, { call: async (name, p) => { opened.push(p.url); } });
  const buttons = [...content.querySelectorAll('button')];
  assert.deepEqual(buttons.map(b => b.textContent), ['Runbook', 'Guide']);
  await buttons[0].onclick();
  assert.deepEqual(opened, ['https://example.org/r']);
  assert.match(content.textContent, /Answer text\./);
  refs.citations(article, { call: async () => {} });
  assert.equal(content.querySelectorAll('button').length, 2);
});