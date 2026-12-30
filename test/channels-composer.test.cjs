'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('channel prompts carry only their own origin and never activate desktop visuals', async () => {
  const source = fs.readFileSync(require.resolve('../src/main.cjs'), 'utf8');
  const fn = source.slice(source.indexOf('async function submitPrompt('), source.indexOf('function ensureComposerVisual('));
  const chat = { id: 'chat', messages: [], composeVisual: { kind: 'camera' } };
  const calls = [];
  let captures = 0;
  const submit = vm.runInNewContext(fn + '\nsubmitPrompt', {
    automations: null, ensureRecovery: async () => {}, store: { state: { chats: [chat] } },
    resolveModePin: (_, mode) => mode, require: () => ({ startupIntent: () => false }),
    ensureComposerVisual: () => { captures++; return null; },
    promptRouter: { stage: () => ({ kind: 'chat' }) },
    sendChat: async (id, text, options) => calls.push(options),
  });
  const origin = {};
  const input = { id: chat.id, text: 'hello' };
  await submit(input, { channelOrigin: origin });
  assert.equal(captures, 0);
  assert.equal(calls[0].channelOrigin, origin);
  await submit(input);
  assert.equal(captures, 1);
  assert.equal(calls[1].channelOrigin, undefined);
  chat.composeAttachments = ['private-draft'];
  await assert.rejects(submit(input, { channelOrigin: origin }), /Attachments changed/);
  assert.equal(calls.length, 2);
  assert.equal(captures, 1);
});
