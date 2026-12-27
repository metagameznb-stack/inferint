'use strict';
// UA-I01 stage 2.4: the chat-exposed generation tool. Validation, honest
// refusals, artifact indexing and cancellation wiring — against the real
// artifact registry on a disposable root. Generation itself is verified
// live (scripts/qualify-chat-image.cjs); here the desktop is a stub.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { SpriteChatTool, TOOL_NAME, pngSize } = require('../src/sprite/chat-tool.cjs');
const { ArtifactRegistry } = require('../src/storage/artifact-registry.cjs');

// Minimal PNG-shaped bytes: signature + IHDR chunk header with dimensions.
// The tool only parses the header; decoding is the registry consumer's job.
function fakePng(width, height) {
  const b = Buffer.alloc(33);
  b.writeUInt32BE(0x89504e47, 0);
  b.write('\r\n\x1a\n', 4, 'latin1');
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

function makeRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-chat-tool-'));
  return root;
}

function seedAvatar(root, avatarId, { width = 1024, height = 768, name = 'Test Bot' } = {}) {
  const dir = path.join(root, 'sprite-display', 'avatars', avatarId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'sheet.png'), fakePng(width, height));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ name }));
  return dir;
}

function makeTool({ root, avatarId, chat = null, generate } = {}) {
  const store = { root };
  const registry = new ArtifactRegistry({ root });
  const service = { cancelled: 0, cancel() { service.cancelled += 1; } };
  const desktop = {
    service,
    generateFromChat: generate || (async () => ({ avatarId })),
  };
  const tool = new SpriteChatTool({
    desktop: () => desktop,
    registry: () => registry,
    store,
    chat: () => chat,
  });
  return { tool, desktop, service, registry, store };
}

test('tool definition is bounded and explicitly parameterised', () => {
  const { tool } = makeTool({ root: makeRoot(), avatarId: crypto.randomUUID() });
  const defs = tool.tools();
  assert.equal(defs.length, 1);
  const fn = defs[0].function;
  assert.equal(fn.name, TOOL_NAME);
  assert.equal(fn.name, 'cap_image_generate');
  assert.deepEqual(fn.parameters.required, ['style']);
  assert.equal(fn.parameters.properties.style.maxLength, 500);
  assert.equal(fn.parameters.additionalProperties, false);
  assert.match(fn.description, /never substitutes another provider/i);
});

test('the tool is hidden until the sprite desktop exists', async () => {
  const registry = new ArtifactRegistry({ root: makeRoot() });
  const tool = new SpriteChatTool({
    desktop: () => null,
    registry: () => registry,
    store: { root: os.tmpdir() },
    chat: () => null,
  });
  assert.deepEqual(tool.tools(), []);
  await assert.rejects(() => tool.call(TOOL_NAME, { style: 'x' }), /unavailable/i);
});

test('style validation refuses before any generation work', async () => {
  const root = makeRoot();
  let called = 0;
  const { tool } = makeTool({
    root,
    avatarId: crypto.randomUUID(),
    generate: async () => { called += 1; return { avatarId: 'x' }; },
  });
  for (const bad of [undefined, null, 42, '', '   ', 'x'.repeat(501)]) {
    await assert.rejects(
      () => tool.call(TOOL_NAME, { style: bad }),
      /Style must be 1-500 characters/,
    );
  }
  assert.equal(called, 0, 'generation must not run for invalid input');
});

test('successful generation indexes the sheet in the artifact registry', async () => {
  const root = makeRoot();
  const avatarId = crypto.randomUUID();
  const chatId = crypto.randomUUID();
  seedAvatar(root, avatarId, { name: 'Pixel Bot' });
  const { tool, registry } = makeTool({ root, avatarId, chat: { id: chatId, projectId: null } });
  const result = await tool.call(TOOL_NAME, { style: 'pixel-art assistant' });
  assert.equal(result.ok, true);
  assert.equal(result.format, 'image/png');
  assert.equal(result.width, 1024);
  assert.equal(result.height, 768);
  assert.equal(result.frames, 12);
  assert.equal(result.name, 'Pixel Bot.png');
  const entry = registry.get(result.artifactId);
  assert.equal(entry.kind, 'output');
  assert.equal(entry.chatId, chatId);
  assert.equal(entry.relative, path.posix.join('sprite-display', 'avatars', avatarId, 'sheet.png'));
  assert.equal(entry.bytes, fakePng(1024, 768).length);
  // The registry resolves the indexed artifact to the real sheet.
  assert.ok(fs.existsSync(registry.resolve(result.artifactId)));
});

test('invalid avatar ids and non-PNG sheets are refused', async () => {
  const root = makeRoot();
  const bad = 'not-a-uuid';
  seedAvatar(root, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
  const { tool } = makeTool({ root, avatarId: bad });
  await assert.rejects(
    () => tool.call(TOOL_NAME, { style: 'x' }),
    /invalid avatar id/,
  );
  const root2 = makeRoot();
  const avatarId2 = crypto.randomUUID();
  const dir = path.join(root2, 'sprite-display', 'avatars', avatarId2);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'sheet.png'), Buffer.from('not a png at all'));
  const { tool: tool2 } = makeTool({ root: root2, avatarId: avatarId2 });
  await assert.rejects(
    () => tool2.call(TOOL_NAME, { style: 'x' }),
    /not a valid PNG/,
  );
});

test('cancellation reaches the sprite service and rejects the call', async () => {
  const root = makeRoot();
  const avatarId = crypto.randomUUID();
  seedAvatar(root, avatarId);
  const controller = new AbortController();
  const { tool, service } = makeTool({
    root,
    avatarId,
    generate: async () => {
      service.job = {chatId: "owner"};
      controller.abort();
      return { avatarId };
    },
  });
  await assert.rejects(
    () => tool.call(TOOL_NAME, { style: 'x' }, { signal: controller.signal, context: {chatId:'owner'} }),
    /aborted/i,
  );
  assert.equal(service.cancelled, 1, 'abort must cancel the sprite service job');
});

test('pngSize only accepts real PNG headers', () => {
  assert.deepEqual(pngSize(fakePng(1024, 768)), { width: 1024, height: 768 });
  assert.equal(pngSize(Buffer.alloc(10)), null);
  assert.equal(pngSize(Buffer.from('GIF89a........')), null);
});
test('cancelled requests never start a generation or cancel another job', async t => {
  const root = makeRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  let starts = 0;
  const { tool, service } = makeTool({ root, generate: async () => { starts++; } });
  await assert.rejects(tool.call(TOOL_NAME, { style: 'ink' }, { signal: AbortSignal.abort() }), /aborted/i);
  assert.equal(starts, 0);
  assert.equal(service.cancelled, 0);
});

test('desktop chat offers image generation as a write and dispatches only for local chat', async t => {
  // Run the actual host functions without booting Electron or loading a model.
  const source = fs.readFileSync(require.resolve('../src/main.cjs'), 'utf8');
  const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
  const root = makeRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const avatarId = crypto.randomUUID();
  seedAvatar(root, avatarId);
  const chat = { id: crypto.randomUUID() };
  const { tool, registry } = makeTool({ root, avatarId, chat });
  const state = { chats: [chat], advancedMode: false, extensions: {} };
  const empty = () => '';
  const host = require('node:vm').runInNewContext([
    section('const nativeTool =', 'let capabilityControls'),
    section('function tools(chat)', 'async function configureCapability'),
    section('async function callTool(', 'function apiHistory'),
    section('async function chatHost(', 'async function runtimeChat('),
    'chatHost',
  ].join('\n'), {
    store: { state }, spriteChatTool: tool, skills: null, nativeWeb: null,
    memoryBridge: null, recall: null, sourcesSvc: null, web: null, capabilityBridge: null,
    captureSurface: null,
    ToolCatalog: require('../src/skills/tool-catalog.cjs'),
    // Item 8 spine: callTool dispatches through the shared tool authority, so
    // the sandbox provides the real registry/authority modules (same pattern
    // as ToolCatalog above) — the host code under test is unchanged.
    buildHostRegistry: require('../src/tools/host-bridge.cjs').buildHostRegistry,
    createToolAuthority: require('../src/tools/execute.cjs').createToolAuthority,
    chatConnection: () => ({ c: {}, original: {} }),
    capabilityControls: { client: { call: empty } }, resourcePlanner: { identityFor: empty },
    keyFor: empty, systemPrompt: empty, core: {}, promptForTurn: empty,
    generation: empty, policyFor: empty, ensureRecovery: empty, audit: empty,
  });
  const resolve = (config = {}) => host({ chatId: chat.id, method: 'resolve', config });
  const invoke = () => host({ chatId: chat.id, method: 'chatTool', config: {},
    args: { name: TOOL_NAME, args: { style: 'ink' }, callId: 'call' } });
  for (const advancedMode of [false, true]) {
    state.advancedMode = advancedMode;
    const result = await resolve();
    assert.equal(result.effects[TOOL_NAME], 'write');
    const focused = require('../src/chat/turn-plan.cjs').focusedTools('Generate a sprite sheet', result.tools);
    assert.equal(focused[0].function.name, TOOL_NAME);
  }
  const result = JSON.parse((await invoke()).content);
  assert.equal(registry.get(result.artifactId).chatId, chat.id);
  const action = 'artifact-bytes';
  assert.ok(require('../src/contracts/actions.cjs').desktopNames.includes(action));
  assert.equal(require('../src/remote/actions.cjs').permits(action), false);
  let read;
  require('node:vm').runInNewContext(section("handle('artifact-bytes'", "handle('artifacts-folder'"), {
    handle: (name, fn) => { assert.equal(name, action); read = fn; },
    artifactRegistry: registry, fs, require: require('node:module').createRequire(require.resolve('../src/main.cjs')),
  });
  const image = read({ id: result.artifactId });
  assert.equal(image.mime, 'image/png');
  assert.deepEqual(Buffer.from(image.bytes), fakePng(1024, 768));
  const other = registry.record({ kind: 'output', name: 'other.png', relative: 'outputs/other.png' });
  assert.throws(() => read({ id: other.id }), /Only generated/);
  assert.equal((await resolve({ observationOnly: true })).tools.length, 0);
  chat.remotePortal = { access: 'full-chat' };
  assert.equal((await resolve()).tools.length, 0);
  await assert.rejects(invoke(), /no longer enabled/);
});

test('aborting device selection cannot cancel an unrelated image job', async t => {
  const root=makeRoot();
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const controller=new AbortController();
  const {tool,service}=makeTool({root,generate:async()=>{
    service.job={chatId:'another'};
    controller.abort();
    controller.signal.throwIfAborted();
  }});
  await assert.rejects(tool.call(TOOL_NAME,{style:'ink'},{signal:controller.signal,context:{chatId:'owner'}}),/aborted/i);
  assert.equal(service.cancelled,0);
});
