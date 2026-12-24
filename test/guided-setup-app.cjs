'use strict';
// Headless Electron proof for the guided runtime install/upgrade surface
// (master doc item 2, steps 1 & 6 — GUI state). Boots the REAL renderer +
// preload with a minimal IPC surface, walks the first-run "Set up AI on this
// computer" path, and asserts the human-usable guided behaviour: install emits
// honest per-phase progress (download percent never leads the bytes), and the
// completed surface names older runtimes kept for rollback instead of hiding
// them. Run via scripts/run-guided-setup-proof.sh (dbus-run-session + headless ozone).
const { app, ipcMain } = require('electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
app.disableHardwareAcceleration();
const appRoot = path.resolve(__dirname, '..');
const root = process.env.INFERINT_GUIDED_SETUP_APP_DIR;
if (!root) throw Error('Set INFERINT_GUIDED_SETUP_APP_DIR to an isolated test directory');
app.setPath('userData', path.join(root, 'electron'));
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  const errors = [];
  const { Store } = require(path.join(appRoot, 'src/core.cjs'));
  const store = new Store(path.join(root, 'data'));
  const handle = (name, fn) => ipcMain.handle(name, (_e, p) => fn(p));
  // Background renderer polls call these; stub them so their rejections do not
  // pollute the console-error assertion (same recipe as channels-panel-app).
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
    profiles: [], extensions: {}, logs: [], busyChatIds: [], runnerControls: [],
    platform: { os: 'Linux', arch: 'x64' },
    environment: { connectionState: 'disconnected' },
  }));

  // The guided install/upgrade surface under test. The install IPC streams real
  // per-phase progress (as the wired handler does via push()) then completes;
  // the inventory IPC reports an older version kept for rollback.
  let win = null;
  const emit = (data) => win && win.webContents.send('event', { type: 'setup-install-runtime-progress', data });
  handle('setup-install-runtime', async () => {
    emit({ phase: 'download', percent: 0 }); await delay(40);
    emit({ phase: 'download', percent: 34 }); await delay(40);
    emit({ phase: 'download', percent: 67 }); await delay(40);
    emit({ phase: 'download', percent: 99 }); await delay(40);
    emit({ phase: 'extract', percent: null }); await delay(30);
    emit({ phase: 'verify', percent: null }); await delay(30);
    emit({ phase: 'install', percent: null }); await delay(30);
    emit({ phase: 'done', percent: 100 });
    return { executable: '/fake/runtimes/llama.cpp-b11960-linux-x64/llama-server', reused: false };
  });
  handle('setup-runtime-list', async () => ({
    target: { version: 'b11960', executable: '/fake/runtimes/llama.cpp-b11960-linux-x64/llama-server' },
    installed: [
      { name: 'llama.cpp-b11960-linux-x64', version: 'b11960', executable: '/fake/runtimes/llama.cpp-b11960-linux-x64/llama-server', verified: true, reason: null },
      { name: 'llama.cpp-b11959-linux-x64', version: 'b11959', executable: '/fake/runtimes/llama.cpp-b11959-linux-x64/llama-server', verified: null, reason: 'older version kept for rollback; structural check only' },
    ],
  }));

  const { BrowserWindow } = require('electron');
  win = new BrowserWindow({
    show: false, width: 1440, height: 940,
    webPreferences: { backgroundThrottling: false, preload: path.join(appRoot, 'src/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.on('console-message', (_e, _level, message) => { if (/uncaught|syntaxerror/i.test(message)) errors.push(message); });
  await win.loadFile(path.join(appRoot, 'src/renderer/index.html'));
  const js = (code) => win.webContents.executeJavaScript(code);
  const wait = async (expr, label) => {
    for (let i = 0; i < 120; i++) { if (await js(`(()=>{try{return (${expr})}catch(e){return false}})()`)) return; await delay(100); }
    throw Error('timed out waiting for ' + label);
  };
  await js('new Promise(r=>setTimeout(r,400))'); // let the app boot
  console.log('STEP boot done');

  // 1. First-run onboarding is showing; enter the local guided path.
  await wait(`document.body.dataset.onboarding==='true'`, 'onboarding visible');
  await js(`document.getElementById('setup-local').click()`);
  await wait(`!document.getElementById('setup-local-page').hidden`, 'local setup page shown');
  console.log('STEP local setup page opened');

  // 2. Record every discovery-state change so transient progress is captured.
  await js(`(() => {
    window.__guided = [];
    const node = document.getElementById('discovery-state');
    window.__guided.push(node.textContent);
    new MutationObserver(() => window.__guided.push(node.textContent)).observe(node, { childList: true, characterData: true, subtree: true });
  })()`);

  // 3. Click Install. The stubbed IPC streams progress then completes.
  await js(`document.getElementById('setup-install').click()`);
  await wait(`window.__guided.some(t => /Downloading server… \\d+%/.test(t))`, 'download progress surfaced');
  await wait(`window.__guided.some(t => t.includes('Older runtimes kept for rollback'))`, 'rollback inventory surfaced');

  // 4. Assert the guided behaviour honestly.
  const history = await js(`window.__guided`);
  const text = history.join('\n');
  assert.match(text, /Downloading server… \d+%/, 'download progress shown');
  assert.match(text, /Extracting server…/, 'extract phase shown');
  assert.match(text, /Verifying server files…/, 'verify phase shown');
  assert.match(text, /Older runtimes kept for rollback: b11959/, 'rollback candidate named');
  // Percent never leads: the highest download percent seen is a real value <= 99.
  const percents = [...text.matchAll(/Downloading server… (\d+)%/g)].map((m) => Number(m[1]));
  assert(percents.length >= 1, 'at least one download percent reported');
  assert(Math.max(...percents) <= 99, 'download percent never claims 100 before verification');
  for (let i = 1; i < percents.length; i++) assert(percents[i] >= percents[i - 1], 'progress monotonic');

  if (errors.length) throw Error('renderer errors: ' + errors.join('; '));
  fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify({ passed: true, steps: ['onboarding', 'local-page', 'install-progress', 'rollback-inventory'] }, null, 2));
  app.quit();
}).catch((e) => {
  try { fs.writeFileSync(path.join(root, 'error.txt'), (e && e.stack) || String(e)); } catch { /* root may not exist yet */ }
  console.error(e); app.exit(1);
});