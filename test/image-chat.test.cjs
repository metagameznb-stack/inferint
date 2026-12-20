'use strict';
// Issue 3 phase 1: chat-native image analysis helpers (app.js slice tests).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const { parseHTML } = require('linkedom');

function harness() {
  const source = fs.readFileSync('src/renderer/app.js', 'utf8');
  const start = source.indexOf('function imageDraftPrompt(');
  const end = source.indexOf("$('composer').onsubmit=");
  assert.ok(start > 0 && end > start, 'image helper slice located');
  const { document } = parseHTML('<html><body><div id="notice" hidden></div><aside id="vision-activation" hidden></aside></body></html>');
  const calls = [], notices = [], views = [];
  const context = {
    document,
    $: (id) => document.getElementById(id),
    el: (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; },
    notice: (m) => { notices.push(m); const n = document.getElementById('notice'); if (n) { n.textContent = m; n.hidden = !m; } },
    action: async (name, p) => { calls.push({ name, p }); if (name === 'bootstrap') return {}; return {}; },
    setView: (v) => views.push(v),
    state: {},
    render: () => {},
  };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end), context);
  return { context, calls, notices, views, document };
}

test('image-only sends use a descriptive prompt; OCR mode extracts text instead', () => {
  const h = harness();
  assert.match(h.context.imageDraftPrompt('describe'), /Describe this image in detail/);
  assert.match(h.context.imageDraftPrompt('describe'), /transcribe it/i);
  assert.match(h.context.imageDraftPrompt('ocr'), /Extract all text from this image verbatim/);
  assert.match(h.context.imageDraftPrompt(undefined), /Describe/);
});

test('vision blockage detection separates availability failures from unrelated send errors', () => {
  const h = harness();
  for (const m of [
    'Vision is unavailable',
    'Local vision assets have not been staged',
    'No qualified CPU vision profile is available; select and qualify one explicitly',
    'Gemma 4 E2B is not staged. Set up the local Gemma assets to use the secondary model.',
    'Resident image support is unknown.',
    'The resident model is sleeping.',
  ]) assert.equal(h.context.isVisionBlockage(m), true, m);
  for (const m of [
    'Connect a model server first.',
    'Finish or stop the current operation',
    'Queued input currently supports text only',
    '',
    undefined,
  ]) assert.equal(h.context.isVisionBlockage(m), false, String(m));
});

test('activation card explains why, offers a one-click enable toggle and keeps the draft ready', async () => {
  const h = harness();
  h.context.showVisionActivation('Vision is unavailable');
  const box = h.document.getElementById('vision-activation');
  assert.equal(box.hidden, false);
  assert.match(box.textContent, /Vision is not ready for this image/);
  assert.match(box.textContent, /Vision is unavailable/);
  assert.match(box.textContent, /How to enable/);
  assert.match(box.textContent, /resident model with image input/i);
  const buttons = [...box.querySelectorAll('button')];
  assert.deepEqual(buttons.map((b) => b.textContent), ['Enable local vision', 'Open image settings', 'Dismiss']);
  await buttons[0].onclick();
  assert.deepEqual(h.calls.map((c) => c.name), ['vision-enable', 'bootstrap']);
  assert.equal(h.calls[0].p, true);
  assert.equal(box.hidden, true);
  assert.match(h.notices.at(-1), /Press Send again/);
});

test('activation card open-settings and dismiss stay in the app without navigating away from the draft', () => {
  const h = harness();
  h.context.showVisionActivation('Local vision assets have not been staged');
  const box = h.document.getElementById('vision-activation');
  const buttons = [...box.querySelectorAll('button')];
  buttons[1].onclick();
  assert.equal(box.hidden, true);
  assert.deepEqual(h.views, ['vision']);
  h.context.showVisionActivation('some reason');
  assert.equal(box.hidden, false);
  buttons[2].onclick();
  assert.equal(box.hidden, true);
});