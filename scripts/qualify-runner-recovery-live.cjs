'use strict';
// Master doc item 2 live acceptance driver: runs the REAL composition root
// (src/main.cjs, via test/runner-recovery-app.cjs) twice against one
// disposable data root — phase 1: production start -> registry adoption ->
// gated crash recovery -> tamper refusal; phase 2: fresh app instance honors
// the persisted registry record. Never touches production state; the owned
// runner is a tiny shebang fixture script, not any model server.
//
// Usage: node scripts/qualify-runner-recovery-live.cjs --run
const { spawn } = require('node:child_process');
const fs = require('node:fs'),
  path = require('node:path');
const repo = path.resolve(__dirname, '..');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const root = path.resolve(
  process.env.INFERINT_RR_ROOT || path.join(repo, '.cache/qual-runner-recovery', stamp),
);
const electron = path.join(repo, 'node_modules/electron/dist/electron');
const fixture = path.join(repo, 'test/runner-recovery-app.cjs');

function strayPids(root) {
  const hits = [];
  for (const pid of require('node:fs').readdirSync('/proc').filter((d) => /^\d+$/.test(d))) {
    if (Number(pid) === process.pid) continue;
    let cmd = '';
    try {
      cmd = require('node:fs').readFileSync('/proc/' + pid + '/cmdline', 'utf8');
    } catch {
      continue;
    }
    if (cmd.includes(root)) hits.push(Number(pid));
  }
  return hits;
}

function runPhase(phase) {
  return new Promise((resolve, reject) => {
    const child = spawn(electron, [fixture], {
      cwd: repo,
      env: {
        ...process.env,
        INFERINT_RR_APP_DIR: root,
        INFERINT_RR_PHASE: String(phase),
        TMPDIR: '/tmp',
        XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || '/run/user/1000',
        WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY || 'wayland-0',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (d) => {
      out += d;
      process.stdout.write(d);
    });
    child.stderr.on('data', (d) => {
      out += d;
    });
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
    }, 300000);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      // Safety: a detached owned runner must never outlive its harness.
      for (const pid of strayPids(root)) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {}
      }
      if (code === 0) resolve(out);
      else reject(Error('phase ' + phase + ' exited ' + code + '\n' + out.slice(-3000)));
    });
  });
}

async function main() {
  if (!process.argv.includes('--run'))
    throw Error('Use --run to authorize the isolated live test');
  fs.mkdirSync(root, { recursive: true });
  console.log('[driver] qual root: ' + root);
  await runPhase(1);
  await runPhase(2);
  const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
  const result = {
    passed: true,
    root,
    at: new Date().toISOString(),
    phases: [...read('phase1.json').phases, ...read('phase2.json').phases],
  };
  fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify(result, null, 2));
  console.log('QUALIFY_RUNNER_RECOVERY_OK ' + path.join(root, 'result.json'));
}
main().catch((e) => {
  console.error(e.stack || String(e));
  process.exitCode = 1;
});