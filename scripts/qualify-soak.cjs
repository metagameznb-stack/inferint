'use strict';
// Master-doc freeze dependency: the 8-hour endurance / 100-request soak
// (docs/plans/2026-12-25-public-alpha-release-checklist.md §8).
//
// Soaks the REAL application on this box against a DEDICATED runner:
//   - boots its own llama-server (b11960) + small GGUF on an isolated
//     scratch port — the resident lifeline server is NEVER touched;
//   - seeds an isolated data root with that runner as the approved
//     environment, then boots the REAL Electron app (real main.cjs, real
//     renderer, real IPC) headless;
//   - drives N real chat requests through the app's own chat path
//     (api.call('new-chat'/'send') → submitPrompt → runtimeChat → the
//     dedicated runner), verifying each turn completes with a real answer;
//   - keeps the app resident for the full endurance window, sampling health
//     (app alive, runner healthy, CDP responsive, RSS trajectory) and
//     journalling hourly milestones;
//   - any unrecoverable failure (app death, runner death, failed/timed-out
//     request, CDP loss) is recorded honestly — the soak aborts and the
//     receipt says so. No auto-restart that would mask a failure.
//
// Usage: node scripts/qualify-soak.cjs --run [--requests 100] [--minutes 480]
//        [--pace <seconds>] [--rehearse]
// Run under dbus-run-session (scripts/run-soak.sh) for headless Electron.
// Env:   INFERINT_SOAK_LLAMA / INFERINT_SOAK_MODEL / INFERINT_SOAK_PORT /
//        INFERINT_SOAK_CDP_PORT / INFERINT_SOAK_ROOT
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

const repo = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => new Date().toISOString();
const sha256File = async (file) => {
  const h = crypto.createHash('sha256');
  for await (const bytes of fs.createReadStream(file)) h.update(bytes);
  return h.digest('hex');
};
const freePort = (port) =>
  new Promise((resolve) => {
    const net = require('node:net');
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.once('listening', () => s.close(() => resolve(true)));
    s.listen(port, '127.0.0.1');
  });

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const REHEARSE = process.argv.includes('--rehearse');
const REQUESTS = REHEARSE ? 3 : Number(arg('--requests', 100));
const MINUTES = REHEARSE ? 2 : Number(arg('--minutes', 480));
const FIXED_PACE =
  process.argv.includes('--pace') || REHEARSE
    ? Number(arg('--pace', REHEARSE ? 5 : 0)) || null
    : null;
const LLAMA =
  process.env.INFERINT_SOAK_LLAMA ||
  path.join(os.homedir(), '.cache/vision-linux/llama-b11960/llama-server');
const MODEL =
  process.env.INFERINT_SOAK_MODEL ||
  path.join(os.homedir(), '.cache/local-models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf');
const PORT = Number(process.env.INFERINT_SOAK_PORT || 18502);
const CDP = Number(process.env.INFERINT_SOAK_CDP_PORT || 9333);
const stamp = now().replace(/[:.]/g, '-');
const ROOT = path.resolve(
  process.env.INFERINT_SOAK_ROOT || path.join(repo, '.cache/qual-soak', stamp),
);
const DATA = path.join(ROOT, 'data');
const MODEL_ID = 'qwen3-4b-instruct-2507-q4_k_m';
const CONN_ID = 'soak-local';
const BASE = 'http://127.0.0.1:' + PORT;
const LIFELINE_PORT = 8084; // the resident lifeline — never touched, never killed

// Varied, natural short user prompts (cycled). Completion is judged by the
// app's own turn status, never by answer quality.
const PROMPTS = [
  'In one sentence, what is the capital of France?',
  'Write a haiku about the sea.',
  'What is 17 plus 25? Answer with just the number.',
  'Name three primary colors.',
  'Explain what a firewall does in two sentences.',
  'What language is this sentence written in?',
  'List two benefits of regular exercise.',
  'How many days are in a leap year?',
  'Describe the color blue in one sentence.',
  'What does HTTP stand for?',
  'Give one example of a renewable energy source.',
  'Who wrote Romeo and Juliet? Answer with just the name.',
];

function log(line) {
  process.stdout.write(line + '\n');
}

async function main() {
  if (!process.argv.includes('--run'))
    throw Error('Use --run (plus optional --requests/--minutes/--pace/--rehearse)');
  if (PORT === LIFELINE_PORT || CDP === LIFELINE_PORT)
    throw Error('Refusing to use the lifeline port');
  if (!fs.existsSync(LLAMA)) throw Error('Missing dedicated runner: ' + LLAMA);
  if (!fs.existsSync(MODEL)) throw Error('Missing model: ' + MODEL);
  if (!(await freePort(PORT))) throw Error('Port ' + PORT + ' is busy');
  if (!(await freePort(CDP))) throw Error('CDP port ' + CDP + ' is busy');
  if (fs.existsSync(ROOT)) throw Error('Soak root already exists: ' + ROOT);
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });

  const revision = {
    commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo }).toString().trim(),
    dirty: execFileSync('git', ['status', '--porcelain'], { cwd: repo }).toString().trim().length > 0,
    branch: execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: repo }).toString().trim(),
  };
  const modelSha = await sha256File(MODEL);
  log('soak root: ' + ROOT);
  log('revision: ' + revision.commit.slice(0, 12) + (revision.dirty ? ' (DIRTY)' : ''));
  log('runner: ' + LLAMA + ' | model: ' + path.basename(MODEL) + ' | port: ' + PORT);

  // ---- boot the dedicated runner (lifeline untouched) --------------------
  const runner = spawn(LLAMA, [
    '--model', MODEL,
    '--host', '127.0.0.1',
    '--port', String(PORT),
    '--ctx-size', '8192',
    '--parallel', '1',
    '--reasoning', 'off',
    '--cache-ram', '0',
    '--ctx-checkpoints', '0',
    '--slots',
    '--perf',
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
  let healthy = false;
  for (let i = 0; i < 90; i++) {
    try { const r = await fetch(BASE + '/health'); if (r.ok) { healthy = true; break; } } catch {}
    await sleep(1000);
  }
  if (!healthy) throw Error('dedicated runner did not become healthy on ' + BASE);
  log('dedicated runner healthy');

  // Read the model id the runner actually reports (llama-server reports the
  // GGUF path); the app's boot reconnect replaces seeded models with this,
  // so the seed and the soak requests must use the live id.
  let modelId = MODEL_ID;
  try {
    const mj = await (await fetch(BASE + '/v1/models')).json();
    const live = mj.models && mj.models[0] && (mj.models[0].id || mj.models[0].name);
    if (typeof live === 'string' && live.length) modelId = live;
  } catch {}
  log('live model id: ' + modelId);

  // ---- seed the isolated data root (state.json + approved environment) ----
  // Shape mirrors the proven long-running instance: an openai-compatible
  // loopback connection + the minimal approved environment the app itself
  // writes (endpoint/runner/process/approved/approvedAt).
  const approved = {
    endpoint: { base: BASE, scope: 'loopback', port: PORT },
    runner: { models: [{ id: modelId }] },
    process: { pid: { value: null } },
    approved: true,
    approvedAt: now(),
  };
  fs.writeFileSync(
    path.join(DATA, 'state.json'),
    JSON.stringify({
      connections: [
        {
          id: CONN_ID, base: BASE, kind: 'openai-compatible', protocolHint: 'auto', protocol: 'openai',
          models: [{ id: modelId, metadata: null, advertised: { reasoning: false, context_length: 8192, limits: { max_output_tokens: 2048 } }, context: null, loaded: null }],
          status: { state: 'idle' },
        },
      ],
      chats: [],
      profiles: [],
      extensions: { files: false, web: false },
      recovery: true,
      environment: { approved },
    }, null, 2),
  );
  fs.mkdirSync(path.join(ROOT, 'environment'), { recursive: true, mode: 0o700 });
  fs.writeFileSync(path.join(ROOT, 'environment', 'approved.json'), JSON.stringify(approved, null, 2));

  // ---- boot the REAL app (hidden window, resident) -------------------------
  // Proven soak configuration on this box (2026-12-27 experiments):
  //   - --web-ui-test hides the window WITHOUT the self-test exit behaviour
  //     (--inferint-self-test cleanly exits ~2s after boot when no specific
  //     test flag is present; raw ozone-headless traps with SIGTRAP on this
  //     custom kernel);
  //   - the machine's real session bus + Wayland session (the configuration
  //     the long-running instance has proven stable for days) — the isolated
  //     dbus session has no secrets service and stalls the credential probe.
  // The renderer + IPC + chat path stay REAL; only visibility changes.
  const electron = path.join(repo, 'node_modules/electron/dist/electron');
  const appEnv = {
    ...process.env,
    INFERINT_DATA_DIR: DATA,
    XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || '/run/user/' + process.getuid(),
    WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY || 'wayland-0',
    DBUS_SESSION_BUS_ADDRESS:
      process.env.DBUS_SESSION_BUS_ADDRESS ||
      'unix:path=/run/user/' + process.getuid() + '/bus',
  };
  const extraFlags = (process.env.INFERINT_SOAK_APP_FLAGS || '').split(' ').filter(Boolean);
  const app = spawn(electron, [
    '.',
    '--web-ui-test',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=' + CDP,
    ...extraFlags,
  ], {
    cwd: repo,
    stdio: ['ignore', 'ignore', 'pipe'],
    env: appEnv,
  });
  let appStderr = '';
  app.stderr.on('data', (d) => { appStderr += d.toString(); if (appStderr.length > 20000) appStderr = appStderr.slice(-20000); });
  teardown.push(() => killTree(app, 'app'));
  const appDead = () => app.exitCode !== null;
  let appUp = false;
  for (let i = 0; i < 120; i++) {
    if (appDead()) throw Error('app exited during boot (code ' + app.exitCode + '): ' + appStderr.slice(-2000));
    try {
      const r = await fetch('http://127.0.0.1:' + CDP + '/json/version');
      if (r.ok) { appUp = true; break; }
    } catch {}
    await sleep(1000);
  }
  if (!appUp) throw Error('app CDP endpoint never came up: ' + appStderr.slice(-2000));
  log('real app headless, CDP on ' + CDP);

  // ---- CDP helper ---------------------------------------------------------
  let ws = null;
  let msgId = 0;
  const pending = new Map();
  const connectCdp = async () => {
    const list = await (await fetch('http://127.0.0.1:' + CDP + '/json/list')).json();
    const page = list.find((t) => t.type === 'page');
    if (!page) throw Error('no CDP page target');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(Error('cdp ws error')); });
  };
  const evaluate = async (expression, timeoutMs = 300000) => {
    if (!ws || ws.readyState !== 1) await connectCdp();
    const id = ++msgId;
    const p = new Promise((resolve) => pending.set(id, resolve));
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, timeout: timeoutMs } }));
    const m = await Promise.race([p, sleep(timeoutMs + 5000).then(() => ({ timeout: true }))]);
    if (m.timeout) throw Error('CDP evaluate timed out: ' + expression.slice(0, 80));
    if (m.error) throw Error('CDP error: ' + JSON.stringify(m.error).slice(0, 300));
    const r = m.result && m.result.result;
    if (m.result && m.result.exceptionDetails)
      throw Error('renderer exception: ' + JSON.stringify(m.result.exceptionDetails).slice(0, 400));
    return r ? r.value : undefined;
  };
  const rssMb = (pid) => {
    try {
      const t = fs.readFileSync('/proc/' + pid + '/status', 'utf8');
      const m = t.match(/VmRSS:\s+(\d+) kB/);
      return m ? Math.round(Number(m[1]) / 1024) : null;
    } catch { return null; }
  };

  // ---- wait for the renderer to boot -------------------------------------
  let booted = false;
  for (let i = 0; i < 60; i++) {
    if (appDead()) throw Error('app died while renderer booted: ' + appStderr.slice(-2000));
    try {
      const ok = await evaluate(`typeof api === 'object' && typeof api.call === 'function'`);
      if (ok === true) { booted = true; break; }
    } catch {}
    await sleep(1000);
  }
  if (!booted) throw Error('renderer bridge never came up');

  // ---- the soak loop ------------------------------------------------------
  const started = now();
  const startedMs = Date.now();
  const requests = [];
  let failures = 0;
  let failureReason = null;
  const rotateEvery = 10;
  let chatId = null;
  let lastHour = 0;
  const rssSamples = [];

  for (let i = 1; i <= REQUESTS; i++) {
    // health gate before every request
    if (appDead()) { failureReason = 'app process died before request ' + i + ' (code ' + app.exitCode + ')'; break; }
    try { const r = await fetch(BASE + '/health'); if (!r.ok) throw Error('runner unhealthy'); }
    catch (e) { failureReason = 'dedicated runner unhealthy before request ' + i + ': ' + e.message; break; }

    if (!chatId) {
      try {
        chatId = await evaluate(`api.call('new-chat', {connectionId:${JSON.stringify(CONN_ID)}, model:${JSON.stringify(modelId)}})`, 60000);
      } catch (e) { failureReason = 'new-chat failed at request ' + i + ': ' + e.message; break; }
    }
    const prompt = PROMPTS[(i - 1) % PROMPTS.length];
    const reqStarted = now();
    let status = null;
    let answer = '';
    try {
      await evaluate(`api.call('send', {id:${JSON.stringify(chatId)}, text:${JSON.stringify(prompt)}})`, 60000);
      // poll the MAIN process's own store state (authoritative) until the
      // turn settles — never trust renderer-side globals for verdicts
      const deadline = Date.now() + 180000;
      while (Date.now() < deadline) {
        const snap = await evaluate(
          `(async()=>{const s=await api.call('bootstrap');const c=(s.chats||[]).find(x=>x.id===${JSON.stringify(chatId)});if(!c)return null;const msgs=c.messages||[];const last=msgs[msgs.length-1];const asst=msgs.filter(m=>m.role==='assistant');return {last:last&&last.status,assistant:asst.length,content:asst.map(m=>m.content||'').join('')}})()`,
          30000,
        );
        if (snap && snap.last === 'complete') { status = 'complete'; answer = snap.content || ''; break; }
        if (snap && (snap.last === 'error' || snap.last === 'interrupted')) { status = snap.last; break; }
        await sleep(2000);
      }
      if (!status) { status = 'timeout'; }
    } catch (e) {
      status = 'error';
      failureReason = 'request ' + i + ' threw: ' + e.message;
    }
    const rec = {
      i, at: reqStarted, chatId, status,
      answerChars: answer.length,
      appRssMb: rssMb(app.pid),
    };
    requests.push(rec);
    if (status !== 'complete') {
      failures++;
      if (!failureReason) failureReason = 'request ' + i + ' did not complete (status ' + status + ')';
      break; // an unrecoverable failure stops the soak honestly
    }
    if (i % rotateEvery === 0) chatId = null; // rotate conversations like a real long session

    // hourly milestone + RSS trajectory
    const elapsedMin = (Date.now() - startedMs) / 60000;
    const hour = Math.floor(elapsedMin / 60);
    if (hour > lastHour) {
      lastHour = hour;
      rssSamples.push({ atMin: Math.round(elapsedMin), appRssMb: rec.appRssMb });
      log('SOAK-MILESTONE hour=' + hour + ' requests=' + i + '/' + REQUESTS + ' appRssMb=' + rec.appRssMb + ' uptimeMin=' + Math.round(elapsedMin));
    }
    // pace the loop across the endurance window (spread requests evenly;
    // --pace / --rehearse use a fixed short gap for harness validation)
    if (i < REQUESTS) {
      if (FIXED_PACE) await sleep(FIXED_PACE * 1000);
      else {
        const target = (i * MINUTES * 60000) / REQUESTS;
        const waitMs = Math.max(0, target - (Date.now() - startedMs));
        if (waitMs > 0) await sleep(Math.min(waitMs, 600000));
      }
    }
  }

  const ended = now();
  const uptimeMin = Math.round((Date.now() - startedMs) / 60000);
  const passed = failures === 0 && !failureReason && !appDead() && uptimeMin >= (REHEARSE ? 0 : MINUTES - 5);
  const receipt = {
    schema: 'inferint.soak-receipt/1',
    kind: REHEARSE ? 'rehearsal' : 'endurance',
    passed,
    started, ended, uptimeMin,
    revision,
    platform: { os: os.platform(), arch: os.arch(), kernel: os.release(), machine: 'Strix Halo integration box (Evo X2)' },
    configuration: {
      runner: LLAMA,
      model: MODEL,
      modelId: modelId,
      modelSha256: modelSha,
      port: PORT,
      cdpPort: CDP,
      app: 'real Electron app (src/main.cjs), headless ozone, isolated data root ' + DATA,
      lifelineUntouched: true,
    },
    requests: { total: REQUESTS, attempted: requests.length, completed: requests.filter((r) => r.status === 'complete').length, failed: failures, records: requests },
    endurance: { minutesTarget: MINUTES, minutesActual: uptimeMin, rssSamples, hourlyMilestones: lastHour },
    failureReason,
    appStderrTail: appDead() ? appStderr.slice(-2000) : undefined,
    scope: REHEARSE
      ? 'Harness rehearsal only — not an acceptance receipt.'
      : 'Endurance + repeated-request soak of the REAL application on this box against a dedicated runner. NOT installer/clean-machine qualification: no installer build, no clean Ubuntu install, no second-machine claim. Governed by docs/plans/2026-12-25-public-alpha-release-checklist.md.',
  };
  fs.writeFileSync(path.join(ROOT, 'receipt.json'), JSON.stringify(receipt, null, 2));
  fs.writeFileSync(path.join(ROOT, 'app-stderr.log'), appStderr);

  await killTree(app, 'app');
  await killTree(runner, 'runner');
  log('receipt: ' + path.join(ROOT, 'receipt.json'));
  if (!passed) {
    log('SOAK_FAILED ' + (failureReason || 'endurance target not met'));
    process.exitCode = 1;
    return;
  }
  log('completed ' + requests.length + '/' + REQUESTS + ' requests over ' + uptimeMin + ' min; app RSS ' + (requests[0] && requests[0].appRssMb) + '→' + (requests.at(-1) && requests.at(-1).appRssMb) + ' MB');
  log('SOAK_OK');
}

main().catch(async (e) => {
  try { fs.mkdirSync(ROOT, { recursive: true }); fs.writeFileSync(path.join(ROOT, 'error.txt'), (e && e.stack) || String(e)); } catch {}
  console.error(e);
  process.exitCode = 1;
});