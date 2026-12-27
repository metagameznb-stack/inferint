'use strict';
// Headless Electron proof for the two-layer split (master doc item 19):
// a CLEAN SIMPLE session and a FULL ADVANCED session on ONE installation.
// Boots the REAL renderer + preload with a minimal IPC surface (bootstrap +
// status stubs + the real advanced-mode handler shape from main.cjs), then
// demonstrates the pinned contract live in the DOM:
//   Session 1 (default install, simple mode): only the simple-layer views
//     are reachable; every advanced view is hidden; the ghost 'coding' entry
//     is gone; the session sits in chat.
//   Session 2 (same install, advanced mode): toggling advanced exposes the
//     full surface; an advanced view opens; toggling back collapses to the
//     simple layer and forces chat.
// The DOM is cross-checked against the PINNED audit contract
// (scripts/parity/two-layer-audit.cjs) so the live session and the pinned
// ledger can never drift apart silently.
// Run via scripts/run-two-layer-proof.sh (dbus-run-session + headless ozone).
const { app, ipcMain } = require('electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
app.disableHardwareAcceleration();
const appRoot = path.resolve(__dirname, '..');
const root = process.env.INFERINT_TWO_LAYER_APP_DIR;
if (!root) throw Error('Set INFERINT_TWO_LAYER_APP_DIR to an isolated test directory');
app.setPath('userData', path.join(root, 'electron'));

app.whenReady().then(async () => {
  const errors = [];
  const { Store } = require(path.join(appRoot, 'src/core.cjs'));
  const { SIMPLE_VIEWS, audit } = require(path.join(appRoot, 'scripts/parity/two-layer-audit.cjs'));
  const store = new Store(path.join(root, 'data'));
  store.state.advancedMode = false; // a clean install starts in simple mode
  store.save();
  const handle = (name, fn) => ipcMain.handle(name, (_e, p) => fn(p));
  // Background renderer polls call these; the minimal harness stubs them so
  // their rejections do not pollute the console-error assertion (same recipe
  // as the channels-panel proof). The real app registers them in main.cjs.
  const STUB = { entries: [], rows: [], items: [], chats: [], connections: [], enabled: false, available: false, status: 'stub', ok: true, revision: 0, phase: 'idle', healthy: false };
  const SHAPED = {
    'config-status': { ...STUB, policy: { enabled: false, intervalMinutes: 0, stageValidated: false, modelReview: false, useWeb: false }, lastRun: null },
    'optimization-status': { ...STUB, policy: { enabled: false } },
    'sprite-status': { ...STUB, settings: { enabled: false, activeId: null, upscaling: 'sharp' } },
  };
  for (const name of ['artifacts-list', 'capability-controls-status', 'chat-input-list', 'checkpoint-list', 'config-status', 'context-status', 'cowork-pc-list', 'cowork-status', 'deployment-status', 'diagnostics-status', 'github-status', 'lifecycle-status', 'memory-embedding-status', 'memory-qwen-status', 'model-idle-status', 'optimization-baseline-status', 'optimization-review-status', 'optimization-status', 'recovery-status', 'setup-hardware-fit', 'setup-model-list', 'speech-status', 'sprite-status', 'ui-prefs', 'voice-listen-ping', 'voice-listen-start', 'vision-status', 'worker-status'])
    handle(name, () => SHAPED[name] || STUB);
  const bootstrapState = () => ({
    ...store.state,
    chats: store.state.chats || [],
    connections: store.state.connections || [],
    profiles: [],
    extensions: {},
    logs: [],
    busyChatIds: [],
    runnerControls: [],
    platform: { os: 'Linux', arch: 'x64' },
    // Approved environment: the proof is about the two-layer split, not
    // onboarding. Shape matches main.cjs (environment.approved.endpoint.base).
    environment: { approved: { endpoint: { base: 'http://127.0.0.1:1' } }, connectionState: 'connected' },
  });
  let win = null;
  const emit = () => { if (win && !win.isDestroyed()) win.webContents.send('event', { type: 'state', data: bootstrapState() }); };
  handle('bootstrap', () => bootstrapState());
  // The real advanced-mode handler shape (main.cjs:4189): validate, persist,
  // emit — the renderer's two-layer gating is what this proof exercises.
  handle('advanced-mode', (enabled) => {
    if (typeof enabled !== 'boolean') throw Error('Invalid mode');
    store.state.advancedMode = enabled;
    store.save();
    emit();
    return { ok: true };
  });

  const { BrowserWindow } = require('electron');
  win = new BrowserWindow({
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
  const navState = () => js(`Object.fromEntries([...document.querySelectorAll('nav button[data-view]')].map(b=>[b.dataset.view,!b.hidden]))`);
  await js('new Promise(r=>setTimeout(r,400))'); // let the app boot
  console.log('STEP boot done');

  // The pinned audit contract must agree with the DOM before either session.
  const pinned = audit();
  assert.deepEqual(pinned.missingFromHtml, [], 'pinned simple views all exist in the HTML');
  assert.ok(!SIMPLE_VIEWS.includes('coding'), 'the ghost coding entry is gone from the pinned contract');

  // --- Session 1: clean simple session on a fresh install -----------------
  assert.equal(store.state.advancedMode, false, 'clean install starts in simple mode');
  assert.equal(await js(`document.getElementById('advanced-toggle').textContent`), 'Show advanced settings');
  let nav = await navState();
  for (const v of SIMPLE_VIEWS) assert.equal(nav[v], true, 'simple view visible: ' + v);
  for (const v of pinned.advancedViews) assert.equal(nav[v], false, 'advanced view hidden: ' + v);
  assert.ok(!('coding' in nav), 'no ghost coding nav button exists');
  assert.ok(await js(`!document.getElementById('view-chat').hidden`), 'simple session sits in chat');
  console.log('STEP simple session verified');

  // --- Session 2: full advanced session on the SAME installation ----------
  await js(`document.getElementById('advanced-toggle').click()`);
  await wait(`document.getElementById('advanced-toggle').textContent==='Hide advanced settings'`, 'advanced toggle flips');
  nav = await navState();
  for (const v of [...SIMPLE_VIEWS, ...pinned.advancedViews]) assert.equal(nav[v], true, 'advanced view visible: ' + v);
  await wait(`!document.getElementById('view-journey').hidden`, 'advanced mode lands on journey');
  console.log('STEP advanced session verified');

  // An advanced view opens and renders from state.
  await js(`document.querySelector('nav button[data-view="logs"]').click()`);
  await wait(`!document.getElementById('view-logs').hidden`, 'logs view opens');
  assert.ok(await js(`document.getElementById('view-title').textContent.length>0`), 'view title set');

  // --- Back to simple: the split collapses honestly ------------------------
  await js(`document.getElementById('advanced-toggle').click()`);
  await wait(`document.getElementById('advanced-toggle').textContent==='Show advanced settings'`, 'toggle flips back');
  nav = await navState();
  for (const v of SIMPLE_VIEWS) assert.equal(nav[v], true, 'simple view visible after collapse: ' + v);
  for (const v of pinned.advancedViews) assert.equal(nav[v], false, 'advanced view hidden after collapse: ' + v);
  await wait(`!document.getElementById('view-chat').hidden`, 'collapse forces chat');

  if (errors.length) throw Error('renderer errors: ' + errors.join('; '));
  fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify({
    passed: true,
    sessions: ['clean-simple', 'full-advanced', 'collapse-back'],
    steps: ['boot', 'simple-gating', 'advanced-exposure', 'advanced-view-opens', 'collapse-forces-chat'],
    pinnedSimpleViews: SIMPLE_VIEWS,
    pinnedAdvancedViews: pinned.advancedViews,
  }, null, 2));
  app.quit();
}).catch((e) => {
  try { fs.writeFileSync(path.join(root, 'error.txt'), (e && e.stack) || String(e)); } catch { /* root may not exist yet */ }
  console.error(e); app.exit(1);
});