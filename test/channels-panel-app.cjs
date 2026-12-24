'use strict';
// Headless Electron proof for the Channels panel (master doc item 6, GUI state).
// Boots the REAL renderer + preload with a minimal IPC surface (bootstrap +
// the channels-* handlers wired through the real desktop.cjs over a real
// SecretVault), clicks through the Channels view end-to-end, and asserts the
// human-usable flow: empty state -> add channel with credential -> card shows
// vault-backed state and the secret never appears in the DOM.
// Run via scripts/run-channels-panel-proof.sh (dbus-run-session + headless ozone).
const { app, ipcMain } = require('electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
app.disableHardwareAcceleration();
const appRoot = path.resolve(__dirname, '..');
const root = process.env.INFERINT_CHANNELS_APP_DIR;
if (!root) throw Error('Set INFERINT_CHANNELS_APP_DIR to an isolated test directory');
app.setPath('userData', path.join(root, 'electron'));

app.whenReady().then(async () => {
  const errors = [];
  const { Store } = require(path.join(appRoot, 'src/core.cjs'));
  const { SecretVault } = require(path.join(appRoot, 'src/storage/secret-vault.cjs'));
  const store = new Store(path.join(root, 'data'));
  // A channel must bind to an existing conversation (service contract) —
  // seed the fixture conversation the panel's picker will select.
  const chat = store.newChat(null, null);
  store.save();
  const vault = new SecretVault({
    storage: { encryptString: (v) => Buffer.from(v, 'utf8'), decryptString: (b) => b.toString('utf8') },
    file: path.join(root, 'vault.json'),
  });
  const handle = (name, fn) => ipcMain.handle(name, (_e, p) => fn(p));
  // Background renderer polls call these; the minimal harness stubs them so
  // their rejections do not pollute the console-error assertion (same recipe
  // as prompt-ui-smoke). The real app registers all of them in main.cjs.
  // Generic permissive shape: empty collections + inert booleans. A few
  // consumers read nested objects (policy/settings) — those get shaped stubs.
  const STUB = { entries: [], rows: [], items: [], chats: [], connections: [], enabled: false, available: false, status: 'stub', ok: true, revision: 0, phase: 'idle', healthy: false };
  const SHAPED = {
    'config-status': { ...STUB, policy: { enabled: false, intervalMinutes: 0, stageValidated: false, modelReview: false, useWeb: false }, lastRun: null },
    'optimization-status': { ...STUB, policy: { enabled: false } },
    'sprite-status': { ...STUB, settings: { enabled: false, activeId: null, upscaling: 'sharp' } },
  };
  for (const name of ['artifacts-list', 'capability-controls-status', 'chat-input-list', 'checkpoint-list', 'config-status', 'context-status', 'cowork-pc-list', 'cowork-status', 'deployment-status', 'diagnostics-status', 'github-status', 'lifecycle-status', 'memory-embedding-status', 'memory-qwen-status', 'model-idle-status', 'optimization-baseline-status', 'optimization-review-status', 'optimization-status', 'recovery-status', 'setup-hardware-fit', 'setup-model-list', 'speech-status', 'sprite-status', 'ui-prefs', 'voice-listen-ping', 'voice-listen-start', 'vision-status', 'worker-status'])
    handle(name, () => SHAPED[name] || STUB);
  handle('bootstrap', () => ({
    ...store.state,
    chats: store.state.chats || [],
    connections: store.state.connections || [],
    profiles: [],
    extensions: {},
    logs: [],
    busyChatIds: [],
    runnerControls: [],
    platform: { os: 'Linux', arch: 'x64' },
    environment: { connectionState: 'disconnected' },
  }));
  require(path.join(appRoot, 'src/channels/desktop.cjs')).register({
    store, vault, handle, emit: () => {}, invoke: async () => ({ ok: true }),
  });

  const { BrowserWindow } = require('electron');
  const win = new BrowserWindow({
    show: false, width: 1440, height: 940,
    webPreferences: { backgroundThrottling: false, preload: path.join(appRoot, 'src/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.on('console-message', (_e, _level, message) => { if (/uncaught|syntaxerror/i.test(message)) errors.push(message); });
  await win.loadFile(path.join(appRoot, 'src/renderer/index.html'));
  const js = (code) => win.webContents.executeJavaScript(code);
  const wait = async (expr, label) => {
    for (let i = 0; i < 100; i++) { if (await js(`(()=>{try{return (${expr})}catch(e){return false}})()`)) return; await new Promise((r) => setTimeout(r, 100)); }
    throw Error('timed out waiting for ' + label);
  };
  await js('new Promise(r=>setTimeout(r,400))'); // let the app boot
  console.log('STEP boot done');

  // 1. The Channels view exists and opens from the sidebar.
  assert.ok(await js(`!!document.getElementById('view-channels')`), 'channels view present');
  await js(`document.querySelector('nav button[data-view="channels"]').click()`);
  await wait(`!document.getElementById('view-channels').hidden`, 'channels view shown');
  assert.equal(await js(`document.getElementById('view-title').textContent`), 'Channels');
  console.log('STEP view opened');

  // 2. Empty state is honest.
  await wait(`document.getElementById('channels-panel').textContent.includes('No channels connected yet')`, 'empty state');

  // 3. Add a Matrix channel with a credential through the form
  //    (platform select -> conversation picker -> target -> credential).
  await js(`(() => {
    const panel = document.getElementById('channels-panel');
    const selects = panel.querySelectorAll('select');
    selects[0].value = 'matrix';            // platform
    if (selects[0].onchange) selects[0].onchange();
    selects[1].value = ${JSON.stringify('PLACEHOLDER')}; // conversation (filled below)
    const inputs = panel.querySelectorAll('input');
    inputs[0].value = '!room:example.org';   // target
    inputs[1].value = JSON.stringify({ homeserver: 'https://matrix.example.org', accessToken: 'PROOF-SECRET-TOKEN' });
    [...panel.querySelectorAll('button')].find((b) => b.textContent === 'Add channel').click();
  })()`.replace('"PLACEHOLDER"', JSON.stringify(chat.id)));
  await wait(`document.getElementById('channels-panel').textContent.includes('matrix')`, 'channel card rendered');
  console.log('STEP card rendered');

  // 4. The card shows vault-backed state; the secret never reaches the DOM.
  const text = await js(`document.getElementById('channels-panel').textContent`);
  assert.match(text, /matrix/, 'platform shown');
  assert.match(text, /stored in vault/, 'credential shown as vault-backed');
  assert.doesNotMatch(text, /PROOF-SECRET-TOKEN|accessToken/, 'secret never appears in the DOM');
  assert.equal(await js(`document.getElementById('channels-panel').querySelector('input[type="password"]').value`), '', 'credential field cleared after submit');

  // 5. The vault actually holds the credential under the channel alias.
  const aliases = JSON.parse(fs.readFileSync(path.join(root, 'vault.json'), 'utf8'));
  const keys = Object.keys(aliases.entries || aliases);
  assert.ok(keys.some((k) => k.startsWith('channel:')), 'vault holds a channel credential alias');

  // 6. Disconnect/Connect controls exist for the configured channel.
  assert.ok(await js(`[...document.querySelectorAll('#channels-panel button')].some((b) => b.textContent === 'Connect')`), 'Connect control present');

  if (errors.length) throw Error('renderer errors: ' + errors.join('; '));
  fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify({ passed: true, steps: ['view-opens', 'empty-state', 'add-with-credential', 'vault-backed', 'secret-not-in-dom', 'controls'] }, null, 2));
  app.quit();
}).catch((e) => {
  try { fs.writeFileSync(path.join(root, 'error.txt'), (e && e.stack) || String(e)); } catch { /* root may not exist yet */ }
  console.error(e); app.exit(1);
});