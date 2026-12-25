'use strict';
// Master doc item 14 live acceptance: the FULL coding definition-of-done
// against a REAL dedicated runner (llama-server + a small GGUF) on a scratch
// port.
//
// Verifies the item 14 "done" bar with ACTUAL work, not fixtures:
//   1. a real project modification — planned, coded, tested, diffed, surfaced
//      in chat: the model really reads, edits and verifies a fixture project;
//   2. mid-run crash recovery — the run is killed mid-flight (SIGKILL after a
//      durable write) and a resumed run recovers from the durable state;
//   3. no duplicate effects — the recovered run leaves the project in the
//      correct state exactly once (hash-guarded writes, single completion).
//
// The resident lifeline inference server is NEVER touched: this driver boots
// its own dedicated runner on an isolated scratch port and tears it down in
// a finally block. It is opt-in (--run) and is not part of the default gate.
//
// Usage: node scripts/qualify-coding-dod-live.cjs --run
// Env:   INFERINT_CODINGQUAL_LLAMA / INFERINT_CODINGQUAL_MODEL / INFERINT_CODINGQUAL_PORT

const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { Store } = require('../src/core.cjs');
const { TaskService } = require('../src/tasks/service.cjs');
const { TaskExecutor } = require('../src/tasks/executor.cjs');
const { approvePolicy } = require('../src/execution/policy.cjs');

const repo = path.resolve(__dirname, '..');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const root = path.resolve(
  process.env.INFERINT_CODINGQUAL_ROOT ||
    path.join(repo, '.cache/qual-coding-dod', stamp),
);
const LLAMA =
  process.env.INFERINT_CODINGQUAL_LLAMA ||
  path.join(os.homedir(), '.cache/vision-linux/llama-b11960/llama-server');
const MODEL =
  process.env.INFERINT_CODINGQUAL_MODEL ||
  path.join(os.homedir(), '.cache/local-models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf');
const PORT = Number(process.env.INFERINT_CODINGQUAL_PORT || 18501);
const BASE = 'http://127.0.0.1:' + PORT;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');

// The fixture project: one obvious arithmetic bug, one test that catches it.
const BUGGY_MATH = `'use strict';
// Adds two numbers.
function add(a, b) {
  return a - b; // BUG: subtraction where addition is required
}
module.exports = { add };
`;
const TEST_JS = `'use strict';
const { add } = require('./src/math.js');
if (add(2, 3) !== 5) {
  console.error('FAIL: add(2,3) must be 5, got ' + add(2, 3));
  process.exit(1);
}
console.log('PASS: add works');
`;
const OBJECTIVE =
  'Fix the bug in src/math.js so that add(2,3) returns 5 and test.js passes. ' +
  'First read src/math.js and test.js. Then fix the bug in src/math.js with a ' +
  'file edit. Then run the check command to verify. Then call finish_task.';

function makeProject(dir) {
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src/math.js'), BUGGY_MATH);
  fs.writeFileSync(path.join(dir, 'test.js'), TEST_JS);
}

function makeComplete(baseUrl, model, markerFile) {
  return async function complete(connection, key, messages, opts) {
    const res = await fetch(baseUrl + '/v1/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: connection.model,
        messages,
        tools: opts.tools,
        max_tokens: opts.maxTokens || 2048,
        temperature: 0,
        stream: false,
      }),
      signal: opts.signal,
    });
    if (!res.ok)
      throw Error(
        'completion failed: HTTP ' + res.status + ' ' + String(await res.text()).slice(0, 300),
      );
    const json = await res.json();
    const msg = json.choices && json.choices[0] && json.choices[0].message;
    if (!msg)
      throw Error('completion returned no choice: ' + JSON.stringify(json).slice(0, 200));
    const tool_calls = (msg.tool_calls || []).map((tc) => ({
      id: tc.id,
      type: 'function',
      function: { name: tc.function.name, arguments: tc.function.arguments },
    }));
    // Crash-phase marker: recorded when the model proposes a file mutation, so
    // the parent can kill the run right after the write becomes durable.
    if (
      markerFile &&
      tool_calls.some(
        (tc) => tc.function.name === 'write_file' || tc.function.name === 'edit_file',
      )
    ) {
      try {
        fs.writeFileSync(markerFile, String(Date.now()));
      } catch {}
    }
    return { content: msg.content || '', reasoning: '', tool_calls };
  };
}

function buildAgent({ store, tasks, chat, projectDir, baseUrl, model, markerFile }) {
  const config = {
    verificationPins: { schema: 'harbor.verification-pins/1', files: [] },
    chatId: chat.id,
    root: projectDir,
    maxMinutes: 10,
    commands: [
      { name: 'check', executable: process.execPath, args: ['test.js'], timeoutMs: 15000 },
    ],
    verifications: [{ criterionId: chat.taskRecord.criteria[0].id, command: 'check' }],
  };
  config.approval = approvePolicy(config);
  store.state.taskWorkspaces = { [chat.taskRecord.id]: config };
  return new TaskExecutor({
    tasks,
    store,
    resolve: async () => ({
      connection: { base: baseUrl, model, kind: 'generic', context: 32768 },
      system: 'You are Inferint, a local coding assistant.',
      generation: {},
    }),
    measure: async () => ({ tokens: 100 }),
    complete: makeComplete(baseUrl, model, markerFile),
  });
}

function bootServer() {
  return spawn(LLAMA, [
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
}

async function waitHealthy() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(BASE + '/health');
      if (res.ok) return;
    } catch {}
    await sleep(1000);
  }
  throw Error('dedicated runner did not become healthy on ' + BASE);
}

// ---- child mode: one journey (fresh task or resumed task) -------------------
async function childMain(mode, dataRoot, projectDir, baseUrl, model, markerFile) {
  const store = new Store(dataRoot);
  const tasks = new TaskService({ store });
  let chat;
  if (mode === 'fresh') {
    chat = store.newChat('connection', 'model');
    tasks.create({
      chatId: chat.id,
      objective: OBJECTIVE,
      criteria: ['Tests pass'],
      plan: ['Read the project', 'Fix the bug', 'Verify with the check command'],
    });
  } else {
    chat = store.state.chats.find((c) => c.taskRecord);
    if (!chat) throw Error('resume child found no admitted task');
    // Crash recovery is a REVIEWED transition, never a silent resume: the
    // interrupted task is reconciled against the real project state (the
    // write that was in flight either landed on disk or did not) and a
    // recovery approach is recorded before the run continues.
    const landed =
      fs.readFileSync(path.join(projectDir, 'src/math.js'), 'utf8') !== BUGGY_MATH;
    tasks.resume({
      chatId: chat.id,
      approach:
        'Crash recovery: the project state on disk is authoritative. Re-read src/math.js and test.js, ensure the fix is applied exactly once, run the check command, then finish the task.',
      reconciliation: landed ? 'completed' : 'not_executed',
    });
  }
  const agent = buildAgent({ store, tasks, chat, projectDir, baseUrl, model, markerFile });
  await agent.run({ chatId: chat.id, signal: AbortSignal.timeout(10 * 60000) });
  console.log('CHILD_STATUS ' + JSON.stringify({ status: chat.taskRecord.status }));
}

// ---- parent: the full DoD qualification ------------------------------------
async function main() {
  if (!process.argv.includes('--run'))
    throw Error('Opt-in required: pass --run (boots a dedicated runner on a scratch port)');
  if (!fs.existsSync(LLAMA)) throw Error('llama-server not found: ' + LLAMA);
  if (!fs.existsSync(MODEL)) throw Error('model not found: ' + MODEL);
  fs.mkdirSync(root, { recursive: true });
  console.log('qualify root: ' + root);
  console.log('runner: ' + LLAMA + ' | model: ' + path.basename(MODEL) + ' | port: ' + PORT);

  const server = bootServer();
  let failed = false;
  try {
    await waitHealthy();
    console.log('dedicated runner healthy');

    // ---- Phase A: the real coding journey ---------------------------------
    console.log('\n== Phase A: real project modification (planned/coded/tested/diffed/surfaced) ==');
    const projectA = path.join(root, 'project-a');
    const dataA = path.join(root, 'data-a');
    makeProject(projectA);
    const beforeA = fs.readFileSync(path.join(projectA, 'src/math.js'), 'utf8');
    const storeA = new Store(dataA);
    const chatA = storeA.newChat('connection', 'model');
    const tasksA = new TaskService({ store: storeA });
    tasksA.create({
      chatId: chatA.id,
      objective: OBJECTIVE,
      criteria: ['Tests pass'],
      plan: ['Read the project', 'Fix the bug', 'Verify with the check command'],
    });
    const agentA = buildAgent({
      store: storeA, tasks: tasksA, chat: chatA,
      projectDir: projectA, baseUrl: BASE, model: path.basename(MODEL), markerFile: null,
    });
    await agentA.run({ chatId: chatA.id, signal: AbortSignal.timeout(10 * 60000) });

    assert.equal(chatA.taskRecord.status, 'complete', 'the coding task completed');
    assert.equal(chatA.taskRecord.criteria[0].verified, true, 'the acceptance criterion was verified');
    assert.equal(
      chatA.taskRecord.criteria[0].evidence && chatA.taskRecord.criteria[0].evidence.source,
      'command',
      'verification evidence came from a real command run, never self-report',
    );
    const afterA = fs.readFileSync(path.join(projectA, 'src/math.js'), 'utf8');
    assert.notEqual(sha256(afterA), sha256(beforeA), 'the project file was really modified');
    const testA = spawnSync(process.execPath, ['test.js'], { cwd: projectA, encoding: 'utf8' });
    assert.equal(testA.status, 0, 'the fixture test passes after the real modification: ' + testA.stderr);
    assert.ok(
      chatA.messages.some((m) => m.role === 'tool'),
      'the journey is surfaced in chat (tool evidence messages)',
    );
    assert.ok(
      chatA.messages.some((m) => m.role === 'assistant' && m.status === 'complete'),
      'an assistant reply is surfaced in chat',
    );
    console.log('Phase A OK: real modification, verified by command, surfaced in chat');

    // ---- Phase B: mid-run crash + resume, no duplicate effects ------------
    console.log('\n== Phase B: mid-run crash recovery with no duplicate effects ==');
    const projectB = path.join(root, 'project-b');
    const dataB = path.join(root, 'data-b');
    const markerB = path.join(root, 'marker-b.txt');
    makeProject(projectB);
    const childScript = [
      '--child', 'fresh', dataB, projectB, BASE, path.basename(MODEL), markerB,
    ];
    const child1 = spawn(process.execPath, [__filename, ...childScript], { stdio: 'inherit' });
    // Wait for the model's first file mutation, let it become durable, kill.
    // Fail fast if the child dies before reaching a mutation (never wait out
    // the poll window on a dead process).
    let killed = false;
    let child1Died = null;
    child1.once('exit', (code) => { child1Died = code; });
    for (let i = 0; i < 300 && !killed; i++) {
      if (fs.existsSync(markerB)) {
        await sleep(3000); // the write round completes and the store saves
        child1.kill('SIGKILL');
        killed = true;
        break;
      }
      if (child1Died !== null)
        throw Error('the crash-phase child exited before any file mutation (exit ' + child1Died + ')');
      await sleep(1000);
    }
    assert.ok(killed, 'the run reached a durable file mutation before the crash');
    await new Promise((resolve) => child1.once('exit', resolve));
    console.log('child 1 killed mid-run (SIGKILL after a durable write)');

    const child2 = spawn(
      process.execPath,
      [__filename, '--child', 'resume', dataB, projectB, BASE, path.basename(MODEL), ''],
      { stdio: 'inherit' },
    );
    const exit2 = await new Promise((resolve) =>
      child2.once('exit', (code) => resolve(code)),
    );
    assert.equal(exit2, 0, 'the resumed run completed cleanly');

    const afterB = fs.readFileSync(path.join(projectB, 'src/math.js'), 'utf8');
    const testB = spawnSync(process.execPath, ['test.js'], { cwd: projectB, encoding: 'utf8' });
    assert.equal(testB.status, 0, 'the recovered project passes its test: ' + testB.stderr);
    // No duplicate effects: the fix is present exactly once, the bug is gone.
    assert.equal(
      (afterB.match(/return a \+ b/g) || []).length,
      1,
      'the fix appears exactly once — no duplicate application',
    );
    assert.equal(/return a - b/.test(afterB), false, 'the original bug is not present');
    const storeB = new Store(dataB);
    const chatB = storeB.state.chats.find((c) => c.taskRecord);
    assert.equal(chatB.taskRecord.status, 'complete', 'the recovered task completed exactly once');
    // The crash and the recovery are both in the durable task trail — the
    // recovery was a reviewed transition, never a silent resume.
    assert.ok(
      chatB.taskRecord.events.some((e) => e.type === 'interrupted'),
      'the mid-run crash was recorded as an interruption in the task trail',
    );
    assert.ok(
      chatB.taskRecord.events.some((e) => e.type === 'user_recovery'),
      'the recovery was recorded as a reviewed transition',
    );
    console.log('Phase B OK: crash recovered, no duplicate effects');

    console.log('\nQUALIFY_CODING_DOD_OK');
  } catch (error) {
    failed = true;
    console.error('\nQUALIFY_CODING_DOD_FAILED: ' + (error && error.message));
    console.error((error && error.stack) || '');
  } finally {
    try { server.kill('SIGKILL'); } catch {}
    console.log('dedicated runner stopped; scratch root kept for inspection: ' + root);
    if (failed) process.exitCode = 1;
  }
}

if (process.argv[2] === '--child') {
  // argv: [node, script, '--child', mode, dataRoot, projectDir, baseUrl, model, markerFile]
  const [mode, dataRoot, projectDir, baseUrl, model, markerFile] = process.argv.slice(3);
  childMain(mode, dataRoot, projectDir, baseUrl, model, markerFile || null).catch((error) => {
    console.error('CHILD_ERROR ' + (error && error.message));
    process.exit(1);
  });
} else {
  main().catch((error) => {
    console.error(error && error.stack);
    process.exit(1);
  });
}
