'use strict';
// Headless Electron proof for the install-time capability questionnaire
// (model provisioning): the questionnaire lists capability checkboxes, each
// provisionable one carries an approximate download-time estimate at a nominal
// 10 Mbps line rate, and choosing + downloading shows a Windows-style progress
// bar (percent, bytes, MB/s, ETA) that completes with a verified receipt.
// Boots the REAL renderer + preload over a minimal IPC surface. Run via
// scripts/run-provisioning-questionnaire-proof.sh (dbus-run-session + ozone).
const { app, ipcMain, BrowserWindow } = require('electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
app.disableHardwareAcceleration();
const appRoot = path.resolve(__dirname, '..');
const root = process.env.INFERINT_PROV_APP_DIR;
if (!root) throw Error('Set INFERINT_PROV_APP_DIR to an isolated test directory');
app.setPath('userData', path.join(root, 'electron'));
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
// The REAL estimate function so the harness proves the shipped estimate copy.
const { estimateDownload } = require(path.join(appRoot, 'src/optimization/provisioning.cjs'));
const GiB = 1024 ** 3;

app.whenReady().then(async () => {
  const errors = [];
  const { Store } = require(path.join(appRoot, 'src/core.cjs'));
  const store = new Store(path.join(root, 'data'));
  const handle = (name, fn) => ipcMain.handle(name, (_e, p) => fn(p));
  // Background renderer polls call these; stub them so their rejections do not
  // pollute the console-error assertion (same recipe as guided-setup-app).
  const STUB = { entries: [], rows: [], items: [], chats: [], connections: [], enabled: false, available: false, status: 'stub', ok: true, revision: 0, phase: 'idle', healthy: false };
  const SHAPED = {
    'config-status': { ...STUB, policy: { enabled: false, intervalMinutes: 0, stageValidated: false, modelReview: false, useWeb: false }, lastRun: null },
    'optimization-status': { ...STUB, policy: { enabled: false } },
    'sprite-status': { ...STUB, settings: { enabled: false, activeId: null, upscaling: 'sharp' } },
  };
  for (const name of ['artifacts-list', 'capability-controls-status', 'chat-input-list', 'checkpoint-list', 'config-status', 'context-status', 'cowork-pc-list', 'cowork-status', 'deployment-status', 'diagnostics-status', 'github-status', 'lifecycle-status', 'memory-embedding-status', 'memory-qwen-status', 'model-idle-status', 'optimization-baseline-status', 'optimization-review-status', 'optimization-status', 'recovery-status', 'setup-hardware-fit', 'setup-model-list', 'speech-status', 'sprite-status', 'ui-prefs', 'voice-listen-ping', 'voice-listen-start', 'vision-status', 'worker-status', 'setup-cancel', 'setup-runtime-list'])
    handle(name, () => SHAPED[name] || STUB);

  // An approved environment (endpoint shaped object, never a bare true) so the
  // questionnaire renders. connectionState connected.
  handle('bootstrap', () => ({
    ...store.state,
    chats: store.state.chats || [],
    connections: [{ id: 'c1', base: 'http://127.0.0.1:8080/v1' }],
    profiles: [], extensions: {}, logs: [], busyChatIds: [], runnerControls: [],
    platform: { os: 'Linux', arch: 'x64' },
    environment: { approved: { endpoint: { base: 'http://127.0.0.1:8080/v1' } }, connectionState: 'connected' },
  }));

  // provisioning-plan: records shaped like the real handler, with the estimate
  // computed by the REAL estimateDownload (exactly as main.cjs attaches it).
  const RECORDS = [
    { capability: 'chat', gap: 'provision', requiredBytes: 4 * GiB, minimum: { name: 'chat-q4' } },
    { capability: 'vision', gap: 'provision', requiredBytes: 8 * GiB, minimum: { name: 'vision-q4' } },
    { capability: 'embeddings', gap: 'present', requiredBytes: 1 * GiB },
  ];
  handle('provisioning-plan', async () => ({
    records: RECORDS.map((r) => ({ ...r, estimate: estimateDownload(r.requiredBytes) })),
    refusals: [],
  }));
  handle('provisioning-select', async () => ({ ok: true }));
  handle('provisioning-refuse', async () => ({ ok: true }));

  let win = null;
  const emit = (data) => win && win.webContents.send('event', { type: 'setup-model-progress', data });
  const provisions = [];
  // provisioning-provision: stream rich Windows-style progress then complete.
  handle('provisioning-provision', async (p) => {
    provisions.push(p && p.capability);
    const total = 8 * GiB;
    const steps = [[2 * GiB, 25], [4 * GiB, 50], [6 * GiB, 75], [8 * GiB, 100]];
    for (const [bytes, pct] of steps) {
      emit({ percent: pct, bytes, total, mbPerSec: 12.5, etaSeconds: Math.round((total - bytes) / (12.5 * 1024 ** 2)) });
      await delay(60);
    }
    return { receipt: { reused: false, file: '/fake/models/vision-q4.gguf', sha256: 'deadbeef' } };
  });
  // The rescan control triggers discovery; stub it (no candidates).
  handle('discover', async () => ({ candidates: [], limited: false }));

  win = new BrowserWindow({
    show: false, width: 1440, height: 940,
    webPreferences: { backgroundThrottling: false, preload: path.join(appRoot, 'src/preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.on('console-message', (_e, _level, message) => { if (/uncaught|syntaxerror/i.test(message)) errors.push(message); });
  await win.loadFile(path.join(appRoot, 'src/renderer/index.html'));
  const js = (code) => win.webContents.executeJavaScript(code);
  const wait = async (expr, label) => {
    for (let i = 0; i < 150; i++) { if (await js(`(()=>{try{return (${expr})}catch(e){return false}})()`)) return; await delay(100); }
    throw Error('timed out waiting for ' + label);
  };
  await js('new Promise(r=>setTimeout(r,600))'); // let the app boot
  console.log('STEP boot done');

  // The questionnaire lives inside #onboarding, which applyEnvironmentLayout
  // hides once the environment is approved. Re-enter setup via the rescan
  // control (discoveryReview) so the container is visible while approved.
  const onboardHiddenAtBoot = await js(`document.getElementById('onboarding').hidden`);
  console.log('STEP onboarding hidden at boot (approved=true):', onboardHiddenAtBoot);
  if (onboardHiddenAtBoot) {
    await js(`document.getElementById('rescan').click()`);
    await wait(`!document.getElementById('onboarding').hidden`, 'onboarding visible after rescan');
  }
  console.log('STEP onboarding visible (discoveryReview)');

  // Wait for the questionnaire + its capability rows.
  await wait(`!document.getElementById('setup-capabilities').hidden`, 'questionnaire unhidden');
  await wait(`document.querySelectorAll('#setup-capability-list input[data-provision-capability]').length >= 3`, 'capability rows rendered');
  console.log('STEP questionnaire rows rendered');

  // 1. The questionnaire is genuinely on screen (not hidden DOM).
  const visible = await js(`(() => { const q = document.getElementById('setup-capabilities'); return !!(q.offsetParent || q.getClientRects().length); })()`);
  assert.ok(visible, 'questionnaire is actually visible on screen');

  // 2. Each provisionable capability shows the 10-Mbps estimate copy.
  const rows = await js(`[...document.querySelectorAll('#setup-capability-list .form-row')].map(r => r.textContent)`);
  const chatRow = rows.find((t) => /Chat/.test(t));
  assert.ok(chatRow, 'chat row present');
  assert.match(chatRow, /at 10 Mbps/, 'chat row shows the 10-Mbps estimate');
  const est = estimateDownload(4 * GiB);
  assert.ok(chatRow.includes(est.label), `chat row shows computed estimate "${est.label}"`);
  console.log('STEP estimate label verified:', est.label);

  // 3. Selecting a capability enables Go.
  await js(`(() => {
    const box = [...document.querySelectorAll('#setup-capability-list input[data-provision-capability]')].find(b => b.dataset.provisionCapability === 'vision');
    box.checked = true; box.dispatchEvent(new Event('change'));
  })()`);
  const goEnabled = await js(`!document.getElementById('setup-capabilities-go').disabled`);
  assert.ok(goEnabled, 'Go enabled after selecting vision');

  // Record the progress-bar text as it updates during the download.
  await js(`(() => {
    window.__progText = [];
    const section = document.getElementById('setup-capabilities');
    const collect = () => { const p = section.querySelector('.provisioning-progress p'); if (p) window.__progText.push(p.textContent); };
    new MutationObserver(collect).observe(section, { childList: true, characterData: true, subtree: true });
    collect();
  })()`);

  await js(`document.getElementById('setup-capabilities-go').click()`);
  console.log('STEP go clicked; download started');

  // Wait for the verified-completion status.
  await wait(`document.getElementById('setup-capabilities-status') && /ready/.test(document.getElementById('setup-capabilities-status').textContent)`, 'provision completion');
  console.log('STEP provision completed');

  // 4. The download surfaced Windows-style progress: percent, speed, ETA.
  const progText = await js(`window.__progText || []`);
  const allText = progText.join('\n');
  assert.ok(progText.length >= 1, 'progress text updated during download');
  assert.match(allText, /Downloading/, 'progress shows a Downloading state');
  assert.match(allText, /\d+%/, 'progress shows a percent');
  assert.match(allText, /MB\/s/, 'progress shows throughput in MB/s');
  assert.match(allText, /(sec|min|h) left/, 'progress shows an ETA');
  assert.match(allText, /100%/, 'progress reached 100%');
  console.log('STEP progress verified');

  // 5. Completion is honest: names the verified download.
  const status = await js(`document.getElementById('setup-capabilities-status').textContent`);
  assert.match(status, /ready \(downloaded and verified\)/, 'completion names the verified download');
  assert.deepEqual(provisions, ['vision'], 'provision ran for the selected capability');
  console.log('STEP completion verified:', status);

  if (errors.length) throw Error('renderer errors: ' + errors.join('; '));
  fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify({ passed: true, estimateLabel: est.label, provisions, steps: ['boot', 'onboarding-visible', 'questionnaire-visible', 'estimate-label', 'select', 'progress', 'verified-completion'] }, null, 2));
  app.quit();
}).catch((e) => {
  try { fs.writeFileSync(path.join(root, 'error.txt'), (e && e.stack) || String(e)); } catch { /* root may not exist yet */ }
  console.error(e); app.exit(1);
});