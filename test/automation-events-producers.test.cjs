'use strict';
// UA-A02 stage 4: the three host-owned event producers are wired into the live
// application. These integration tests drive the REAL detection sites — task
// completion through the canonical lifecycle, scheduler due() polling, and the
// workspace file watcher — and pin that each reports a real event into the
// durable registry, and that the registry (never the payload) decides what
// fires. Producers stay bootstrap-only; no RPC exposes registration.
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  crypto = require('node:crypto');
const D = require('../src/automations/definition.cjs');
const { RuntimeStore } = require('../src/runtime/store.cjs');
const { createEventProducers } = require('../src/automations/producers.cjs');
const initial = Date.parse('2026-12-20T12:00:00Z');
const KEY = 'd'.repeat(64);

function taskRecord(id, over = {}) {
  return {
    schema: 'harbor.task/1',
    id,
    objective: 'Wire the A02 event producers into the live app',
    criteria: [
      { id: 'R001', label: 'producer fires', verified: false, evidence: null },
    ],
    plan: [{ id: 'P001', label: 'observe once' }],
    constraints: [],
    limits: {
      maxRounds: 120,
      maxActions: 300,
      maxRecoveries: 3,
      repeatLimit: 3,
      noProgressLimit: 8,
    },
    usage: { rounds: 0, actions: 0, recoveries: 0 },
    progress: {
      generation: 0,
      noProgress: 0,
      repeat: 0,
      failureRepeat: 0,
      lastFailure: null,
      seen: [],
      trail: [],
      evidence: [],
    },
    events: [],
    status: 'planned',
    created: '2026-12-20T00:00:00.000Z',
    updated: '2026-12-20T00:00:00.000Z',
    ...over,
  };
}

function fixture(t, { attachProducers = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-a02-prod-'));
  let now = initial;
  const runtime = new RuntimeStore({ root, assetKey: KEY, now: () => now });
  if (attachProducers) {
    // Mirror the worker boot exactly: create the producers against the live
    // registry and register them once (bootstrap-only, host-owned).
    runtime.eventProducers = createEventProducers(runtime.automations.events);
    runtime.automations.registerEventProducers(runtime.eventProducers.list());
  }
  t.after(() => {
    try {
      runtime.close();
    } catch {}
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    root,
    runtime,
    get now() {
      return now;
    },
    set now(v) {
      now = v;
    },
    job(over = {}) {
      const definition = D.validate({
        title: 'Producer-driven job',
        kind: 'task',
        prompt: 'Handle the reported occurrence',
        sourceChatId: crypto.randomUUID(),
        schedule: {
          type: 'interval',
          timeZone: 'America/Halifax',
          minutes: 5,
          anchor: initial + 300000,
        },
        ...over,
      });
      const value = { kind: 'task', sourceChatId: definition.sourceChatId };
      return runtime.automations.save({
        definition,
        binding: { value, hash: D.hash(value) },
        creator: 'desktop',
      });
    },
  };
}

function admit(r, taskId, chatId) {
  r.executions.admitTask({
    taskId,
    originKind: 'chat',
    originKey: 'chat:' + chatId + ':' + taskId,
    chatId,
    task: taskRecord(taskId),
  });
}

test('a task that really reaches complete is reported by the task-lifecycle producer', (t) => {
  const f = fixture(t),
    r = f.runtime;
  const taskId = crypto.randomUUID(),
    chatId = crypto.randomUUID();
  admit(r, taskId, chatId);
  r.executions.transitionTask(taskId, {
    expectedRevision: 1,
    status: 'active',
    waitReason: null,
  });
  const done = r.executions.transitionTask(taskId, {
    expectedRevision: 2,
    status: 'complete',
    waitReason: null,
  });
  assert.equal(done.status, 'complete');
  const events = r.automations.events.recent({ subject: taskId });
  assert.equal(events.length, 1, 'exactly one task.completion for the completed task');
  assert.equal(events[0].type, 'task.completion');
  assert.equal(events[0].source, 'task-lifecycle');
  assert.equal(events[0].subject, taskId);
  assert.equal(events[0].data.objective, 'Wire the A02 event producers into the live app');
  const stats = Object.fromEntries(
    r.automations.events.stats().map((s) => [s.type, s.n]),
  );
  assert.equal(stats['task.completion'], 1);
});

test('a real task completion fires a job subscribed to task.completion', (t) => {
  const f = fixture(t),
    r = f.runtime;
  const job = f.job({ events: [{ type: 'task.completion' }] });
  const taskId = crypto.randomUUID(),
    chatId = crypto.randomUUID();
  admit(r, taskId, chatId);
  r.executions.transitionTask(taskId, {
    expectedRevision: 1,
    status: 'active',
    waitReason: null,
  });
  assert.equal(r.automations.job(job.id).requested_at, null, 'idle before completion');
  r.executions.transitionTask(taskId, {
    expectedRevision: 2,
    status: 'complete',
    waitReason: null,
  });
  const after = r.automations.job(job.id);
  assert.equal(after.requested_at, f.now, 'the real completion requested a fire through existing custody');
});

test('task completion stays inert when no producers are attached', (t) => {
  const f = fixture(t, { attachProducers: false }),
    r = f.runtime;
  const taskId = crypto.randomUUID(),
    chatId = crypto.randomUUID();
  admit(r, taskId, chatId);
  r.executions.transitionTask(taskId, {
    expectedRevision: 1,
    status: 'active',
    waitReason: null,
  });
  r.executions.transitionTask(taskId, {
    expectedRevision: 2,
    status: 'complete',
    waitReason: null,
  });
  assert.equal(r.automations.events.recent({ subject: taskId }).length, 0);
  assert.equal(r.db.prepare('SELECT count(*) n FROM automation_events').get().n, 0);
});

test('a scheduled job that really comes due is reported by the automation-scheduler producer', (t) => {
  const f = fixture(t),
    r = f.runtime;
  const job = f.job();
  f.now = initial + 3600000; // well past the anchor; the occurrence is genuinely due
  const due = r.automations.due();
  assert.ok(due.some((j) => j.id === job.id), 'the job is due');
  let events = r.automations.events.recent({ subject: job.id });
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'report.due');
  assert.equal(events[0].source, 'automation-scheduler');
  assert.equal(events[0].subject, job.id);
  // Repeated polls of the same occurrence dedupe instead of re-firing.
  r.automations.due();
  r.automations.due();
  events = r.automations.events.recent({ subject: job.id });
  assert.equal(events.length, 1, 'same revision dedupes to a single event');
});

test('the workspace-watch producer reports a real file change into the registry', (t) => {
  const f = fixture(t),
    r = f.runtime;
  const verdict = r.eventProducers.fileChange.observe(
    { root: '/srv/workspace/proj-1', path: 'src/app.js' },
    { revision: 3 },
  );
  assert.equal(verdict.accepted, true);
  const events = r.automations.events.recent({ subject: '/srv/workspace/proj-1' });
  assert.equal(events.length, 1);
  assert.equal(events[0].type, 'file.changed');
  assert.equal(events[0].source, 'workspace-watch');
  assert.equal(events[0].data.path, 'src/app.js');
});

test('the workspace watcher invokes the file-changed detection site on a real edit', async (t) => {
  const { ProjectCode } = require('../src/projects/code/service.cjs');
  const storage = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-a02-pc-')),
    workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-a02-ws-'));
  t.after(() => {
    for (const dir of [storage, workspace]) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {}
    }
  });
  const seen = [];
  const code = new ProjectCode({
    root: storage,
    resolve: async () => {
      throw Error('resolve stub');
    },
    onFileChanged: (sig) => {
      seen.push(sig);
    },
  });
  const s = {
    chatId: 'chat-1',
    epoch: 0,
    stale: false,
    status: 'fresh',
    c: { workspace: { root: workspace, dataRoot: path.join(workspace, 'data') } },
  };
  code.watchScope(s);
  try {
    assert.ok(s.watcher, 'a watcher was attached to the workspace');
    fs.writeFileSync(path.join(workspace, 'app.js'), 'export const x = 1;\n');
    const deadline = Date.now() + 5000;
    while (seen.length === 0 && Date.now() < deadline) {
      await new Promise((res) => setTimeout(res, 50));
    }
    const hit = seen.find((x) => x && x.path === 'app.js');
    assert.ok(hit, 'onFileChanged fired for the real file change');
    assert.equal(hit.root, workspace);
  } finally {
    try {
      s.watcher?.close();
    } catch {}
  }
});