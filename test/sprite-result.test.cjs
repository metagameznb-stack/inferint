'use strict';
// UA-I01 stage 2.4: inline chat image cards. Pure descriptor logic plus DOM
// rendering against linkedom, following the web-references test pattern.
const test = require('node:test'), assert = require('node:assert/strict');
const { parseHTML } = require('linkedom');
const sr = require('../src/renderer/sprite-result.js');
const makeDoc = () => parseHTML('<!doctype html><html><body></body></html>').document;
const tick = () => new Promise((r) => setTimeout(r, 0));

test('isToolMessage only matches cap_image_generate tool results', () => {
  assert.equal(sr.isToolMessage({ role: 'tool', toolName: 'cap_image_generate' }), true);
  assert.equal(sr.isToolMessage({ role: 'tool', toolName: 'cap_web_search' }), false);
  assert.equal(sr.isToolMessage({ role: 'assistant', toolName: 'cap_image_generate' }), false);
  assert.equal(sr.isToolMessage(null), false);
});

test('summarize classifies ok, error and empty results', () => {
  const ok = { role: 'tool', toolName: 'cap_image_generate', content: JSON.stringify({ ok: true, artifactId: 'a1', name: 'Bot.png', width: 1024, height: 768, message: 'saved' }) };
  const s = sr.summarize(ok);
  assert.equal(s.kind, 'image');
  assert.equal(s.artifactId, 'a1');
  assert.equal(s.name, 'Bot.png');
  assert.equal(s.width, 1024);

  const err = { role: 'tool', toolName: 'cap_image_generate', content: JSON.stringify({ error: 'No avatar reference image is set.' }) };
  assert.equal(sr.summarize(err).kind, 'error');
  assert.match(sr.summarize(err).message, /reference/i);

  const empty = { role: 'tool', toolName: 'cap_image_generate', content: 'not json' };
  assert.equal(sr.summarize(empty).kind, 'note');
});

test('card renders the image inline from registry bytes', async () => {
  const doc = makeDoc();
  const calls = [];
  const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const m = { id: 'm1', role: 'tool', toolName: 'cap_image_generate', content: JSON.stringify({ ok: true, artifactId: crypto.randomUUID(), name: 'Bot.png', width: 1024, height: 768, message: 'saved' }) };
  const n = sr.card(m, {
    doc,
    call: async (name, p) => { calls.push([name, p]); return { mime: 'image/png', bytes }; },
    notice: () => {},
  });
  assert.ok(n);
  assert.match(n.querySelector('.role').textContent, /GENERATED IMAGE/);
  const img = n.querySelector('img');
  assert.ok(img);
  assert.equal(img.alt, 'Bot.png');
  await tick();
  assert.match(img.src, /^data:image\/png;base64,/);
  assert.deepEqual(calls[0], ['artifact-bytes', { id: m.content ? JSON.parse(m.content).artifactId : '' }]);
  assert.match(n.textContent, /1024×768/);
  assert.match(n.textContent, /Bot\.png/);
});

test('card shows an honest error when bytes cannot be fetched', async () => {
  const doc = makeDoc();
  const m = { id: 'm2', role: 'tool', toolName: 'cap_image_generate', content: JSON.stringify({ ok: true, artifactId: crypto.randomUUID(), name: 'Gone.png' }) };
  const n = sr.card(m, {
    doc,
    call: async () => { throw Error('Artifact not found'); },
    notice: () => {},
  });
  await tick();
  assert.match(n.textContent, /Image could not be loaded: Artifact not found/);
  assert.equal(n.querySelector('img'), null);
});

test('error results render the provider refusal, never an image', () => {
  const doc = makeDoc();
  const m = { id: 'm3', role: 'tool', toolName: 'cap_image_generate', content: JSON.stringify({ error: 'No image generation backend is available' }) };
  const n = sr.card(m, { doc, call: async () => ({}), notice: () => {} });
  assert.equal(n.querySelector('img'), null);
  assert.match(n.textContent, /No image generation backend is available/);
});
test('a chat redraw during a pending read shares the eventual image', async () => {
  const doc = makeDoc();
  const m = { id: 'redraw', content: JSON.stringify({ artifactId: crypto.randomUUID() }) };
  let reads = 0;
  const pending = Promise.withResolvers();
  const call = () => { reads++; return pending.promise; };
  const first = sr.card(m, { doc, call });
  await tick();
  const second = sr.card(m, { doc, call });
  await tick();
  pending.resolve({ mime: 'image/png', bytes: [1] });
  await tick();
  assert.equal(reads, 1);
  for (const card of [first, second]) {
    assert.ok(card.classList.contains('sprite-result'));
    assert.equal(card.querySelector('img').src, 'data:image/png;base64,AQ==');
  }
});

test('message history shows image cards while hiding internal calls and unrelated tool results', async () => {
  const doc = makeDoc();
  const container = doc.createElement('div');
  const list = require('../src/renderer/message-list.js')({
    container, welcome: doc.createElement('p'),
    build: m => sr.card(m, { doc, call: async () => ({ mime: 'image/png', bytes: [1] }) }),
  });
  const image = { id: 'image', role: 'tool', toolName: sr.IMAGE_TOOL,
    content: JSON.stringify({ artifactId: crypto.randomUUID() }) };
  list.render({ id: 'chat', messages: [
    { id: 'request', role: 'assistant', tool_calls: [{ id: 'call' }] },
    { ...image, id: 'internal', toolName: 'cap_image_generate_other' },
    image,
  ] });
  await tick();
  assert.equal(container.children.length, 1);
  assert.equal(container.firstElementChild.dataset.messageId, image.id);
  assert.equal(container.querySelector('.sprite-result img').src, 'data:image/png;base64,AQ==');
});
