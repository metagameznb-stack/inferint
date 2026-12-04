"use strict";
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  crypto = require("node:crypto"),
  net = require("node:net");
const { Store } = require("../src/core.cjs"),
  { TaskService, hash } = require("../src/tasks/service.cjs"),
  { ProjectSpecs } = require("../src/projects/service.cjs"),
  { CodingWorkspace } = require("../src/tasks/workspace.cjs"),
  { approvePolicy } = require("../src/execution/policy.cjs"),
  { pinVerification } = require("../src/execution/verification-integrity.cjs"),
  { ProjectChecks } = require("../src/projects/checks/service.cjs");
async function fixture(t, { initial = "41", nativeFiles = false } = {}) {
  const root = fs.mkdtempSync(
      path.join(os.tmpdir(), "inferint-project-checks-"),
    ),
    folder = path.join(root, "project");
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, "answer.txt"), initial);
  const store = new Store(path.join(root, "data")),
    chat = store.newChat("fixture", "fixture");
  let checks;
  const tasks = new TaskService({ store, busy: (id) => !!checks?.owns(id) }),
    projects = new ProjectSpecs({ store, busy: (id) => !!checks?.locked(id) });
  let p = projects.create({
    chatId: chat.id,
    name: "Evidence fixture",
    idea: "Return the correct answer",
  });
  p = projects.save({
    projectId: p.id,
    expectedRevision: p.revision,
    spec: {
      objective: "Return 42",
      audience: "Tester",
      workflow: "Read the answer",
      scope: "answer.txt only",
      environment: "Node",
      requirements: [
        {
          when: "reading the answer",
          expected: "it is 42",
          method: "automated",
          check: "approved check",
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
  const config = {
    chatId: chat.id,
    root: folder,
    commands: [
      {
        name: "check",
        executable: process.execPath,
        args: [
          "-e",
          "const fs=require('fs');if(fs.readFileSync('answer.txt','utf8')!=='42'){console.error('AssertionError: expected 42');process.exit(1)}",
        ],
        timeoutMs: 3000,
      },
    ],
    verifications: [
      { criterionId: chat.taskRecord.criteria[0].id, command: "check" },
    ],
    maxMinutes: 1,
  };
  config.verificationPins = pinVerification(config);
  config.approval = approvePolicy(config);
  let calls = 0,
    override = null;
  const make = () =>
    (checks = new ProjectChecks({
      root: store.root,
      projects,
      tasks,
      processAt: (port) =>
        new (require("../src/platform.cjs").PlatformAdapter)().processAt(port),
      resolve: async () => {
        const workspace = new CodingWorkspace({
          config,
          taskId: chat.taskRecord.id,
          dataRoot: store.root,
        });
        workspace.nativeFiles = nativeFiles;
        const command = workspace.command.bind(workspace);
        workspace.command = async (...a) => {
          calls++;
          return override ? override(...a) : command(...a);
        };
        return {
          workspace,
          config,
          hash: await workspace.fingerprint(),
          identity: hash(config),
        };
      },
    }));
  make();
  const definition = {
    checks: [
      {
        name: "Answer focused",
        kind: "focused",
        method: "command",
        command: "check",
        requirementIds: ["R001"],
      },
      {
        name: "Project regression",
        kind: "regression",
        method: "command",
        command: "check",
        requirementIds: ["R001"],
      },
      {
        name: "Workflow smoke",
        kind: "smoke",
        method: "manual",
        requirementIds: ["R001"],
        reviewer: "Tester",
        demonstration:
          "Open the runnable workflow and observe the correct answer",
      },
    ],
  };
  t.after(async () => {
    checks.close();
    for (let i = 0; i < 100 && checks.jobs.size; i++)
      await new Promise((r) => setTimeout(r, 20));
    fs.rmSync(root, { recursive: true, force: true });
  });
  return {
    root,
    folder,
    store,
    chat,
    tasks,
    projects,
    p,
    config,
    definition,
    get checks() {
      return checks;
    },
    get calls() {
      return calls;
    },
    setOverride(fn) {
      override = fn;
    },
    async approve(def = definition) {
      return checks.configure(chat.id, await checks.review(chat.id, def));
    },
    async waive(phase = "manual", checkId = "C003") {
      const v = await checks.view(chat.id);
      return checks.attest(chat.id, {
        revision: v.revision,
        checkId,
        phase,
        reviewer: "Fixture owner",
        note: "Explicit fixture waiver; this is not a claimed manual or automated workflow pass",
        waiver: true,
      });
    },
    restart() {
      checks.close();
      make();
    },
  };
}
test("new projects require a reviewed checks plan; unit exit codes cannot be relabelled as smoke", async (t) => {
  const f = await fixture(t);
  assert.equal(f.projects.get(f.p.id).evidenceRequired, true);
  await assert.rejects(f.checks.beforeRun(f.chat.id), /checks plan/);
  assert.equal(f.calls, 0);
  const bad = structuredClone(f.definition);
  bad.checks[2] = { ...bad.checks[0], kind: "smoke" };
  await assert.rejects(f.checks.review(f.chat.id, bad), /real HTTP launch/);
  await f.approve();
  assert.equal(f.calls, 0);
  assert.equal((await f.checks.view(f.chat.id)).checks[0].state, "not_run");
});
test("baseline failures remain visible and cannot count as a passing final result", async (t) => {
  const f = await fixture(t);
  await f.approve();
  await f.waive("baseline");
  await assert.rejects(f.checks.beforeRun(f.chat.id), /baseline failures/);
  let v = await f.checks.view(f.chat.id);
  const base = v.baselines.find((r) => r.state === "failed");
  assert.ok(base);
  await f.checks.acknowledgeBaseline(f.chat.id, {
    revision: v.revision,
    runId: base.id,
    note: "These observed existing assertion failures are the task's starting defect",
  });
  await f.checks.beforeRun(f.chat.id);
  await f.waive();
  await f.checks.run(f.chat.id, "full");
  v = await f.checks.view(f.chat.id);
  assert.equal(v.requirements[0].state, "failed");
  assert.equal(v.checks[0].preExistingFailure, true);
  await assert.rejects(
    f.checks.assertCurrent(f.chat.id, true),
    /failed, not run/,
  );
});
test("current checks bind recipe, source, spec, platform and requirement IDs and publish actual evidence", async (t) => {
  const f = await fixture(t, { initial: "42" });
  await f.approve();
  await f.waive("baseline");
  await f.checks.beforeRun(f.chat.id);
  await f.waive();
  const run = await f.checks.run(f.chat.id, "full");
  assert.equal(run.state, "passed");
  assert.equal(run.platform.os, process.platform);
  assert.ok(
    run.results[0].recipeHash &&
      run.results[0].processId &&
      run.results[0].sourceAfter,
  );
  assert.ok(
    fs.existsSync(
      f.checks.artifact(f.chat.id, {
        runId: run.id,
        checkId: "C001",
        kind: "log",
      }),
    ),
  );
  assert.throws(
    () =>
      f.checks.artifact(f.chat.id, {
        runId: "foreign-run",
        checkId: "C001",
        kind: "log",
      }),
    /not bound/,
  );
  assert.throws(
    () =>
      f.checks.artifact(f.chat.id, {
        runId: run.id,
        checkId: "C001",
        kind: "arbitrary-file",
      }),
    /recorded process artifact/,
  );
  await f.checks.publish(f.chat.id);
  const c = f.chat.taskRecord.criteria[0];
  assert.equal(c.verified, true);
  assert.equal(c.evidence.source, "user-waiver");
  assert.equal(c.evidence.workspaceHash, run.sourceHash);
  fs.writeFileSync(path.join(f.folder, "answer.txt"), "43");
  assert.equal((await f.checks.view(f.chat.id)).checks[0].state, "stale");
  await assert.rejects(f.checks.publish(f.chat.id), /stale/);
});
test("check-plan approval races and verifier edits require renewed approval", async (t) => {
  const f = await fixture(t);
  const review = await f.checks.review(f.chat.id, f.definition);
  f.projects.edit(f.p.id, f.projects.get(f.p.id).revision, (p) => {
    p.name = "Changed";
  });
  await assert.rejects(
    f.checks.configure(f.chat.id, review),
    /reviewed checks changed/,
  );
  fs.writeFileSync(path.join(f.folder, "verify.cjs"), "process.exit(0)");
  f.config.commands[0].args = ["verify.cjs"];
  f.config.verificationPins = pinVerification(f.config);
  f.config.approval = approvePolicy(f.config);
  await f.approve();
  fs.writeFileSync(
    path.join(f.folder, "verify.cjs"),
    "process.exit(0); // weakened or changed",
  );
  await assert.rejects(
    f.checks.run(f.chat.id, "full"),
    /Approved verifier changed/,
  );
});
test("unknown outcomes persist across restart and reconciliation never replays or passes a check", async (t) => {
  const f = await fixture(t);
  await f.approve();
  f.setOverride(async () => ({
    id: crypto.randomUUID(),
    status: "termination_unconfirmed",
    exitCode: null,
    stdout: "",
    stderr: "",
  }));
  const run = await f.checks.run(f.chat.id, "baseline");
  assert.equal(run.state, "interrupted");
  assert.ok((await f.checks.view(f.chat.id)).pending);
  const n = f.calls;
  f.restart();
  assert.equal(f.calls, n);
  await assert.rejects(f.checks.beforeRun(f.chat.id), /uncertain/);
  const v = await f.checks.view(f.chat.id);
  const receipt = await f.checks.reconcile(f.chat.id, {
    revision: v.revision,
    outcome: "not_executed",
    note: "Inspected the fixture process and confirmed no operation executed",
  });
  assert.equal(receipt.replayed, false);
  assert.equal(receipt.evidencePassed, false);
  assert.equal(f.calls, n);
  assert.notEqual(
    (await f.checks.view(f.chat.id)).requirements[0].state,
    "passed",
  );
});
test("manual evidence names its reviewer and waivers retain a separate baseline/current scope", async (t) => {
  const f = await fixture(t, { initial: "42" });
  await f.approve();
  let v = await f.checks.view(f.chat.id);
  await assert.rejects(
    f.checks.attest(f.chat.id, {
      revision: v.revision,
      checkId: "C003",
      phase: "manual",
      reviewer: "Someone else",
      note: "I claim I observed a workflow in this fixture",
      outcome: "passed",
    }),
    /named reviewer/,
  );
  await f.waive("baseline");
  await f.checks.beforeRun(f.chat.id);
  v = await f.checks.view(f.chat.id);
  assert.equal(v.checks[2].state, "not_run");
  await f.checks.attest(f.chat.id, {
    revision: v.revision,
    checkId: "C003",
    phase: "manual",
    reviewer: "Tester",
    note: "Scripted owner observation fixture for the named manual workflow",
    outcome: "passed",
    waiver: false,
  });
  await f.checks.run(f.chat.id, "full");
  v = await f.checks.view(f.chat.id);
  assert.equal(v.checks[2].state, "passed");
  assert.equal(v.checks[2].receipt.reviewer, "Tester");
});
test("blocker answers retain actual diagnostics and earlier decisions without restarting execution", async (t) => {
  const f = await fixture(t);
  f.checks.replies = { review: (p) => f.tasks.resume(p) };
  f.tasks.change(f.chat.id, (t) => {
    f.tasks.block(t, "Need the agreed retry behaviour");
    t.blocker = {
      kind: "requirement",
      question: "Should retry wait one or two seconds?",
      recommendedOption: "Use two seconds",
      effect: "Changes the observed retry interval",
    };
  });
  let v = await f.checks.view(f.chat.id),
    b = v.blocker;
  assert.ok(b.requirementIds.includes("R001"));
  assert.equal(b.adviceSource, "model proposal");
  const result = await f.checks.answer(f.chat.id, {
    projectRevision: v.projectRevision,
    blockerId: b.id,
    taskId: b.taskId,
    answer:
      "Use the two-second retry as already agreed; this clarifies the task",
  });
  assert.equal(result.started, false);
  assert.equal(result.ready, true);
  assert.equal(f.projects.get(f.p.id).blockerDecisions.length, 1);
  await assert.rejects(
    f.checks.answer(f.chat.id, {
      projectRevision: v.projectRevision,
      blockerId: b.id,
      taskId: b.taskId,
      answer: "Repeat",
    }),
    /Refresh the blocker/,
  );
  f.tasks.change(f.chat.id, (t) => {
    f.tasks.block(t, "Need a scope change");
    t.blocker = { kind: "requirement", question: "Add an offline fallback?" };
  });
  v = await f.checks.view(f.chat.id);
  b = v.blocker;
  const amended = await f.checks.answer(f.chat.id, {
    projectRevision: v.projectRevision,
    blockerId: b.id,
    taskId: b.taskId,
    answer: "Add the explicitly requested offline fallback",
    amendSpec: true,
  });
  assert.equal(amended.requiresSpecAcceptance, true);
  const p = f.projects.get(f.p.id);
  assert.equal(p.acceptance, null);
  assert.equal(p.blockerDecisions.length, 2);
  assert.ok(p.history.length);
  assert.ok(
    p.spec.questions.some((q) => q.answer.includes("offline fallback")),
  );
});
test("a real bounded HTTP smoke launches, probes the owned server and confirms termination", async (t) => {
  const f = await fixture(t, { initial: "42" });
  const listener = net.createServer();
  await new Promise((r) => listener.listen(0, "127.0.0.1", r));
  const port = listener.address().port;
  await new Promise((r) => listener.close(r));
  f.config.commands.push({
    name: "smoke",
    executable: process.execPath,
    args: [
      "-e",
      `require('http').createServer((q,r)=>r.end('WORKFLOW_READY')).listen(${port},'127.0.0.1')`,
    ],
    timeoutMs: 2500,
  });
  f.config.approval = approvePolicy(f.config);
  const definition = structuredClone(f.definition);
  definition.checks[2] = {
    name: "Real workflow",
    kind: "smoke",
    method: "http",
    command: "smoke",
    requirementIds: ["R001"],
    demonstration: "Launch the server and read its actual workflow response",
    http: { port, path: "/", status: 200, contains: "WORKFLOW_READY" },
  };
  await f.approve(definition);
  assert.deepEqual(f.checks.modelAct(f.chat.id, "command-policy").hostManagedCommands, ["smoke"]);
  assert.throws(() => f.checks.modelAct(f.chat.id, "approve"), /Unknown project check/);
  await f.checks.beforeRun(f.chat.id);
  f.store.state.taskWorkspaces = { [f.chat.taskRecord.id]: f.config };
  let rounds = 0;
  const { TaskExecutor } = require("../src/tasks/executor.cjs");
  const agent = new TaskExecutor({
    tasks: f.tasks, store: f.store,
    resolve: async () => ({ connection: { base: "http://127.0.0.1:1", model: "fixture", kind: "generic", context: 100000 }, system: "Fixture", generation: {} }),
    measure: async () => ({ tokens: 100 }),
    projectChecks: async (action) => f.checks.modelAct(f.chat.id, action, AbortSignal.timeout(30000)),
    complete: async (_c, _k, _m, options) => {
      rounds++;
      assert.deepEqual(options.tools.find((t) => t.function.name === "run_command").function.parameters.properties.name.enum, ["check"]);
      const name = rounds === 1 ? "run_command" : "finish_task";
      return { content: "", tool_calls: [{ id: crypto.randomUUID(), type: "function", function: { name, arguments: JSON.stringify(rounds === 1 ? { name: "smoke" } : { summary: "Verify the real workflow" }) } }] };
    },
  });
  await agent.run({ chatId: f.chat.id });
  assert.equal(f.chat.taskRecord.status, "complete");
  assert.equal(f.chat.taskRecord.pending, null);
  assert.equal(agent.journal.read(f.chat.taskRecord.executionRunId).pending, null);
  assert.equal(rounds, 2);
  const ledger = f.checks.load(f.p.id), run = ledger.runs.at(-1);
  assert.equal(ledger.runs.flatMap((r) => r.results).filter((r) => r.checkId === "C003").length, 2, "only baseline and host verification may launch the server");
  const result = run.results.find((r) => r.checkId === "C003");
  assert.equal(result.state, "passed", JSON.stringify(result));
  assert.equal(result.smoke.terminationConfirmed, true);
  assert.equal(result.smoke.probe.status, 200);
  assert.ok(result.smoke.probe.pid);
  assert.equal((await f.checks.view(f.chat.id)).checks[2].method, "http");
  // Source edits invalidate results without releasing the server reservation.
  fs.writeFileSync(path.join(f.folder, "answer.txt"), "43");
  assert.deepEqual(f.checks.commandPolicy(f.chat.id).hostManagedCommands, ["smoke"]);
  const conflicting = structuredClone(definition);
  conflicting.checks[0].command = "smoke";
  await assert.rejects(f.checks.review(f.chat.id, conflicting), /cannot also be ordinary/);
});
test("a current full suite cannot bypass the required pre-edit baseline", async (t) => {
  const f = await fixture(t, { initial: "42" });
  await f.approve();
  await f.waive();
  await f.checks.run(f.chat.id, "full");
  await assert.rejects(
    f.checks.publish(f.chat.id),
    /baseline before completion/,
  );
  assert.equal(f.chat.taskRecord.criteria[0].verified, false);
});
test("coding freezes the baseline instead of letting later results rewrite history", async (t) => {
  const f = await fixture(t, { initial: "42" });
  await f.approve();
  await f.waive("baseline");
  await f.checks.beforeRun(f.chat.id);
  const n = f.calls;
  await assert.rejects(
    f.checks.run(f.chat.id, "baseline"),
    /baseline is frozen/,
  );
  await assert.rejects(f.waive("baseline"), /baseline is frozen/);
  assert.equal(f.calls, n);
});
test("source edits during a manual confirmation invalidate both observations and waivers", async (t) => {
  const f = await fixture(t, { initial: "42" });
  await f.approve();
  const before = await f.checks.context(f.chat.id),
    v = await f.checks.view(f.chat.id);
  fs.writeFileSync(path.join(f.folder, "answer.txt"), "43");
  await assert.rejects(
    f.checks.attest(
      f.chat.id,
      {
        revision: v.revision,
        checkId: "C003",
        phase: "manual",
        reviewer: "Tester",
        outcome: "passed",
        note: "Scripted owner observation reviewed before the external edit",
        waiver: false,
      },
      before,
    ),
    /Source changed during evidence review/,
  );
  await assert.rejects(
    f.checks.attest(
      f.chat.id,
      {
        revision: v.revision,
        checkId: "C003",
        phase: "manual",
        reviewer: "Tester",
        note: "The old source was inspected before this explicit fixture waiver",
        waiver: true,
      },
      before,
    ),
    /Source changed during evidence review/,
  );
});
test("an occupied smoke port is rejected without launching or reading the unrelated server", async (t) => {
  const f = await fixture(t, { initial: "42" });
  let requests = 0;
  const server = require("node:http").createServer((q, r) => {
    requests++;
    r.end("UNRELATED");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  t.after(() => new Promise((r) => server.close(r)));
  f.config.commands.push({
    name: "smoke",
    executable: process.execPath,
    args: [
      "-e",
      `require('http').createServer((q,r)=>r.end('UNRELATED')).listen(${port},'127.0.0.1')`,
    ],
    timeoutMs: 1000,
  });
  f.config.approval = approvePolicy(f.config);
  const d = structuredClone(f.definition);
  d.checks[2] = {
    name: "Occupied workflow",
    kind: "smoke",
    method: "http",
    command: "smoke",
    requirementIds: ["R001"],
    demonstration: "Start and probe the directly owned fixture application",
    http: { port, path: "/", status: 200, contains: "UNRELATED" },
  };
  await f.approve(d);
  const run = await f.checks.run(f.chat.id, "full");
  assert.equal(run.state, "blocked");
  assert.equal(f.calls, 2);
  assert.equal(requests, 0);
  assert.equal((await f.checks.view(f.chat.id)).pending, null);
});
test("a check that edits source cannot turn exit zero into current acceptance", async (t) => {
  const f = await fixture(t, { initial: "42" });
  await f.approve();
  f.setOverride(async () => {
    fs.writeFileSync(path.join(f.folder, "answer.txt"), "44");
    return {
      id: crypto.randomUUID(),
      status: "finished",
      exitCode: 0,
      stdout: "",
      stderr: "",
    };
  });
  await f.checks.run(f.chat.id, "full");
  const v = await f.checks.view(f.chat.id);
  assert.equal(v.checks[0].state, "stale");
  assert.notEqual(v.requirements[0].state, "passed");
});
test("journal-first or ledger-first reconciliation crashes never replay or fabricate evidence", async (t) => {
  const f = await fixture(t);
  await f.approve();
  f.setOverride(async () => ({
    id: crypto.randomUUID(),
    status: "termination_unconfirmed",
    exitCode: null,
    stdout: "",
    stderr: "",
  }));
  await f.checks.run(f.chat.id, "baseline");
  const file = f.checks.file(f.p.id),
    snapshot = fs.readFileSync(file);
  let v = await f.checks.view(f.chat.id);
  const n = f.calls;
  await f.checks.reconcile(f.chat.id, {
    revision: v.revision,
    outcome: "not_executed",
    note: "Inspected this scripted uncertain launch; no execution occurred",
  });
  fs.writeFileSync(file, snapshot);
  v = await f.checks.view(f.chat.id);
  await f.checks.reconcile(f.chat.id, {
    revision: v.revision,
    outcome: "not_executed",
    note: "Repeated the same saved outcome after a simulated interrupted ledger save",
  });
  assert.equal(f.calls, n);
  await f.checks.run(f.chat.id, "baseline");
  v = await f.checks.view(f.chat.id);
  const journal = f.checks.journal.read(v.pending.journalId);
  journal.pending = null;
  journal.events = journal.events.filter((e) => e.type !== "operation_started");
  fs.writeFileSync(f.checks.journal.file(journal.id), JSON.stringify(journal));
  const receipt = await f.checks.reconcile(f.chat.id, {
    revision: v.revision,
    outcome: "not_executed",
    note: "Inspected the persisted claim from the pre-start crash window; no process launched",
  });
  assert.equal(receipt.replayed, false);
  assert.equal(receipt.evidencePassed, false);
  assert.equal(f.calls, n + 1);
});
test("results from another tested platform become stale even when source text is identical", async (t) => {
  const f = await fixture(t, { initial: "42" });
  await f.approve();
  await f.waive("baseline");
  await f.checks.beforeRun(f.chat.id);
  await f.waive();
  await f.checks.run(f.chat.id, "full");
  const state = f.checks.load(f.p.id);
  for (const run of state.runs.filter((r) => r.phase !== "baseline"))
    run.platform = { os: "other-system", arch: "other", release: "old" };
  for (const w of state.waivers.filter((w) => w.phase !== "baseline"))
    w.platform = { os: "other-system", arch: "other", release: "old" };
  f.checks.write(state);
  const view = await f.checks.view(f.chat.id);
  assert.equal(view.checks[0].state, "stale");
  await assert.rejects(f.checks.publish(f.chat.id), /stale/);
  state.plan.platform = { os: "other-system", arch: "other", release: "old" };
  f.checks.write(state);
  await assert.rejects(f.checks.beforeRun(f.chat.id), /platform/);
});
