'use strict';
// Alpha contract §4 (slice 1): qualification driver for durable unattended
// execution. Boots the actual installed-app path (electron main + renderer +
// utility runtime) twice over one disposable data root against a REAL local
// model server, then asserts both phase receipts. Never touches production
// services or data; the qualification server is disposable.
//
// Usage:
//   INFERINT_ACCEPTANCE_BASE=http://127.0.0.1:18089 \
//   node scripts/qualify-automation-acceptance.cjs [fresh-dir]
//
// Exit 0 only when BOTH phases pass. Receipts:
//   <root>/data/automation-acceptance-run.json
//   <root>/data/automation-acceptance-restart.json
//   <root>/result.json (this driver's verdict)
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = process.argv[2] || fs.mkdtempSync('/tmp/inferint-acceptance-');
const base = process.env.INFERINT_ACCEPTANCE_BASE || 'http://127.0.0.1:18089';
const electron = require('electron'); // binary path when required outside electron
const harness = path.join(__dirname, '..', 'test', 'automation-acceptance-app.cjs');
const result = {
  schema: 'inferint.automation-acceptance-driver/1',
  root,
  base,
  started: new Date().toISOString(),
  phases: [],
};
const finish = () => {
  result.passed = result.phases.length === 2 && result.phases.every((p) => p.passed);
  result.ended = new Date().toISOString();
  fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify(result, null, 2));
  console.log('ACCEPTANCE_PASSED=' + result.passed);
  if (!result.passed) process.exitCode = 1;
};
(async () => {
  try {
    // Resolve the live model id HERE (plain node) so the electron harness can
    // seed synchronously — main.cjs must load before app-ready fires
    // (protocol.registerSchemesAsPrivileged is order-sensitive).
    const models = await (await fetch(base + '/v1/models', {signal: AbortSignal.timeout(10000)})).json();
    const modelId = models.data?.[0]?.id;
    if (!modelId) throw Error('The live qualification server exposes no model');
    const env = {
      ...process.env,
      TMPDIR: '/tmp',
      DISPLAY: process.env.DISPLAY || ':0',
      XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || '/run/user/' + (process.getuid?.() ?? 1000),
      INFERINT_ACCEPTANCE_DIR: root,
      INFERINT_ACCEPTANCE_BASE: base,
      INFERINT_ACCEPTANCE_MODEL: modelId,
    };
    for (const phase of ['run', 'restart']) {
      env.INFERINT_ACCEPTANCE_PHASE = phase;
      const log = path.join(root, phase + '.log');
      const child = spawnSync(electron, [harness], {
        env,
        stdio: ['ignore', fs.openSync(log, 'a'), fs.openSync(log, 'a')],
        timeout: (phase === 'run' ? 10 : 7) * 60000,
        windowsHide: true,
      });
      const receiptPath = path.join(root, 'data', 'automation-acceptance-' + phase + '.json');
      let receipt = null;
      try {
        receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
      } catch {}
      const passed = child.status === 0 && receipt?.passed === true;
      result.phases.push({
        phase,
        exitCode: child.status,
        signal: child.signal,
        passed,
        receipt: receiptPath,
        error: receipt?.error || (child.error?.message ?? null),
        steps: receipt?.steps?.length ?? 0,
      });
      console.log(JSON.stringify(result.phases.at(-1)));
      if (!passed) break;
    }
  } catch (error) {
    result.error = error.stack || String(error);
  }
  finish();
})();