'use strict';
// UA-A01 stage 1: durable agent-task automation kind. Pins that a fire
// atomically claims its schedule AND associates the canonical task (with T06
// ownership acquisition) before any work starts; one fire per slot; finish
// settles the task (complete+verified / interrupted / blocked user_approval);
// revocation stops future fires and invalidates live custody; restart after a
// claim settles without replay; recurring fires each get their own task.
// Existing kinds keep their exact behavior.
const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os'),
  crypto = require('node:crypto');
const D = require('../src/automations/definition.cjs'),
  { RuntimeStore } = require('../src/runtime/store.cjs');
const initial = Date.parse('2026-12-20T12:00:00Z');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'inferint-a01-'));
  let now = initial;
  const open = () =>
    new RuntimeStore({ root, assetKey: 'd'.repeat(64), now: () => now });
  const runtime = open();
  t.after(() => {
    try {
      runtime.close();
    } catch {}
    fs.rmSync(root, { recursive: true, force: true });
  });
  const api = {
    root,
    runtime,
    open,
    get now() {
      return now;
    },
    set now(v) {
      now = v;
    },
    taskJob(over = {}) {
      const definition = D.validate({
        title: 'Durable fixture task',
        kind: 'task',
        prompt: 'Summarize the overnight results',
        sourceChatId: crypto.randomUUID(),
        schedule: {
          type: 'interval',
          timeZone: 'America/Halifax',
          minutes: 5,
          anchor: initial + 300000,
        },
        ...over,
      });
      const value = {
        kind: 'task',
        sourceChatId: definition.sourceChatId,
        environment: {},
      };
      return runtime.automations.save({
        definition,
        binding: { value, hash: D.hash(value) },
        creator: 'desktop',
      });
    },
    // Deterministic stand-in for the host tick loop: advance the clock to the
    // earliest pending fire before asking what is due.
    due() {
      for (const row of runtime.db
        .prepare(
          "SELECT next_due FROM automation_jobs WHERE state='enabled' AND next_due IS NOT NULL",
        )
        .all())
        if (row.next_due > now) now = row.next_due;
      return runtime.automations.due();
    },
    claim(job) {
      const j = runtime.automations.job(job.id);
      if (j.next_due !== null && j.next_due > now) now = j.next_due;
      return runtime.automations.claim({ id: j.id, revision: j.revision });
    },
    finish(fire, state) {
      return runtime.automations.finish({
        id: fire.id,
        lease: fire.lease,
        state,
        output: { title: 'Result', text: 'Done', chatId: null },
      });
    },
    task(fire) {
      const row = runtime.executions.taskByOrigin('automation:' + fire.id);
      assert.ok(row, 'fire must be associated with a canonical task');
      return { row, read: runtime.executions.readTask(row.task_id) };
    },
  };
  return api;
}

test('claim atomically associates the canonical task and acquires ownership', t => {
  const f = fixture(t),
    job = f.taskJob();
  const fire = f.claim(job);
  assert.ok(fire, 'job is due and claimable');
  assert.ok(fire.taskId, 'claim must return the associated task id');
  const { row, read } = f.task(fire);
  assert.equal(row.origin_kind, 'automation');
  assert.equal(row.origin_key, 'automation:' + fire.id);
  assert.equal(row.status, 'active', 'T06 acquisition starts the run');
  assert.equal(row.revision, 2);
  assert.equal(read.value.task.objective, 'Summarize the overnight results');
  assert.equal(read.value.task.status, 'active');
  const acquired = f.runtime.db
    .prepare("SELECT detail FROM events WHERE kind='task.run_acquired'")
    .all()
    .map(r => JSON.parse(r.detail));
  assert.equal(acquired.length, 1);
  assert.equal(acquired[0].taskId, fire.taskId);
  assert.ok(
    acquired[0].actor.startsWith('automation:' + job.id + ':'),
    'actor identifies the owning fire slot',
  );
});

test('one fire per slot; duplicate tick refused; other kinds untouched', t => {
  const f = fixture(t),
    job = f.taskJob();
  const fire = f.claim(job);
  assert.equal(
    f.claim(job),
    null,
    'a second tick while the fire is live must not double-claim',
  );
  f.finish(fire, 'completed');
  const settled = f.task(fire);
  assert.equal(settled.row.status, 'complete');
  assert.equal(settled.read.value.task.criteria[0].verified, true);
  assert.match(
    settled.read.value.task.criteria[0].evidence.note,
    new RegExp('Automation fire ' + fire.id),
  );
  // Recurring: the next slot fires its own canonical task.
  const next = f.due();
  assert.equal(next.length, 1);
  const fire2 = f.claim(next[0]);
  assert.ok(fire2.taskId && fire2.taskId !== fire.taskId);
  assert.equal(f.task(fire2).row.status, 'active');
  assert.equal(f.task(fire).row.status, 'complete', 'prior task stays settled');
  f.finish(fire2, 'completed');
  // A reminder job claims without task association (existing behavior intact).
  const reminder = D.validate({
    title: 'Plain reminder',
    kind: 'reminder',
    prompt: 'hydrate',
    sourceChatId: null,
    schedule: {
      type: 'interval',
      timeZone: 'America/Halifax',
      minutes: 5,
      anchor: initial + 300000,
    },
  });
  const rj = f.runtime.automations.save({
    definition: reminder,
    binding: {
      value: { kind: 'reminder' },
      hash: D.hash({ kind: 'reminder' }),
    },
    creator: 'desktop',
  });
  const rfire = f.claim(rj);
  assert.equal(rfire.taskId, null);
});

test('restart after claim settles the fire and task without replay', t => {
  const f = fixture(t),
    job = f.taskJob();
  const fire = f.claim(job);
  const taskId = fire.taskId;
  try {
    f.runtime.close();
  } catch {}
  const reopened = f.open();
  t.after(() => {
    try {
      reopened.close();
    } catch {}
  });
  const repo = reopened.executions;
  const row = repo.taskByOrigin('automation:' + fire.id);
  assert.equal(row.task_id, taskId);
  assert.equal(row.status, 'interrupted', 'claimed-but-unstarted settles');
  const jobs = reopened.db
    .prepare('SELECT state FROM automation_jobs WHERE id=?')
    .get(job.id);
  assert.equal(jobs.state, 'needs_review');
  const fireRow = reopened.db
    .prepare('SELECT state FROM automation_fires WHERE id=?')
    .get(fire.id);
  assert.equal(fireRow.state, 'interrupted');
  const inbox = reopened.db
    .prepare('SELECT state FROM automation_outputs WHERE fire_id=?')
    .get(fire.id);
  assert.equal(inbox.state, 'interrupted', 'no-replay receipt is published');
  // The job is parked for review: no new fire until the user re-approves.
  assert.equal(reopened.automations.due().length, 0);
  reopened.close();
});

test('revocation stops future fires and invalidates live custody', t => {
  const f = fixture(t),
    job = f.taskJob();
  const fire = f.claim(job);
  const live = f.runtime.automations.job(job.id);
  f.runtime.automations.change({
    id: job.id,
    revision: live.revision,
    action: 'pause',
  });
  assert.throws(
    () => f.runtime.automations.valid({ id: fire.id, lease: fire.lease }),
    /Automation approval changed/,
    'paused job invalidates the live run before new effects',
  );
  assert.equal(f.due().length, 0, 'paused job stops fires');
  // Definition change during a run also invalidates the pinned revision.
  const g = fixture(t),
    job2 = g.taskJob();
  const fire2 = g.claim(job2);
  const before = g.runtime.automations.job(job2.id);
  const job3 = g.runtime.automations.save({
    id: job2.id,
    expectedRevision: before.revision,
    definition: D.validate({
      title: 'Revised durable task',
      kind: 'task',
      prompt: 'Revised objective',
      sourceChatId: job2.definition.sourceChatId,
      schedule: {
        type: 'interval',
        timeZone: 'America/Halifax',
        minutes: 5,
        anchor: g.now + 300000,
      },
    }),
    binding: { value: { kind: 'task' }, hash: D.hash({ kind: 'task' }) },
    creator: 'desktop',
  });
  assert.equal(job3.revision, before.revision + 1);
  assert.throws(
    () => g.runtime.automations.valid({ id: fire2.id, lease: fire2.lease }),
    /Automation approval changed/,
    'changed definition invalidates the in-flight fire',
  );
});

test('settlement matrix: failed interrupts, needs_input blocks for approval', t => {
  const f = fixture(t),
    job = f.taskJob();
  const fire = f.claim(job);
  f.finish(fire, 'failed');
  assert.equal(f.task(fire).row.status, 'interrupted');
  const fire2 = f.claim(f.due()[0]);
  f.finish(fire2, 'needs_input');
  const row = f.task(fire2).row;
  assert.equal(row.status, 'blocked');
  assert.equal(row.wait_reason, 'user_approval');
  // needs_input parks the job for review (existing behavior): re-approval is
  // required before the next slot can fire.
  assert.equal(f.runtime.automations.due().length, 0);
  const approved = f.runtime.automations.save({
    id: job.id,
    expectedRevision: f.runtime.automations.job(job.id).revision,
    definition: job.definition,
    binding: { value: { kind: 'task' }, hash: D.hash({ kind: 'task' }) },
    creator: 'desktop',
  });
  assert.equal(approved.state, 'enabled');
  // A completed fire settles its task; a double finish is refused at custody.
  const fire3 = f.claim(f.due()[0]);
  f.finish(fire3, 'completed');
  assert.equal(f.task(fire3).row.status, 'complete');
  assert.throws(
    () => f.finish(fire3, 'completed'),
    /already settled/,
    'double finish is refused at the fire custody boundary',
  );
});

test('recurring task executes across restart with fresh tasks per fire', t => {
  const f = fixture(t),
    job = f.taskJob();
  const seen = [];
  for (let i = 0; i < 3; i++) {
    const due = f.due();
    assert.equal(due.length, 1, 'slot ' + i + ' due');
    const fire = f.claim(due[0]);
    seen.push(fire.taskId);
    f.finish(fire, 'completed');
  }
  assert.equal(new Set(seen).size, 3, 'each fire owns its own task');
  try {
    f.runtime.close();
  } catch {}
  const reopened = f.open();
  t.after(() => {
    try {
      reopened.close();
    } catch {}
  });
  const parked = reopened.db
    .prepare('SELECT state FROM automation_jobs WHERE id=?')
    .get(job.id);
  assert.equal(parked.state, 'enabled', 'finished runs keep the schedule');
  const j = reopened.automations.job(job.id);
  if (j.next_due !== null && j.next_due > f.now) f.now = j.next_due;
  const fire4 = reopened.automations.claim({ id: job.id, revision: job.revision });
  assert.ok(fire4.taskId);
  assert.ok(!seen.includes(fire4.taskId));
  assert.equal(
    reopened.executions.taskByOrigin('automation:' + fire4.id).status,
    'active',
  );
  reopened.close();
});