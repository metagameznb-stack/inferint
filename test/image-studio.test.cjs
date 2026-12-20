'use strict';
// Image studio renderer tests: mode toggle, generator card, generation call
// shape, prefill handoff and status events (Issue 3 phase 2).
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const { parseHTML } = require('linkedom');

function fixture() {
  const { document, window } = parseHTML('<html><body><div id="image-studio-panel"></div></body></html>');
  const calls = [], notices = [];
  const status = { settings: {}, avatars: [], warning: null, generator: null, job: null, builtins: [{ id: 'starter-1', name: 'Starter One' }], handoff: null, reference: null };
  const opts = { localGenerator: { status: 'missing', reason: 'Local generation assets are not staged.' }, generationChoices: [{ id: 'klein', label: 'Klein local' }], generationWarning: null, customGeneratorConfigured: false };
  const context = {
    document, window,
    call: async (name, p) => {
      calls.push({ name, p });
      if (name === 'sprite-status') return status;
      if (name === 'sprite-generation-options') return opts;
      if (name === 'sprite-generation-plan') return { summary: 'Plan: reference plus style becomes a sheet.' };
      if (name === 'sprite-reference-preview') return { imageData: 'data:image/png;base64,AA' };
      return {};
    },
    notice: (m) => notices.push(m),
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(require.resolve('../src/renderer/image-studio.js'), 'utf8'), context);
  const studio = window.InferintImageStudio;
  studio.init({ call: context.call, notice: context.notice });
  return { document, window, studio, calls, notices, status, opts };
}
const byText = (doc, tag, text) => [...doc.querySelectorAll(tag)].find((b) => b.textContent === text);

test('the studio renders generator status, backend choices and the plan without a configured model', async () => {
  const f = fixture();
  await f.studio.refresh();
  const panel = f.document.getElementById('image-studio-panel');
  assert.match(panel.textContent, /Generation workflow/);
  assert.match(panel.textContent, /No generation backend is configured yet/);
  assert.match(panel.textContent, /Local generation assets are not staged/);
  const select = f.document.getElementById('studio-backend');
  assert.ok(select, 'backend select present');
  assert.equal(select.value, 'klein');
  await new Promise((r) => setTimeout(r, 0));
  assert.match(f.document.getElementById('studio-plan').textContent, /reference plus style/);
  assert.ok(f.calls.some((c) => c.name === 'sprite-generation-plan' && c.p.backend === 'klein'));
  assert.ok(byText(f.document, 'button', 'Prepare optional local generator…'));
});

test('the mode toggle switches between image creation and the avatar creation workflow', async () => {
  const f = fixture();
  await f.studio.refresh();
  assert.ok(f.document.getElementById('studio-prompt'), 'image mode shows the prompt');
  assert.equal(byText(f.document, 'button', 'Starter One'), undefined);
  await byText(f.document, 'button', 'Avatar creation').onclick();
  assert.equal(f.studio.mode(), 'avatar');
  assert.ok(byText(f.document, 'button', 'Starter One'), 'avatar mode shows starters');
  assert.ok(byText(f.document, 'button', 'Import avatar sheet…'));
  assert.equal(f.document.getElementById('studio-prompt'), null);
  await byText(f.document, 'button', 'Image creation').onclick();
  assert.equal(f.studio.mode(), 'image');
  assert.ok(f.document.getElementById('studio-prompt'));
});

test('generate sends the prompt as style hints with the selected backend and cancel is available', async () => {
  const f = fixture();
  await f.studio.refresh();
  const prompt = f.document.getElementById('studio-prompt');
  prompt.value = 'a cat wizard in watercolor';
  prompt.dispatchEvent(new f.window.Event('input'));
  await byText(f.document, 'button', 'Generate image').onclick();
  const call = f.calls.find((c) => c.name === 'sprite-generate');
  assert.ok(call, 'sprite-generate invoked');
  assert.equal(call.p.style, 'a cat wizard in watercolor');
  assert.equal(call.p.backend, 'klein');
  assert.ok(byText(f.document, 'button', 'Cancel'));
  await byText(f.document, 'button', 'Cancel').onclick();
  assert.ok(f.calls.some((c) => c.name === 'sprite-cancel'));
});

test('prefill from chat switches to image mode and carries the requested subject', async () => {
  const f = fixture();
  await f.studio.refresh();
  f.studio.prefill('generate an image of a lighthouse at dawn');
  assert.equal(f.studio.mode(), 'image');
  assert.equal(f.document.getElementById('studio-prompt').value, 'generate an image of a lighthouse at dawn');
});

test('sprite status events refresh the job phase and library previews', async () => {
  const f = fixture();
  await f.studio.refresh();
  f.status.job = { id: 'job-1', phase: 'synthesizing' };
  f.status.avatars = [{ id: 'a1', name: 'First sheet', imageData: 'data:image/png;base64,AA' }];
  f.studio.event({ type: 'status', status: f.status });
  const panel = f.document.getElementById('image-studio-panel');
  assert.match(panel.textContent, /synthesizing/);
  assert.match(panel.textContent, /First sheet/);
  const img = panel.querySelector('img.studio-preview');
  assert.ok(img, 'avatar preview rendered');
  assert.equal(img.getAttribute('src'), 'data:image/png;base64,AA');
});