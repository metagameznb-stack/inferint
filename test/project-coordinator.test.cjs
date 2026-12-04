"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { Store } = require("../src/core.cjs"),
  { TaskService } = require("../src/tasks/service.cjs"),
  { ProjectSpecs } = require("../src/projects/service.cjs"),
  { ProjectCoordinator } = require("../src/projects/coordinator.cjs"),
  P = require("../src/projects/plan.cjs"),
  S = require("../src/projects/spec.cjs");
function definition() {
  return {
    milestones: [
      {
        id: "M001",
        title: "Greeting",
        outcome: "Greeting saved",
        tasks: [
          {
            id: "T001",
            title: "Add greeting",
            requirementIds: ["R001"],
            dependsOn: [],
            steps: ["Add the greeting", "Check it"],
          },
          {
            id: "T002",
            title: "Persist greeting",
            requirementIds: ["R001"],
            dependsOn: ["T001"],
            steps: ["Persist the greeting", "Check reopen"],
          },
        ],
      },
      {
        id: "M002",
        title: "Cancel",
        outcome: "Cancellation retained",
        tasks: [
          {
            id: "T003",
            title: "Handle cancellation",
            requirementIds: ["R002"],
            dependsOn: ["T002"],
            steps: ["Implement cancellation", "Check unchanged state"],
          },
        ],
      },
    ],
  };
}
function fixture(t) {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "inferint-project-coordinator-"),
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const store = new Store(root),
    chat = store.newChat("server", "model"),
    tasks = new TaskService({ store });
  let coordinator,
    source = "source-0",
    identity = "identity-1",
    hook = null,
    runs = [],
    stops = 0;
  const projects = new ProjectSpecs({
    store,
    busy: (id) => !!coordinator?.owns(id),
  });
  let p = projects.create({
    chatId: chat.id,
    name: "Greeting",
    idea: "Save a greeting and support cancel",
  });
  p = projects.save({
    projectId: p.id,
    expectedRevision: p.revision,
    spec: {
      objective: "Save a greeting with cancel",
      audience: "Desktop user",
      workflow: "Save or cancel",
      scope: "Only greeting",
      environment: "Windows",
      requirements: [
        {
          when: "saving a greeting",
          expected: "greeting persists on reopening",
          method: "automated",
          check: "restart fixture",
        },
        {
          when: "cancelling an edit",
          expected: "saved greeting is unchanged",
          method: "manual",
          check: "cancel demo",
          reviewer: "Tester",
        },
      ],
    },
  });
  p = projects.accept({
    projectId: p.id,
    expectedRevision: p.revision,
    expectedHash: p.specHash,
  });
  projects.makeTask({ chatId: chat.id, expectedRevision: p.revision }, tasks);
  const inspect = async () => ({
    hash: source,
    identity,
    root: "fixture-workspace",
    model: "fixture",
  });
  const start = async () => {
    coordinator.assertExecution(chat.id);
    const step = chat.taskRecord.projectStep;
    runs.push(step.itemId);
    if (hook && (await hook(step)) === false) return;
    source = "source-" + runs.length;
    tasks.change(chat.id, (t) => {
      for (const c of t.criteria.filter((c) =>
        step.criterionIds.includes(c.id),
      )) {
        c.verified = true;
        c.evidence = {
          source: "command",
          workspaceHash: source,
          note: "approved check passed",
        };
      }
      t.projectResult = {
        itemId: step.itemId,
        planHash: step.planHash,
        workspaceHash: source,
        criterionIds: step.criterionIds,
        evidence: t.criteria
          .filter((c) => step.criterionIds.includes(c.id))
          .map((c) => ({ criterionId: c.id, ...c.evidence })),
        at: new Date().toISOString(),
      };
      t.status = "needs_review";
    });
  };
  coordinator = new ProjectCoordinator({
    projects,
    tasks,
    inspect,
    start,
    stop: () => stops++,
  });
  const id = p.id;
  p = coordinator.save({
    projectId: id,
    expectedRevision: projects.view(id).revision,
    definition: definition(),
  });
  p = coordinator.accept({
    projectId: id,
    expectedRevision: p.revision,
    expectedHash: S.hash(p.plan.definition),
  });
  return {
    store,
    chat,
    tasks,
    projects,
    coordinator,
    id,
    runs,
    inspect,
    start,
    setSource: (v) => (source = v),
    setIdentity: (v) => (identity = v),
    setHook: (v) => (hook = v),
    getStops: () => stops,
    view: () => coordinator.view(id),
  };
}
test("a new approved graph task can reread earlier evidence without inheriting a completed task's stagnation", async (t) => {
  const f = fixture(t),
    read = () => {
      f.tasks.beforeTool(f.chat.id, {
        callId: "read-" + require("node:crypto").randomUUID(),
        name: "read_file",
        args: { path: "greeting.txt" },
        effect: "read",
      });
      const pending = f.chat.taskRecord.pending;
      f.tasks.afterTool(f.chat.id, {
        callId: pending.callId,
        result: JSON.stringify({
          path: "greeting.txt",
          sha256: "1".repeat(64),
          content: "Welcome",
        }),
      });
    };
  f.setHook(() => {
    f.tasks.begin(f.chat.id);
    f.tasks.change(f.chat.id, (r) => {
      r.limits.noProgressLimit = 3;
      r.usage.rounds = 4;
      r.usage.recoveries = 1;
    });
    read();
    for (let i = 0; i < 2; i++) {
      const callId = "control-" + i;
      f.tasks.beforeTool(f.chat.id, {
        callId,
        name: "update_plan",
        args: { i },
        effect: "control",
      });
      f.tasks.afterTool(f.chat.id, { callId, result: "update_plan" });
    }
  });
  await f.coordinator.run({ chatId: f.chat.id, policy: "task" });
  const before = structuredClone(f.chat.taskRecord);
  assert.equal(before.progress.noProgress, 2);
  let entered, observed;
  f.setHook(() => {
    entered = structuredClone(f.chat.taskRecord);
    f.tasks.begin(f.chat.id);
    read();
    observed = structuredClone(f.chat.taskRecord);
  });
  await f.coordinator.run({ chatId: f.chat.id, policy: "task" });
  assert.equal(entered.progress.noProgress, 0);
  assert.deepEqual(entered.progress.seen, []);
  assert.equal(entered.progress.generation, before.progress.generation);
  assert.deepEqual(entered.progress.evidence, before.progress.evidence);
  assert.deepEqual(entered.usage, before.usage);
  assert.equal(observed.status, "active");
  assert.equal(observed.usage.recoveries, before.usage.recoveries);
  assert.equal(observed.progress.noProgress, 0);
});
test("resuming the same interrupted graph task preserves its loop history and cumulative budgets", async (t) => {
  const f = fixture(t);
  f.setHook(() => {
    f.tasks.change(f.chat.id, (r) => {
      r.status = "interrupted";
      r.progress.noProgress = 2;
      r.progress.repeat = 1;
      r.progress.seen = ["earlier-observation"];
      r.progress.trail = [{ action: "earlier-action", key: "earlier-key" }];
      r.usage = { rounds: 4, actions: 5, recoveries: 1 };
    });
    return false;
  });
  await f.coordinator.run({ chatId: f.chat.id, policy: "task" });
  f.tasks.resume({
    chatId: f.chat.id,
    approach:
      "Explicitly continue the interrupted task within its existing authority and remaining budget",
  });
  const before = structuredClone(f.chat.taskRecord);
  let entered;
  f.setHook(() => {
    entered = structuredClone(f.chat.taskRecord);
    f.tasks.change(f.chat.id, (r) => {
      r.status = "interrupted";
    });
    return false;
  });
  await f.coordinator.run({ chatId: f.chat.id, policy: "task" });
  assert.deepEqual(entered.progress, before.progress);
  assert.deepEqual(entered.usage, before.usage);
});
test("plan validation rejects cycles, unknown requirements, omissions and duplicate IDs", (t) => {
  const f = fixture(t),
    s = f.view().spec;
  let d = definition();
  d.milestones[0].tasks[0].dependsOn = ["T002"];
  assert.throws(() => P.normalize(d, s), /Dependencies/);
  d = definition();
  d.milestones[1].tasks[0].requirementIds = ["R999"];
  assert.throws(() => P.normalize(d, s), /existing requirements/);
  d = definition();
  d.milestones.pop();
  assert.throws(() => P.normalize(d, s), /covered/);
  d = definition();
  d.milestones[0].tasks[1].id = "T001";
  assert.throws(() => P.normalize(d, s), /ordered/);
});
test("one-task and milestone policies enforce dependencies and stop boundaries", async (t) => {
  const f = fixture(t);
  await f.coordinator.run({ chatId: f.chat.id, policy: "task" });
  assert.deepEqual(f.runs, ["T001"]);
  assert.equal(f.view().run.status, "paused");
  await f.coordinator.run({ chatId: f.chat.id, policy: "milestone" });
  assert.deepEqual(f.runs, ["T001", "T002"]);
  assert.equal(f.view().run.status, "paused");
  assert.equal(f.view().plan.progress.T001.evidenceState, "stale");
  await f.coordinator.run({ chatId: f.chat.id, policy: "all" });
  assert.deepEqual(f.runs, ["T001", "T002", "T003"]);
  assert.equal(f.view().run.status, "awaiting_review");
  await assert.rejects(f.coordinator.completeProject(f.chat.id), /stale/);
  for (const c of f.chat.taskRecord.criteria)
    await f.coordinator.recordVerification({
      chatId: f.chat.id,
      criterionId: c.id,
      note: "Reviewed on current source",
    });
  await f.coordinator.completeProject(f.chat.id);
  assert.equal(f.view().run.status, "complete");
});
test("run-through executes every eligible task while a selected milestone stops before the next", async (t) => {
  const f = fixture(t);
  await f.coordinator.run({
    chatId: f.chat.id,
    policy: "milestone",
    milestoneId: "M002",
  });
  assert.deepEqual(f.runs, ["T001", "T002", "T003"]);
  assert.throws(
    () => f.coordinator.run({ chatId: f.chat.id, policy: "all" }),
    /All planned/,
  );
});
test("pause waits for the active task and does not start another", async (t) => {
  const f = fixture(t);
  f.setHook(async () => {
    f.coordinator.pause({ projectId: f.id });
    assert.throws(
      () =>
        f.projects.save({
          projectId: f.id,
          expectedRevision: f.view().revision,
          spec: f.view().spec,
        }),
      /Stop/,
    );
  });
  await f.coordinator.run({ chatId: f.chat.id, policy: "all" });
  assert.deepEqual(f.runs, ["T001"]);
  assert.equal(f.view().run.status, "paused");
});
test("stop retains an uncertain action and cannot replay it on resume", async (t) => {
  const f = fixture(t);
  f.setHook(async () => {
    f.coordinator.stopNow({ projectId: f.id });
    f.tasks.change(f.chat.id, (t) => {
      t.status = "interrupted";
      t.pending = {
        callId: "unresolved",
        name: "run_command",
        effect: "write",
        detail: {},
      };
    });
    return false;
  });
  await f.coordinator.run({ chatId: f.chat.id, policy: "all" });
  assert.equal(f.getStops(), 1);
  assert.equal(f.view().run.status, "interrupted");
  assert.ok(f.chat.taskRecord.pending);
  await assert.rejects(
    f.coordinator.run({ chatId: f.chat.id, policy: "all" }),
    /uncertain/,
  );
  assert.deepEqual(f.runs, ["T001"]);
});
test("external source changes retain completed tasks, mark checks stale and require explicit review", async (t) => {
  const f = fixture(t);
  await f.coordinator.run({ chatId: f.chat.id, policy: "milestone" });
  f.setSource("external-edit");
  await assert.rejects(
    f.coordinator.run({ chatId: f.chat.id, policy: "all" }),
    /changed/,
  );
  let p = f.view();
  assert.equal(p.run.status, "needs_review");
  assert.equal(p.plan.progress.T001.status, "done");
  assert.equal(p.plan.progress.T002.evidenceState, "stale");
  assert.equal(
    f.chat.taskRecord.criteria.some((c) => c.verified),
    false,
  );
  await f.coordinator.sourceReview({
    projectId: f.id,
    expectedRevision: p.revision,
    expectedSourceHash: p.run.sourceReview.hash,
    note: "Reviewed the external change",
  });
  await f.coordinator.run({ chatId: f.chat.id, policy: "all" });
  assert.deepEqual(f.runs, ["T001", "T002", "T003"]);
});
test("manual acceptance pauses without replaying implementation and records a reviewed result", async (t) => {
  const f = fixture(t);
  f.setHook(async () => {
    f.tasks.proposed(f.chat.id);
    return false;
  });
  await f.coordinator.run({ chatId: f.chat.id, policy: "all" });
  assert.equal(f.view().plan.progress.T001.status, "awaiting_review");
  assert.throws(
    () => f.coordinator.run({ chatId: f.chat.id, policy: "all" }),
    /not be replayed/,
  );
  const c = f.chat.taskRecord.criteria[0];
  await f.coordinator.recordVerification({
    chatId: f.chat.id,
    criterionId: c.id,
    note: "Manual greeting demonstration passed",
  });
  const p = f.view();
  await f.coordinator.completeManual({
    projectId: f.id,
    expectedRevision: p.revision,
    note: "Reviewed greeting behavior",
  });
  assert.equal(f.view().plan.progress.T001.status, "done");
  assert.deepEqual(f.runs, ["T001"]);
});
test("restart does not auto-run and a spec edit invalidates the graph without erasing its history", async (t) => {
  const f = fixture(t);
  await f.coordinator.run({ chatId: f.chat.id, policy: "task" });
  let p = f.projects.get(f.id);
  p.run.status = "running";
  f.projects.write(p);
  const fresh = new ProjectCoordinator({
    projects: f.projects,
    tasks: f.tasks,
    inspect: f.inspect,
    start: f.start,
  });
  assert.equal(fresh.view(f.id).run.status, "interrupted");
  assert.deepEqual(f.runs, ["T001"]);
  p = f.view();
  p = f.projects.save({
    projectId: f.id,
    expectedRevision: p.revision,
    spec: { ...p.spec, constraints: "Revised scope" },
  });
  assert.equal(p.plan, undefined);
  assert.ok(p.history.at(-1).plan.progress.T001);
  assert.throws(() => f.projects.assertExecution(f.chat.id), /specification/);
});

test('project settlement notifies queued-input admission only after coordinator ownership is released',async t=>{
 const f=fixture(t),settled=[];f.coordinator.settled=id=>settled.push({id,owns:f.coordinator.owns(id)});await f.coordinator.run({chatId:f.chat.id,policy:'task'});assert.deepEqual(settled,[{id:f.chat.id,owns:false}]);
});
