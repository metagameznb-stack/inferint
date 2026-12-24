'use strict';
// Headless Electron proof for research digest delivery to channels (master doc
// item 13: "delivery to channels"). Boots the REAL renderer + preload with a
// minimal IPC surface (web-status with one saved-evidence job, web-digest,
// channels-list, channels-deliver), clicks the desktop-only "Deliver to
// channels…" control, and asserts the human-usable flow: digest preview shows
// the real saved-evidence summary, the channel picker lists configured
// channels, and Deliver sends the digest text through the channels-deliver
// seam. Run via scripts/run-web-deliver-proof.sh.
const { app, ipcMain } = require('electron');
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
app.disableHardwareAcceleration();
const appRoot = path.resolve(__dirname, '..');
const root = process.env.INFERINT_WEB_DELIVER_APP_DIR;
if (!root) throw Error('Set INFERINT_WEB_DELIVER_APP_DIR to an isolated test directory');
app.setPath('userData', path.join(root, 'electron'));
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

const JOB = { id: '11111111-1111-4111-8111-111111111111', chatId: null, turnId: null, automatic: null, phase: 'ready', reason: null, mode: 'research', pages: 2, maxPages: 30, searches: 1, sourceCount: 2, updated: null, sequence: 0, resumeReady: false, pending: [] };
const DIGEST_TEXT = 'Inferint research: Read and explain https://example.org/page\nMode research · phase ready · saved sources 2/2\n\n• Fixture — https://example.org/page\n  Coverage: Extracted article text\n\nSources are untrusted web evidence, not verified claims — open the originals before acting. Delivered from Inferint research.';

app.whenReady().then(async () => {
  const errors = [];
  const { Store } = require(path.join(appRoot, 'src/core.cjs'));
  const store = new Store(path.join(root, 'data'));
  const handle = (name, fn) => ipcMain.handle(name, (_e, p) => fn(p));
  const delivered = [];
  const STUB = { entries: [], rows: [], items: [], chats: [], connections: [], enabled: false, available: false, status: 'stub', ok: true, revision: 0, phase: 'idle', healthy: false };
  const SHAPED = {
    'config-status': { ...STUB, policy: { enabled: false, intervalMinutes: 0, stageValidated: false, modelReview: false, useWeb: false }, lastRun: null },
    'optimization-status': { ...STUB, policy: { enabled: false } },
    'sprite-status': { ...STUB, settings: { enabled: false, activeId: null, upscaling: 'sharp' } },
    'web-status': { available: true, settings: { revision: 1, searchMode: 'assisted', assistance: true, country: 'ALL', language: 'en', browserSearch: 'bing', braveKey: '', braveConfigured: false, searxngUrl: '', quickPages: 10, researchPages: 30, cacheHours: 24 }, jobs: [JOB] },
  };
  for (const name of ['artifacts-list', 'capability-controls-status', 'chat-input-list', 'checkpoint-list', 'config-status', 'context-status', 'cowork-pc-list', 'cowork-status', 'deployment-status', 'diagnostics-status', 'github-status', 'lifecycle-status', 'memory-embedding-status', 'memory-qwen-status', 'model-idle-status', 'optimization-baseline-status', 'optimization-review-status', 'optimization-status', 'recovery-status', 'setup-hardware-fit', 'setup-model-list', 'speech-status', 'sprite-status', 'ui-prefs', 'voice-listen-ping', 'voice-listen-start', 'vision-status', 'worker-status'])
    handle(name, () => SHAPED[name] || STUB);
  handle('bootstrap', () => ({
    ...store.state,
    chats: store.state.chats || [],
    connections: store.state.connections || [],
    profiles: [], extensions: {}, logs: [], busyChatIds: [], runnerControls: [],
    platform: { os: 'Linux', arch: 'x64' },
    environment: { approved: { endpoint: { base: 'http://127.0.0.1:1234/v1' } }, connectionState: 'connected' },
    capabilityRuntime: { web: { available: true, settings: { revision: 1, searchMode: 'assisted', assistance: true, country: 'ALL', language: 'en', browserSearch: 'bing', braveKey: '', braveConfigured: false, searxngUrl: '', quickPages: 10, researchPages: 30, cacheHours: 24 }, jobs: [JOB] } },
  }));
  handle('web-digest', () => ({ jobId: JOB.id, question: 'Read and explain https://example.org/page', phase: 'ready', reason: null, pending: 0, sourceCount: 2, sources: [], text: DIGEST_TEXT }));
  handle('web-corroborate', () => ({ jobId: JOB.id, question: 'Read and explain https://example.org/page', scannedSources: 2, truncated: false, candidateFacts: 3, corroborated: 1, singleSource: 2, facts: [{ kind: 'figure', text: '42%', sources: ['src-a', 'src-b'] }], note: 'Figures and quoted phrases that appear in 2+ saved sources. Agreement here is lexical, not factual verification — open each source to confirm before relying on it.' }));
  handle('channels-list', () => [{ id: '22222222-2222-4222-8222-222222222222', platform: 'matrix', chatId: null, enabled: true, credentialAlias: 'channel:proof', phase: 'connected', reason: null }]);
  handle('channels-deliver', (p) => { delivered.push(p); return { delivered: true }; });

  const { BrowserWindow } = require('electron');
  const win = new BrowserWindow({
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
  await js('new Promise(r=>setTimeout(r,400))');
  console.log('STEP boot done');

  // 1. Open the Web research view and find the job card with its deliver control.
  await js(`document.querySelector('nav button[data-view="web"]').click()`);
  await wait(`!document.getElementById('view-web').hidden`, 'web view shown');
  await wait(`[...document.querySelectorAll('#web-research-panel button')].some(b => b.textContent === 'Deliver to channels…')`, 'deliver control present');
  console.log('STEP deliver control present');

  // 2. Open the deliver dialog: digest preview + channel picker.
  await js(`[...document.querySelectorAll('#web-research-panel button')].find(b => b.textContent === 'Deliver to channels…').click()`);
  await wait(`!!document.querySelector('dialog[open]')`, 'deliver dialog open');
  const preview = await js(`document.querySelector('dialog[open] pre')?.textContent || ''`);
  assert.ok(preview.includes('Inferint research:'), 'digest preview shown');
  assert.ok(preview.includes('untrusted web evidence'), 'digest carries the honesty disclaimer');
  const channelOptions = await js(`[...document.querySelectorAll('dialog[open] select option')].map(o => o.textContent)`);
  assert.ok(channelOptions.some((t) => t.includes('matrix')), 'configured channel listed');
  console.log('STEP dialog shows digest + channel');

  // 3. Deliver: the digest text travels through the channels-deliver seam.
  await js(`[...document.querySelectorAll('dialog[open] button')].find(b => b.textContent === 'Deliver digest').click()`);
  await wait(`document.querySelector('dialog[open] [role="status"]')?.textContent.includes('Delivered')`, 'delivery confirmed');
  assert.equal(delivered.length, 1, 'channels-deliver called once');
  assert.equal(delivered[0].kind, 'text');
  assert.equal(delivered[0].payload.text, DIGEST_TEXT, 'the digest text is what gets delivered');
  assert.equal(delivered[0].id, '22222222-2222-4222-8222-222222222222');

  // 4. Cross-source agreement check: honest lexical note + citation-bound facts.
  await js(`document.querySelectorAll('dialog[open]').forEach(d => d.close())`);
  await wait(`!document.querySelector('dialog[open]')`, 'deliver dialog closed');
  await js(`[...document.querySelectorAll('#web-research-panel button')].find(b => b.textContent === 'Check cross-source agreement').click()`);
  await wait(`!!document.querySelector('dialog[open]')`, 'corroborate dialog open');
  const corrNote = await js(`document.querySelector('dialog[open] p')?.textContent || ''`);
  assert.match(corrNote, /lexical, not factual verification/, 'honesty note shown verbatim');
  const corrFact = await js(`document.querySelector('dialog[open] h3')?.textContent || ''`);
  assert.match(corrFact, /42%/, 'corroborated figure shown');
  const corrCite = await js(`[...document.querySelectorAll('dialog[open] p')].map(p => p.textContent).find(t => t.includes('Saved sources')) || ''`);
  assert.match(corrCite, /src-a/, 'fact is citation-bound to its source ids');
  console.log('STEP corroboration dialog honest + citation-bound');

  if (errors.length) throw Error('renderer errors: ' + errors.join('; '));
  fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify({ passed: true, steps: ['web-view', 'deliver-control', 'digest-preview', 'channel-picker', 'delivered-via-channels-seam', 'corroboration-dialog'] }, null, 2));
  app.quit();
}).catch((e) => {
  try { fs.writeFileSync(path.join(root, 'error.txt'), (e && e.stack) || String(e)); } catch { /* root may not exist yet */ }
  console.error(e); app.exit(1);
});