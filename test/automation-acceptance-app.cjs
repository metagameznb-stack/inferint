'use strict';
// Alpha contract §4 (slice 1): live acceptance driver for durable unattended
// execution. Actual main/preload/renderer + utility runtime + a REAL local
// model server (no fixture responses). Two phases over one data root:
//   run     — create a real scheduled task through the production Automations
//             service, fire it, observe claim → canonical-task association →
//             execution → settlement → inbox receipt, then cancel an active run.
//   restart — reopen the same data root; T06 reconciliation runs at startup;
//             assert no effect was duplicated, replayed or lost.
// Launched twice by scripts/qualify-automation-acceptance.cjs. Receipts land
// in <data>/automation-acceptance-<phase>.json.
//
// Everything here is SYNCHRONOUS up to require('../src/main.cjs'): Electron's
// app-ready fires as soon as the loop starts, and main.cjs calls
// protocol.registerSchemesAsPrivileged at load — seeding after app-ready
// throws. The wrapper resolves the live model id and passes it via env.
const {app} = require('electron'), fs = require('node:fs'), path = require('node:path');
const root = process.env.INFERINT_ACCEPTANCE_DIR;
const phase = process.env.INFERINT_ACCEPTANCE_PHASE || 'run';
if (!root) throw Error('Set INFERINT_ACCEPTANCE_DIR');
const modelId = process.env.INFERINT_ACCEPTANCE_MODEL;
if (!modelId) throw Error('Set INFERINT_ACCEPTANCE_MODEL (the wrapper resolves it from the live server)');
const base = process.env.INFERINT_ACCEPTANCE_BASE || 'http://127.0.0.1:18089';
const dataDir = path.join(root, 'data');
if (phase === 'run') {
  if (fs.existsSync(dataDir)) throw Error('Choose a fresh INFERINT_ACCEPTANCE_DIR for the run phase (data already exists)');
  fs.mkdirSync(dataDir, {recursive: true});
} else if (!fs.existsSync(dataDir)) throw Error('The restart phase needs the run phase data root');
process.env.INFERINT_DATA_DIR = dataDir;
const fail = error => {
  try {
    fs.mkdirSync(dataDir, {recursive: true});
    fs.writeFileSync(path.join(root, 'harness-error.txt'), error.stack || String(error));
  } catch {}
  app.exit(1);
};
process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);
try {
  const {Store} = require('../src/core.cjs');
  const store = new Store(dataDir);
  store.state.advancedMode = true;
  if (!store.state.connections?.length) {
    // 8192: the app's system prompt + tool schemas need ~6650 tokens per turn;
    // 4096 fails the production context-budget check before any model call.
    store.state.connections = [{id: 'live-qualification', base, kind: 'generic', models: [{id: modelId}], context: 8192}];
    const chat = store.newChat('live-qualification', modelId);
    chat.title = 'Acceptance source conversation';
    store.save();
  }
  process.argv.push('--inferint-self-test', '--automation-acceptance-self-test');
  if (phase === 'restart') process.argv.push('--acceptance-restart');
  require('../src/main.cjs');
} catch (error) {fail(error);}
setTimeout(() => fail(Error('Acceptance phase timed out')), (phase === 'run' ? 9 : 6) * 60000).unref();