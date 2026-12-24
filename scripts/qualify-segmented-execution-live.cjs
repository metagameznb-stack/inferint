'use strict';
// Master doc item 14 live acceptance: segmented execution against a REAL
// dedicated runner (llama-server b11960 + a small GGUF) on a scratch port.
//
// Verifies the alpha contract §4 with ACTUAL consumption, not fixtures:
//   1. real model rounds/tokens are charged (never invented) — the remaining
//      allowance equals the budget minus the tokens the model really consumed;
//   2. the budget carries cumulatively across segments (a later segment sees
//      the earlier spend, never a fresh allowance);
//   3. durable progress checkpoints (completedSteps + verified artifact
//      hashes) accumulate across the segment boundary;
//   4. a no-progress stall escalates to a user_approval typed wait — never a
//      default 'resource' label.
//
// The resident lifeline inference server is NEVER touched: this driver boots
// its own dedicated runner on an isolated scratch port and tears it down in a
// finally block. It is opt-in (--run) and is not part of the default gate.
//
// Usage: node scripts/qualify-segmented-execution-live.cjs --run
// Env:   INFERINT_SEGQUAL_LLAMA / INFERINT_SEGQUAL_MODEL / INFERINT_SEGQUAL_PORT
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { RuntimeStore } = require('../src/runtime/store.cjs');
const { runSegmentedExecution } = require('../src/tasks/segment-execution.cjs');
const { SegmentRunner } = require('../src/tasks/segment-runner.cjs');

const repo = path.resolve(__dirname, '..');
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const root = path.resolve(
  process.env.INFERINT_SEGQUAL_ROOT ||
    path.join(repo, '.cache/qual-segmented-execution', stamp),
);
const LLAMA =
  process.env.INFERINT_SEGQUAL_LLAMA ||
  path.join(os.homedir(), '.cache/vision-linux/llama-b11960/llama-server');
const MODEL =
  process.env.INFERINT_SEGQUAL_MODEL ||
  path.join(os.homedir(), '.cache/local-models/Qwen3-0.6B-Q4_K_M.gguf');
const PORT = Number(process.env.INFERINT_SEGQUAL_PORT || 18500);
const BASE = 'http://127.0.0.1:' + PORT;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function bootServer() {
  return spawn(
    LLAMA,
    [
      '--model', MODEL,
      '--host', '127.0.0.1',
      '--port', String(PORT),
      '--ctx-size', '2048',
      '--parallel', '1',
      '--reasoning', 'off',
      '--cache-ram', '0',
      '--ctx-checkpoints', '0',
      '--slots',
      '--perf',
    ],
    { stdio: 'ignore' },
  );
}

async function waitForHealth(timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(BASE + '/health');
      if (res.ok) {
        const body = await res.json();
        if (body && body.status === 'ok') return;
      }
    } catch {}
    await sleep(1000);
  }
  throw Error('dedicated runner never became healthy on port ' + PORT);
}

async function chatCompletion(messages, maxTokens) {
  const res = await fetch(BASE + '/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, max_tokens: maxTokens }),
  });
  if (!res.ok) throw Error('chat completion failed: HTTP ' + res.status);
  const body = await res.json();
  const usage = body.usage;
  if (!usage || !Number.isSafeInteger(usage.prompt_tokens) || !Number.isSafeInteger(usage.completion_tokens))
    throw Error('runner did not report real token usage');
  return { usage, fingerprint: body.system_fingerprint || '' };
}

function taskRecord(id) {
  return {
    schema: 'harbor.task/1',
    id,
    objective: 'Ship a budgeted execution against a real runner',
    criteria: [
      { id: 'R001', label: 'first real segment', verified: false, evidence: null },
      { id: 'R002', label: 'second real segment', verified: false, evidence: null },
    ],
    plan: [{ id: 'P001', label: 'run the work' }],
    constraints: [],
    limits: { maxRounds: 120, maxActions: 300, maxRecoveries: 3, repeatLimit: 3, noProgressLimit: 8 },
    usage: { rounds: 0, actions: 0, recoveries: 0 },
    progress: { generation: 0, noProgress: 0, repeat: 0, failureRepeat: 0, lastFailure: null, seen: [], trail: [], evidence: [] },
    events: [],
    status: 'active',
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
  };
}

async function main() {
  if (!process.argv.includes('--run'))
    throw Error('Use --run to authorize the isolated live test');
  fs.mkdirSync(root, { recursive: true });
  const server = bootServer();
  const phases = [];
  try {
    await waitForHealth();
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-segqual-'));
    const store = new RuntimeStore({ root: directory, assetKey: '7'.repeat(64) });
    try {
      const taskId = crypto.randomUUID();
      store.executions.admitTask({
        taskId,
        originKind: 'chat',
        originKey: 'chat:' + taskId + ':' + taskId,
        chatId: taskId,
        task: taskRecord(taskId),
      });
      const runner = new SegmentRunner({ repo: store.executions });
      // One in-memory task record reused across segments so the durable
      // snapshot accumulates; consumption is charged from real usage deltas.
      const task = store.executions.readTask(taskId).value.task;
      const messages = [];
      let expectedTokens = 0;
      const usage = () => {
        let tokens = 0;
        for (const m of messages) {
          const u = m && m.usage;
          if (u) tokens += (u.prompt_tokens || 0) + (u.completion_tokens || 0);
        }
        return { rounds: (task.usage && task.usage.rounds) || 0, actions: (task.usage && task.usage.actions) || 0, tokens };
      };
      const budget = { tokens: 400, steps: 20 };
      const realRound = async (criterionId, hash) => {
        const { usage: u } = await chatCompletion([{ role: 'user', content: 'Reply with exactly: pong' }], 16);
        messages.push({ usage: u });
        expectedTokens += (u.prompt_tokens || 0) + (u.completion_tokens || 0);
        task.usage.rounds += 1;
        task.usage.actions += 1;
        const c = task.criteria.find((x) => x.id === criterionId);
        c.verified = true;
        c.evidence = { source: 'command', note: 'real model responded', command: 'chat', workspaceHash: hash, at: new Date().toISOString(), generation: 0 };
      };

      // Segment 1 — a real model call advances R001 and is charged real tokens.
      const s1 = await runSegmentedExecution({ runner, repo: store.executions, taskId, budget, task, usage, body: () => realRound('R001', 'a'.repeat(64)) });
      phases.push({ phase: 'segment-1-real-progress', verdict: s1.verdict, reason: s1.reason, budgetRemaining: s1.budgetRemaining, expectedTokens, completedSteps: s1.snapshot.completedSteps });
      assert.equal(s1.verdict, 'progress', 'segment 1 must be real progress');
      assert.deepEqual(s1.snapshot.completedSteps, ['R001']);
      assert.equal(s1.budgetRemaining.tokens, budget.tokens - expectedTokens, 'segment 1 charged the REAL tokens');

      // Segment 2 — the SAME allowance now carries segment 1's spend; a second
      // real call advances R002 and the checkpoint accumulates both steps.
      const s2 = await runSegmentedExecution({ runner, repo: store.executions, taskId, budget, task, usage, body: () => realRound('R002', 'b'.repeat(64)) });
      phases.push({ phase: 'segment-2-cumulative-carry', verdict: s2.verdict, reason: s2.reason, budgetRemaining: s2.budgetRemaining, expectedTokens, completedSteps: s2.snapshot.completedSteps });
      assert.equal(s2.verdict, 'progress', 'segment 2 must be real progress');
      assert.deepEqual(s2.snapshot.completedSteps, ['R001', 'R002'], 'durable progress accumulates across the boundary');
      assert.equal(s2.budgetRemaining.tokens, budget.tokens - expectedTokens, 'the carry is cumulative: remaining = budget - ALL real tokens spent');

      // Segment 3 — no model call, no criterion verified: an honest no-progress
      // stall that escalates to a user_approval wait (never a resource label).
      const s3 = await runSegmentedExecution({ runner, repo: store.executions, taskId, budget, task, usage, body: async () => {} });
      phases.push({ phase: 'segment-3-stall-escalation', verdict: s3.verdict, reason: s3.reason, escalated: s3.escalated });
      assert.equal(s3.verdict, 'stalled');
      assert.equal(s3.reason, 'no_progress', 'a stall without budget cause is no-progress, never a default resource label');
      assert.equal(s3.escalated, true, 'the stall escalates to a user decision');

      const after = store.executions.readTask(taskId);
      const checkpoints = store.executions.checkpoints(taskId);
      assert.equal(after.row.status, 'blocked', 'the escalated stall blocks the canonical task');
      assert.equal(after.row.wait_reason, 'user_approval', 'alpha contract §4: a stall is a user decision, not a resource failure label');
      assert.ok(checkpoints.length >= 2, 'a durable checkpoint exists per progressing segment');
      const latest = store.executions.readCheckpoint(checkpoints[checkpoints.length - 1].checkpoint_id);
      assert.ok(Array.isArray(latest.value.artifactHashes) && latest.value.artifactHashes.length >= 1, 'the checkpoint carries verified artifact evidence');

      const result = {
        passed: true,
        root,
        at: new Date().toISOString(),
        port: PORT,
        model: MODEL,
        budget,
        expectedTokens,
        phases,
      };
      fs.writeFileSync(path.join(root, 'result.json'), JSON.stringify(result, null, 2));
      console.log('QUALIFY_SEGMENTED_EXECUTION_OK ' + path.join(root, 'result.json'));
    } finally {
      store.close();
      try { fs.rmSync(directory, { recursive: true, force: true }); } catch {}
    }
  } finally {
    try { server.kill('SIGTERM'); } catch {}
  }
}

main().catch((e) => {
  console.error(e.stack || String(e));
  process.exitCode = 1;
});