'use strict';
// Live acceptance proof for master-doc item 20 (help layer — tooltips &
// shortcuts), at the OS level: the REAL app runs visible under XWayland
// (--ozone-platform=x11) and real OS key events are injected with xdotool
// (XTEST through window activation — not synthetic KeyboardEvents). The DOM
// verdicts reuse the exact assertions of the 2026-12-24 renderer-level
// verification (test/gui-paths-app.cjs); this proof upgrades the evidence
// class from renderer-level dispatch to real OS key injection.
//   H1  Alt+3 opens the dashboard view (Alt+1 returns)
//   H2  Ctrl+/ flips the persisted tooltip setting (and back)
//   H3  Shift+? opens the registry-built shortcut guide
//   H4  Ctrl+Shift+N creates a new conversation (state.json ground truth)
//   H5  the tooltip setting persists across a full app restart
// Run via run-help-layer-os-proof.sh. The resident lifeline is never touched.
const { spawn, execFileSync, execSync } = require('node:child_process');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');

const repo = path.resolve(__dirname, '..');
const now = () => new Date().toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PORT = Number(process.env.INFERINT_HELP_PORT || 18504);
const CDP = Number(process.env.INFERINT_HELP_CDP || 9351);
const LIFELINE_PORT = 8084;
const LLAMA = process.env.INFERINT_LLAMA || path.join(os.homedir(), '.cache/vision-linux/llama-b11960/llama-server');
const MODEL = process.env.INFERINT_MODEL || path.join(os.homedir(), '.cache/local-models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf');
const MODEL_ID = 'qwen3-4b-instruct-2507-q4_k_m';
const CONN_ID = 'help-layer-local';
const BASE = 'http://127.0.0.1:' + PORT;
const TIP_KEY = 'inferint.ui.tooltips.v1';

function log(line) {
  process.stdout.write('[' + now() + '] ' + line + '\n');
}

// Orphan guard: spawned children are killed even when boot fails before the
// normal teardown (the FATAL path below).
const orphans = [];

async function freePort(port) {
  const net = await import('node:net');
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.once('listening', () => s.close(() => resolve(true)));
    s.listen(port, '127.0.0.1');
  });
}

function findInferintWindow() {
  // Real X11 window of the running app (title "Inferint").
  const out = execSync('xdotool search --name "^Inferint$" || true', { encoding: 'utf8' });
  const ids = out.trim().split('\n').filter(Boolean);
  return ids.length ? ids[ids.length - 1] : null;
}

async function bootApp(ROOT, DATA, CDP_PORT) {
  const electron = path.join(repo, 'node_modules/electron/dist/electron');
  const appEnv = {
    ...process.env,
    INFERINT_DATA_DIR: DATA,
    DISPLAY: process.env.DISPLAY || ':0',
    XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || '/run/user/' + process.getuid(),
    WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY || 'wayland-0',
    DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS || 'unix:path=/run/user/' + process.getuid() + '/bus',
  };
  // Visible window under XWayland so xdotool can inject REAL OS keys.
  const app = spawn(electron, ['.', '--ozone-platform=x11', '--disable-dev-shm-usage', '--remote-debugging-port=' + CDP_PORT], {
    cwd: repo, stdio: ['ignore', 'ignore', 'pipe'], env: appEnv,
  });
  let appStderr = '';
  app.stderr.on('data', (d) => { appStderr += d.toString(); if (appStderr.length > 20000) appStderr = appStderr.slice(-20000); });
  const appDead = () => app.exitCode !== null;
  let appUp = false;
  for (let i = 0; i < 120; i++) {
    if (appDead()) throw Error('app exited during boot (code ' + app.exitCode + '): ' + appStderr.slice(-2000));
    try { const r = await fetch('http://127.0.0.1:' + CDP_PORT + '/json/version'); if (r.ok) { appUp = true; break; } } catch {}
    await sleep(1000);
  }
  if (!appUp) throw Error('app CDP endpoint never came up: ' + appStderr.slice(-2000));
  orphans.push(app);
  return { app, appDead, getStderr: () => appStderr };
}

async function main() {
  if (!process.argv.includes('--run')) throw Error('Use --run');
  // XWayland auth cookie: the session env can hold a stale cookie path after
  // an XWayland restart; prefer an existing mutter cookie file.
  {
    const ok = (p) => { try { return p && fs.statSync(p); } catch { return false; } };
    if (!ok(process.env.XAUTHORITY)) {
      const dir = '/run/user/' + process.getuid();
      const files = fs.readdirSync(dir)
        .filter((f) => f.startsWith('.mutter-Xwaylandauth.'))
        .map((f) => path.join(dir, f))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
      if (files.length) { process.env.XAUTHORITY = files[0]; log('XAUTHORITY auto-selected: ' + files[0]); }
    }
  }
  if (PORT === LIFELINE_PORT || CDP === LIFELINE_PORT) throw Error('Refusing to use the lifeline port');
  if (!(await freePort(PORT))) throw Error('Port ' + PORT + ' is busy');
  if (!(await freePort(CDP))) throw Error('CDP port ' + CDP + ' is busy');

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const ROOT = path.join(repo, '.cache/help-layer-os', stamp);
  const DATA = path.join(ROOT, 'data');
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });

  const revision = {
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo }).toString().trim(),
    dirty: execFileSync('git', ['status', '--porcelain'], { cwd: repo }).toString().trim().length > 0,
    branch: execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repo }).toString().trim(),
  };
  log('proof root: ' + ROOT);
  log('revision: ' + revision.commit.slice(0, 12) + (revision.dirty ? ' (DIRTY)' : ''));

  // ---- dedicated runner (needed only so the seeded connection is healthy) --
  const runner = spawn(LLAMA, [
    '--model', MODEL, '--host', '127.0.0.1', '--port', String(PORT),
    '--ctx-size', '2048', '--parallel', '1', '--reasoning', 'off',
    '--cache-ram', '0', '--ctx-checkpoints', '0', '--slots', '--perf',
  ], { stdio: 'ignore' });
  const teardown = [];
  const killTree = async (child, label) => {
    try {
      if (child && child.exitCode === null) {
        child.kill('SIGTERM');
        for (let i = 0; i < 20 && child.exitCode === null; i++) await sleep(250);
        if (child.exitCode === null) child.kill('SIGKILL');
      }
    } catch (e) { log('teardown ' + label + ': ' + e.message); }
  };
  teardown.push(() => killTree(runner, 'runner'));
  orphans.push(runner);
  let healthy = false;
  for (let i = 0; i < 90; i++) {
    try { const r = await fetch(BASE + '/health'); if (r.ok) { healthy = true; break; } } catch {}
    await sleep(1000);
  }
  if (!healthy) throw Error('dedicated runner did not become healthy on ' + BASE);
  log('dedicated runner healthy');

  let modelId = MODEL_ID;
  try {
    const mj = await (await fetch(BASE + '/v1/models')).json();
    const live = mj.models && mj.models[0] && (mj.models[0].id || mj.models[0].name);
    if (typeof live === 'string' && live.length) modelId = live;
  } catch {}

  // ---- seed (proven shape) --------------------------------------------------
  const approved = {
    endpoint: { base: BASE, scope: 'loopback', port: PORT },
    runner: { models: [{ id: modelId }] },
    process: { pid: { value: null } },
    approved: true,
    approvedAt: now(),
  };
  fs.writeFileSync(path.join(DATA, 'state.json'), JSON.stringify({
    connections: [{
      id: CONN_ID, base: BASE, kind: 'openai-compatible', protocolHint: 'auto', protocol: 'openai',
      models: [{ id: modelId, metadata: null, advertised: { reasoning: false, context_length: 2048, limits: { max_output_tokens: 512 } }, context: null, loaded: null }],
      status: { state: 'idle' },
    }],
    chats: [], profiles: [], extensions: { files: false, web: false },
    recovery: true, environment: { approved },
  }, null, 2));
  fs.mkdirSync(path.join(ROOT, 'environment'), { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(ROOT, 'environment', 'approved.json'), JSON.stringify(approved, null, 2));

  const started = now();
  const startedMs = Date.now();
  const phases = [];
  const phase = (name, ok, detail) => {
    phases.push({ name, ok, detail, at: now() });
    log((ok ? 'PASS ' : 'FAIL ') + name + ' — ' + detail);
  };
  let passed = true;

  // ---- CDP helper ------------------------------------------------------------
  const makeEval = (cdpPort) => {
    let ws = null, msgId = 0;
    const pending = new Map();
    const connect = async () => {
      const list = await (await fetch('http://127.0.0.1:' + cdpPort + '/json/list')).json();
      const page = list.find((t) => t.type === 'page');
      if (!page) throw Error('no CDP page target');
      ws = new WebSocket(page.webSocketDebuggerUrl);
      ws.onmessage = (ev) => {
        const m = JSON.parse(ev.data);
        if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
      };
      await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(Error('cdp ws error')); });
    };
    return async (expression, timeoutMs = 60000) => {
      if (!ws || ws.readyState !== 1) await connect();
      const id = ++msgId;
      const p = new Promise((resolve) => pending.set(id, resolve));
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, timeout: timeoutMs } }));
      const m = await Promise.race([p, sleep(timeoutMs + 5000).then(() => ({ timeout: true }))]);
      if (m.timeout) throw Error('CDP evaluate timed out');
      if (m.error) throw Error('CDP error: ' + JSON.stringify(m.error).slice(0, 300));
      const r = m.result && m.result.result;
      if (m.result && m.result.exceptionDetails)
        throw Error('renderer exception: ' + JSON.stringify(m.result.exceptionDetails).slice(0, 400));
      return r ? r.value : undefined;
    };
  };

  const sendKey = async (combo) => {
    // Real OS-level injection: activate the window, then XTEST key events.
    const winId = findInferintWindow();
    if (!winId) throw Error('no Inferint X11 window found for key injection');
    execSync(`xdotool windowactivate --sync ${winId}`, { stdio: 'ignore' });
    await sleep(300);
    execSync(`xdotool key ${combo}`, { stdio: 'ignore' });
  };
  const waitFor = async (evaluate, expr, timeoutMs = 20000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try { if (await evaluate(expr) === true) return true; } catch {}
      await sleep(500);
    }
    return false;
  };

  let app = null;
  try {
    // ---- boot 1: visible XWayland window ------------------------------------
    const b1 = await bootApp(ROOT, DATA, CDP);
    app = b1.app;
    teardown.push(() => killTree(app, 'app1'));
    const evaluate = makeEval(CDP);
    let booted = false;
    for (let i = 0; i < 60; i++) {
      if (b1.appDead()) throw Error('app died while renderer booted: ' + b1.getStderr().slice(-2000));
      try {
        const ok = await evaluate(`typeof api === 'object' && typeof api.call === 'function'`);
        if (ok === true) { booted = true; break; }
      } catch {}
      await sleep(1000);
    }
    if (!booted) throw Error('renderer bridge never came up');
    const winId = findInferintWindow();
    if (!winId) throw Error('app booted but no X11 window found (is XWayland running?)');
    log('real app visible under XWayland, window ' + winId + ', CDP on ' + CDP);

    // ---- H1: Alt+3 / Alt+1 view switching via REAL OS keys --------------------
    await sendKey('alt+3');
    const dash = await waitFor(evaluate, `!document.getElementById('view-health').hidden && document.getElementById('view-chat').hidden`);
    phase('H1 alt3-dashboard', dash, dash ? 'real OS Alt+3 opened the dashboard view' : 'Alt+3 did not switch views');
    await sendKey('alt+1');
    const chat = await waitFor(evaluate, `!document.getElementById('view-chat').hidden && document.getElementById('view-health').hidden`);
    phase('H1 alt1-chat', chat, chat ? 'real OS Alt+1 returned to chat' : 'Alt+1 did not switch back');

    // ---- H2: Ctrl+/ flips the persisted tooltip setting -----------------------
    const before = await evaluate(`localStorage.getItem(${JSON.stringify(TIP_KEY)})`);
    await sendKey('ctrl+slash');
    const flipped = await waitFor(evaluate, `localStorage.getItem(${JSON.stringify(TIP_KEY)}) !== ${JSON.stringify(before)}`);
    const after = await evaluate(`localStorage.getItem(${JSON.stringify(TIP_KEY)})`);
    const h2ok = flipped && after !== before;
    phase('H2 tooltip-toggle', h2ok, 'before=' + JSON.stringify(before) + ' after=' + JSON.stringify(after));
    await sendKey('ctrl+slash'); // restore
    await sleep(500);

    // ---- H3: Shift+? opens the registry-built guide ---------------------------
    await sendKey('shift+question');
    const guide = await waitFor(evaluate, `(() => { const d = document.getElementById('shortcut-guide'); return !!d && d.open === true; })()`);
    phase('H3 shortcut-guide', guide, guide ? 'real OS Shift+? opened the registry-built guide' : 'Shift+? did not open the guide');
    if (guide) await evaluate(`document.getElementById('shortcut-guide').close()`);

    // ---- H4: Ctrl+Shift+N creates a conversation (state.json ground truth) ----
    const readState = () => JSON.parse(fs.readFileSync(path.join(DATA, 'state.json'), 'utf8'));
    const chatsBefore = (readState().chats || []).length;
    await sendKey('ctrl+shift+n');
    // poll state.json directly (renderer may batch)
    let chatsAfter = chatsBefore;
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      chatsAfter = (readState().chats || []).length;
      if (chatsAfter > chatsBefore) break;
      await sleep(1000);
    }
    phase('H4 new-conversation', chatsAfter > chatsBefore, 'chats ' + chatsBefore + ' -> ' + chatsAfter + ' after real OS Ctrl+Shift+N');

    // ---- H5: tooltip setting persists across a full restart -------------------
    // Set the setting explicitly, restart the app on the same root, verify.
    await evaluate(`localStorage.setItem(${JSON.stringify(TIP_KEY)}, 'false')`);
    await sleep(1000);
    const stopped = new Promise((resolve) => app.once('exit', resolve));
    app.kill('SIGTERM');
    await stopped;
    log('app restarted for the persistence check');
    const b2 = await bootApp(ROOT, DATA, CDP + 1);
    app = b2.app;
    teardown.push(() => killTree(app, 'app2'));
    const evaluate2 = makeEval(CDP + 1);
    booted = false;
    for (let i = 0; i < 60; i++) {
      if (b2.appDead()) throw Error('app died on restart: ' + b2.getStderr().slice(-2000));
      try {
        const ok = await evaluate2(`typeof api === 'object' && typeof api.call === 'function'`);
        if (ok === true) { booted = true; break; }
      } catch {}
      await sleep(1000);
    }
    if (!booted) throw Error('renderer bridge never came up after restart');
    const persisted = await evaluate2(`localStorage.getItem(${JSON.stringify(TIP_KEY)})`);
    const h5ok = persisted === 'false';
    phase('H5 tooltip-persistence', h5ok, 'setting after full restart: ' + JSON.stringify(persisted) + ' (expected "false")');

    passed = phases.every((p) => p.ok);
  } catch (e) {
    passed = false;
    phase('fatal', false, String(e && e.message ? e.message : e).slice(0, 300));
  } finally {
    const receipt = {
      schema: 'inferint.help-layer-os-receipt/1',
      item: 20,
      title: 'Help layer — OS-level key injection proof',
      revision,
      configuration: {
        runner: LLAMA, model: MODEL, modelId, port: PORT, cdpPort: CDP,
        isolation: 'dedicated runner + isolated data root; resident lifeline (:8084) untouched',
        app: 'real Electron app, VISIBLE window under XWayland (--ozone-platform=x11)',
        injection: 'xdotool XTEST key events through real window activation (not synthetic KeyboardEvents)',
        domAssertions: 'identical to test/gui-paths-app.cjs (2026-12-24 renderer-level verification)',
      },
      platform: { os: os.platform() + ' ' + os.release(), arch: os.arch(), hostname: os.hostname(), node: process.version, display: process.env.DISPLAY || ':0' },
      run: { started, finished: now(), durationMs: Date.now() - startedMs },
      phases,
      passed,
      scope: 'OS-level key injection on this box\'s XWayland session. Coverage audit (100% tooltip coverage) and shortcut registry integrity are pinned by test/ui-help.test.cjs and test/shortcuts.test.cjs in the coding gate.',
    };
    fs.mkdirSync(ROOT, { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'receipt.json'), JSON.stringify(receipt, null, 2));
    log('receipt: ' + path.join(ROOT, 'receipt.json'));
    for (const t of teardown) await t();
    log(passed ? 'HELP_LAYER_OS_OK' : 'HELP_LAYER_OS_FAILED');
    process.exitCode = passed ? 0 : 1;
  }
}

main().catch(async (e) => {
  log('FATAL: ' + (e && e.message ? e.message : e));
  for (const o of orphans) { try { if (o && o.exitCode === null) o.kill('SIGKILL'); } catch {} }
  process.exitCode = 1;
});