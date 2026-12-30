'use strict';
// Regression tests for the 2026-12-29 IPC hardening review (medium findings 1-3).
// 1. validateProfile persists only explicitly validated fields (no raw ...p
//    spread) and validates a renderer-supplied cwd as an existing absolute path.
// 2. Chat attachment handlers refuse to run while a generation owns the chat
//    and never delete a controller another code path installed meanwhile.
// 3. capability-test bounds renderer-supplied args (serializable, size-limited)
//    before they reach the capability bridge.
// Same vm source-slice pattern as sprite-chat-tool.test.cjs: run the real
// handler code without booting Electron.
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto'), vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../src/main.cjs'), 'utf8');
const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// --- Finding 1: validateProfile field whitelist + cwd validation -----------
function profileContext(store) {
  return {
    store,
    path,
    fs,
    core: {normalizeBase: (b) => b},
    crypto,
    process: {platform: process.platform},
    require: (p) => {
      if (p === './native-settings-mappings.cjs') return {validateEnvironment: (kind, env) => env};
      if (p === './runner-adapters.cjs') return {settings: () => ({}), get: () => { throw Error('no adapter'); }};
      if (p === './deployment/registry.cjs') return {get: () => { throw Error('no deployment'); }};
      throw Error('unexpected require: ' + p);
    },
  };
}
const validateProfile = vm.runInNewContext(
  section('function validateProfile', '// 7. Own only the process trees') + '\nvalidateProfile;',
  profileContext({state: {profiles: [], connections: [], deployment: null}}),
);

test('validateProfile persists only whitelisted fields and validates cwd', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-profile-'));
  t.after(() => fs.rmSync(tmp, {recursive: true, force: true}));
  const store = {state: {profiles: [], connections: [], deployment: null}};
  const validate = vm.runInNewContext(
    section('function validateProfile', '// 7. Own only the process trees') + '\nvalidateProfile;',
    profileContext(store),
  );
  const base = {name: 'runner', command: process.execPath, args: [], base: 'http://127.0.0.1:9/v1', runnerKind: 'auto'};
  // Unvalidated renderer keys never reach the stored profile.
  const result = validate({...base, _attempts: 99, desiredRunning: true, evil: '<b>x</b>'});
  assert.equal(result._attempts, undefined, 'unvalidated _attempts dropped');
  assert.equal(result.desiredRunning, undefined, 'renderer-supplied desiredRunning dropped');
  assert.equal(result.evil, undefined, 'unknown keys dropped');
  assert.equal(result.command, process.execPath);
  assert.equal(result.name, 'runner');
  assert.ok(result.id, 'profile id assigned');
  // cwd must be an existing absolute directory.
  assert.throws(() => validate({...base, cwd: '/nonexistent-xyz-999'}), /working directory/i);
  assert.throws(() => validate({...base, cwd: 'relative/dir'}), /working directory/i);
  assert.equal(validate({...base, cwd: tmp}).cwd, tmp, 'valid cwd persisted');
  // An existing profile keeps its host-owned cwd/desiredRunning when omitted.
  store.state.profiles = [{id: 'p1', cwd: tmp, desiredRunning: true, runnerKind: 'vllm'}];
  const kept = validate({id: 'p1', name: 'runner', command: process.execPath, args: [], base: 'http://127.0.0.1:9/v1'});
  assert.equal(kept.cwd, tmp, 'existing cwd preserved');
  assert.equal(kept.desiredRunning, true, 'host-owned desiredRunning preserved');
  assert.equal(kept.runnerKind, 'vllm', 'existing runnerKind preserved');
});

// --- Finding 2: attachment busy guards + identity-checked deletes ----------
function attachmentHandlers() {
  const handlers = {};
  const controllers = new Map();
  const owned = new Set();
  const pushes = [];
  const state = {pendingResolve: null, chatId: 'chat-1'};
  const ctx = {
    handle: (name, fn) => { handlers[name] = fn; },
    controllers,
    executionBridge: {owns: (id) => owned.has(id)},
    chatAttachments: {
      editable: () => {},
      record: () => ({kind: 'pdf'}),
      addFile: () => new Promise((resolve) => { state.pendingResolve = () => resolve({attached: true}); }),
      preview: () => new Promise((resolve) => { state.pendingResolve = () => resolve({previewed: true}); }),
    },
    dialog: {showOpenDialog: async () => ({canceled: false, filePaths: ['/tmp/whatever.pdf']})},
    win: {},
    fs,
    path,
    emit: () => {},
    push: (...a) => pushes.push(a),
    AbortController,
  };
  vm.runInNewContext([
    section("handle('chat-attachment-add',", "handle('chat-attachment-add-file'"),
    section("handle('chat-attachment-add-file'", "handle('chat-visual-enable'"),
    section("handle('chat-attachment-preview'", "handle('chat-attachment-show'"),
  ].join('\n'), ctx);
  return {handlers, controllers, owned, pushes, state};
}

test('attachment handlers refuse busy chats and never clobber another generation controller', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-attach-'));
  const realFile = path.join(dir, 'doc.pdf');
  fs.writeFileSync(realFile, '%PDF-1.4');
  const {handlers, controllers, owned, state} = attachmentHandlers();
  const chatId = state.chatId;
  // Busy guard: an in-flight generation or attachment blocks all three handlers.
  controllers.set(chatId, new AbortController());
  await assert.rejects(handlers['chat-attachment-add']({chatId}), /busy or requires checkpoint recovery/);
  await assert.rejects(handlers['chat-attachment-add-file']({chatId, path: realFile}), /busy or requires checkpoint recovery/);
  await assert.rejects(handlers['chat-attachment-preview']({chatId, id: 'a1'}), /busy or requires checkpoint recovery/);
  controllers.delete(chatId);
  owned.add(chatId);
  await assert.rejects(handlers['chat-attachment-add-file']({chatId, path: realFile}), /busy or requires checkpoint recovery/);
  owned.delete(chatId);
  // Identity check: a controller installed while an attachment is pending is
  // never deleted by that attachment's finally block.
  const run = handlers['chat-attachment-add-file']({chatId, path: realFile});
  for (let i = 0; i < 200 && !controllers.has(chatId); i++) await sleep(5);
  assert.ok(controllers.has(chatId), 'attachment installed its controller');
  const other = new AbortController();
  controllers.set(chatId, other);
  state.pendingResolve();
  await run;
  assert.equal(controllers.get(chatId), other, 'finally left the newer controller intact');
  // Happy path: the attachment's own controller is cleaned up.
  controllers.delete(chatId);
  const run2 = handlers['chat-attachment-add-file']({chatId, path: realFile});
  for (let i = 0; i < 200 && !controllers.has(chatId); i++) await sleep(5);
  state.pendingResolve();
  await run2;
  assert.equal(controllers.has(chatId), false, 'own controller cleaned up');
  fs.rmSync(dir, {recursive: true, force: true});
});

// --- Finding 3: capability-test arg bounding --------------------------------
test('capability-test bounds renderer-supplied args before the bridge', async () => {
  const handlers = {};
  const calls = [];
  const ctx = {
    handle: (name, fn) => { handlers[name] = fn; },
    capabilityBridge: {
      local: (name) => name === 'cap_ok',
      call: async (name, args) => { calls.push([name, args]); return {ok: true, name}; },
    },
    Buffer,
  };
  vm.runInNewContext(section("handle('capability-test'", "handle('github-status'"), ctx);
  const testTool = handlers['capability-test'];
  const j = (v) => JSON.stringify(v);
  assert.equal(j(await testTool({name: 'cap_ok', args: {a: 1}})), j({ok: true, name: 'cap_ok'}));
  assert.equal(j(calls[0]), j(['cap_ok', {a: 1}]));
  await assert.rejects(testTool({name: 'not-cap', args: {}}), /active connector tool/);
  await assert.rejects(testTool({name: 'cap_ok', args: 'x'.repeat(70000)}), /too large/);
  const cyclic = {}; cyclic.self = cyclic;
  await assert.rejects(testTool({name: 'cap_ok', args: cyclic}), /valid JSON/);
  await testTool({name: 'cap_ok'});
  assert.equal(j(calls.at(-1)), j(['cap_ok', {}]), 'missing args become an empty object');
});