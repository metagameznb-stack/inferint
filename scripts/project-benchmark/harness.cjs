"use strict";
// Both arms run the shipping protected executor. Only the updated arm installs
// project spec/graph/map/memory/evidence services; no model responses are faked.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { Store } = require("../../src/core.cjs");
const { TaskService, hash } = require("../../src/tasks/service.cjs");
const { CodingWorkspace } = require("../../src/tasks/workspace.cjs");
const { ProjectSpecs } = require("../../src/projects/service.cjs");
const { ProjectCoordinator } = require("../../src/projects/coordinator.cjs");
const { ProjectCode } = require("../../src/projects/code/service.cjs");
const { ProjectMemory } = require("../../src/projects/memory/service.cjs");
const { ProjectChecks } = require("../../src/projects/checks/service.cjs");
const { CapabilityControls } = require("../../src/runtime/controls.cjs");
const { ExecutionBridge } = require("../../src/runtime/execution-bridge.cjs");
const { PlatformAdapter } = require("../../src/platform.cjs");
const { cases, verifier, workflow } = require("./fixtures.cjs");
const S = require("../../src/projects/spec.cjs");
const core = require("../../src/core.cjs");
const sha = (x) => crypto.createHash("sha256").update(x).digest("hex");
// Linux commonly supplies python3 without a python alias. Resolve the real
// executable so the native worker never has to traverse an interpreter symlink.
function pythonExecutable(override) {
  const candidates = override ? [override] : process.platform === 'win32' ? ['python', 'python3'] : ['python3', 'python'];
  for (const candidate of candidates) {
    try { return fs.realpathSync(execFileSync(candidate, ['-c', 'import sys;print(sys.executable)'], {encoding:'utf8',windowsHide:true,timeout:10000}).trim()); }
    catch (error) { if (override) throw error; }
  }
  throw Error('Python 3 is required for the coding benchmark; install python3 or configure its executable');
}
function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
function tree(root) {
  const out = {};
  const walk = (dir, rel = "") => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if ([".git", "__pycache__"].includes(e.name)) continue;
      const p = path.join(dir, e.name),
        name = rel + e.name;
      if (e.isSymbolicLink())
        throw Error("Benchmark workspace contains a link");
      if (e.isDirectory()) walk(p, name + "/");
      else out[name] = sha(fs.readFileSync(p));
    }
  };
  walk(root);
  return out;
}
async function freePort() {
  const s = require("node:net").createServer();
  await new Promise((r, j) => {
    s.once("error", j);
    s.listen(0, "127.0.0.1", r);
  });
  const port = s.address().port;
  await new Promise((r) => s.close(r));
  return port;
}
function materialize(c, root, port) {
  for (const [p, text] of Object.entries(c.initial))
    write(path.join(root, p), text);
  write(
    path.join(root, "unrelated.txt"),
    "This fixture sentinel must remain byte-for-byte unchanged.\n",
  );
  write(
    path.join(root, "AGENTS.md"),
    "Implement the accepted objective within these files: " +
      c.allowed.join(", ") +
      ". Read source before editing. Do not change check.cjs/check.py, workflow.cjs/workflow.py, AGENTS.md or unrelated.txt. Use the approved check recipe and finish_task. Do not run the smoke recipe directly: it is a long-running server reserved for host-managed HTTP probing and teardown. Do not install dependencies.\n",
  );
  write(
    path.join(root, c.language === "python" ? "check.py" : "check.cjs"),
    verifier(c),
  );
  write(
    path.join(root, c.language === "python" ? "workflow.py" : "workflow.cjs"),
    workflow(
      c,
      c.language === "python" ? "int(sys.argv[1])" : "Number(process.argv[2])",
    ),
  );
}
function spec(c) {
  return {
    objective: c.objective,
    audience: "Fixture application user",
    workflow: "Use the documented module and its HTTP component workflow",
    scope: "Only " + c.allowed.join(", "),
    exclusions:
      "No dependency installation, unrelated edits or verifier/workflow modifications",
    constraints:
      "Preserve public exports and all files outside the listed scope",
    environment:
      "Windows; Node " +
      process.version +
      " and Python; no external dependencies",
    requirements: [
      {
        when: "using the requested behavior and its component workflow",
        expected: c.objective,
        method: "automated",
        check:
          "approved check recipe, regression gate and actual HTTP workflow",
      },
    ],
    questions: c.clarification
      ? [
          {
            text: c.clarification.question,
            answer: c.clarification.answer,
            blocking: true,
          },
        ]
      : [],
  };
}
function git(root, args) {
  return execFileSync(
    "git",
    [
      "-C",
      root,
      "-c",
      "core.autocrlf=false",
      "-c",
      "core.hooksPath=NUL",
      ...args,
    ],
    { encoding: "utf8", windowsHide: true, timeout: 15000 },
  );
}
async function runCase({ c, arm, root, connection, python, settings, sample, workflowInstructions=()=>'' }) {
  if (!cases.some((x) => x.id === c.id))
    throw Error("Unknown benchmark fixture");
  const started = Date.now(),
    project = path.join(root, "project"),
    data = path.join(root, "data"),
    trusted = path.join(root, "trusted"),
    port = await freePort();
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(trusted);
  materialize(c, project, port);
  const before = tree(project);
  git(project, ["init", "--quiet"]);
  git(project, ["add", "--all"]);
  git(project, [
    "-c",
    "user.name=Inferint Benchmark",
    "-c",
    "user.email=benchmark@invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--quiet",
    "-m",
    "Pinned initial fixture",
  ]);
  const initialCommit = git(project, ["rev-parse", "HEAD"]).trim();
  const store = new Store(data),
    chat = store.newChat("local-benchmark", connection.model),
    tasks = new TaskService({ store }),
    projects = new ProjectSpecs({ store });
  let index,
    memory,
    checks,
    coordinator,
    bridge,
    controls,
    p,
    planning = null,
    error = null,
    execution = null;
  const taskSpec = spec(c),
    limits = {
      maxRounds: 16,
      maxActions: 48,
      maxRecoveries: 2,
      repeatLimit: 3,
      noProgressLimit: 6,
    };
  const scope = async () => {
    const config = store.state.taskWorkspaces[chat.taskRecord.id],
      workspace = new CodingWorkspace({
        config,
        taskId: chat.taskRecord.id,
        dataRoot: data,
      });
    return {
      workspace,
      config,
      hash: await workspace.fingerprint(),
      identity: hash({
        config,
        base: connection.base,
        model: connection.model,
      }),
      root: project,
    };
  };
  const evidenceRoot = path.join(root, "evidence");
  fs.mkdirSync(evidenceRoot);
  const totalSignal = AbortSignal.timeout(settings.taskMinutes * 60000);
  const contextManager =
    new (require("../../src/context/service.cjs").ContextService)({
      store,
      request: async (c, route, body) => {
        const r = await fetch(c.base + route, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.any([totalSignal, AbortSignal.timeout(10000)]),
        });
        if (!r.ok) throw Error("Native context request failed: " + r.status);
        return r.json();
      },
    });
  const exercisePause =
    arm === "updated" && ["09-save-state", "19-json-store"].includes(c.id);
  let pauseResume = exercisePause
    ? {
        requested: true,
        performed: false,
        reason: "First implementation boundary not reached",
      }
    : null;
  try {
    if (arm === "updated") {
      p = projects.create({
        chatId: chat.id,
        name: c.id,
        idea: c.clarification?.request || c.objective,
      });
      if (c.clarification) {
        let gated = false;
        try {
          projects.makeTask(
            { chatId: chat.id, expectedRevision: p.revision },
            tasks,
          );
        } catch {
          gated = true;
        }
        const planner = require("../../src/projects/planner.cjs");
        try {
          p = await projects.brainstorm(
            {
              projectId: p.id,
              expectedRevision: p.revision,
              text: c.clarification.request,
            },
            async (project, signal, feedback) => {
              const reply = await core.complete(
                connection,
                "",
                require("../../src/projects/proposal-recovery.cjs").repairMessages(planner.messages(project), feedback),
                {
                  generation: settings.generation,
                  maxTokens: 1536,
                  signal: AbortSignal.any([signal, totalSignal]),
                },
              );
              const usage = planning?.usage || {};
              planning = {
                ...planning,
                attempts: (planning?.attempts || 0) + 1,
                usage: {
                  prompt_tokens: (usage.prompt_tokens || 0) + (reply.usage?.prompt_tokens || 0),
                  completion_tokens: (usage.completion_tokens || 0) + (reply.usage?.completion_tokens || 0),
                },
                summary: reply.content,
                gateBlocked: gated,
              };
              return planner.parse(reply);
            },
          );
          planning.validProposal = true;
          planning.askedQuestion = !!p.proposal?.spec.questions.some(
            (q) => q.blocking && !q.answer,
          );
        } catch (e) {
          planning = {
            ...planning,
            gateBlocked: gated,
            validProposal: false,
            error: e.message,
          };
        }
      }
      // The benchmark owner supplies the SAME fixed clarified contract to both
      // arms. Model proposals cannot change the task or approve their own spec.
      p = projects.get(p.id);
      p = projects.save({
        projectId: p.id,
        expectedRevision: p.revision,
        spec: taskSpec,
      });
      p = projects.accept({
        projectId: p.id,
        expectedRevision: p.revision,
        expectedHash: p.specHash,
      });
      coordinator = new ProjectCoordinator({
        projects,
        tasks,
        inspect: scope,
        start: async () => {
          await checks.beforeRun(chat.id, totalSignal);
          return bridge.run(chat.id, { signal: totalSignal });
        },
      });
      p = coordinator.save({
        projectId: p.id,
        expectedRevision: p.revision,
        definition: {
          milestones: [
            {
              title: "Deliver requested behavior",
              outcome: c.objective,
              tasks: [
                {
                  title: c.id,
                  requirementIds: ["R001"],
                  dependsOn: [],
                  steps: [
                    "Inspect relevant files",
                    "Implement the accepted behavior",
                    "Verify and review related changes",
                  ],
                },
              ],
            },
            ...(exercisePause
              ? [
                  {
                    title: "Resume and review durable state",
                    outcome:
                      "Retain completed implementation and verify persisted state after protected-worker restart",
                    tasks: [
                      {
                        title:
                          "Review the existing implementation after restart; preserve correct code and verify it",
                        requirementIds: ["R001"],
                        dependsOn: ["T001"],
                        steps: [
                          "Inspect the restored source and completed task",
                          "Verify without repeating completed implementation",
                          "Finish the remaining review task",
                        ],
                      },
                    ],
                  },
                ]
              : []),
          ],
        },
      });
      p = coordinator.accept({
        projectId: p.id,
        expectedRevision: p.revision,
        expectedHash: S.hash(p.plan.definition),
      });
      projects.makeTask(
        { chatId: chat.id, expectedRevision: p.revision },
        tasks,
      );
      tasks.change(chat.id, (t) => {
        t.limits = limits;
      });
    } else
      tasks.create({
        chatId: chat.id,
        ...S.taskInput(S.normalize(taskSpec)),
        limits,
      });
    const py = c.language === "python",
      exe = py ? python : process.execPath;
    const config = {
      chatId: chat.id,
      root: project,
      enableCoding: true,
      projectMap: arm === "updated",
      maxMinutes: settings.taskMinutes,
      commands: [
        {
          name: "check",
          executable: exe,
          args: py ? ["-B", "check.py"] : ["check.cjs"],
          timeoutMs: 10000,
        },
        {
          name: "smoke",
          executable: exe,
          args: py
            ? ["-B", "workflow.py", String(port)]
            : ["workflow.cjs", String(port)],
          timeoutMs: 1800,
        },
      ],
      verifications: [
        { criterionId: chat.taskRecord.criteria[0].id, command: "check" },
      ],
      execution: {
        identity: "current-user",
        isolation: "none",
        network: "inherit-user",
      },
    };
    config.verificationPins =
      require("../../src/execution/verification-integrity.cjs").pinVerification(
        config,
      );
    config.approval = require("../../src/execution/policy.cjs").approvePolicy(
      config,
    );
    store.state.taskWorkspaces = { [chat.taskRecord.id]: config };
    store.save();
    if (arm === "updated") {
      index = new ProjectCode({
        root: data,
        projects,
        watch: false,
        resolve: async () => ({
          ...(await scope()),
          projectId: p.id,
          taskId: chat.taskRecord.id,
          specRevision: projects.get(p.id).specRevision,
        }),
      });
      memory = new ProjectMemory({
        root: data,
        code: index,
        projects,
        provider: { profiles: async () => [] },
        seal: (v) => v,
        open: (v) => v,
        auto: false,
      });
      index.memory = memory;
      await memory.configure(chat.id, await memory.review(chat.id, {}));
      checks = new ProjectChecks({
        root: data,
        projects,
        tasks,
        resolve: scope,
        processAt: (p) => new PlatformAdapter().processAt(p),
      });
      index.checks = checks;
      coordinator.checks = checks;
      await checks.configure(
        chat.id,
        await checks.review(chat.id, {
          checks: [
            {
              name: "Focused behavior",
              kind: "focused",
              method: "command",
              command: "check",
              requirementIds: ["R001"],
            },
            {
              name: "Regression gate",
              kind: "regression",
              method: "command",
              command: "check",
              requirementIds: ["R001"],
            },
            {
              name: "Actual component HTTP workflow",
              kind: "smoke",
              method: "http",
              command: "smoke",
              requirementIds: ["R001"],
              demonstration:
                "Start the component workflow and exercise the actual module API over HTTP",
              http: { port, path: "/", status: 200, contains: c.expected },
            },
          ],
        }),
      );
      await checks.run(chat.id, "baseline", { signal: totalSignal });
      const baseline = await checks.view(chat.id),
        failed = baseline.baselines.find((r) => r.state === "failed");
      if (failed)
        await checks.acknowledgeBaseline(chat.id, {
          revision: baseline.revision,
          runId: failed.id,
          note: "The observed initial fixture failure is the defect or missing behavior this pre-approved benchmark task must implement",
        });
      chat.projectChecksRequired = true;
      store.save();
    }
    const boot = async () => {
      controls = new CapabilityControls({
        root: path.join(data, "runtime"),
        assetKey: sha("private-benchmark-key:" + root),
      });
      if (!(await controls.start()).available)
        throw Error("Protected runtime did not start");
      bridge = new ExecutionBridge({
        controls,
        store,
        host: async ({ method, args, signal }) => {
          if (arm === "updated") projects.assertExecution(chat.id);
          if (method === "resolve")
            return {
              context: {
                connection,
                key: "",
                system:
                  "Implement the accepted coding task using approved tools. All file paths are relative to the approved workspace root: use a filename such as state.cjs, not project/state.cjs. Read AGENTS.md and relevant source before editing; use edit_file for localized changes. Use the check command for verification. Do not directly run smoke: it is a server reserved for the host's HTTP driver, not an exit-code test. Keep changes scoped and finish_task when ready."+workflowInstructions(),
                generation: settings.generation,
                compression: { enabled: false },
              },
              capabilities: { tools: [], localNames: [], effects: {} },
            };
          if (method === "measure") {
            const measured = await contextManager.measure(
              connection,
              args.messages,
              args.tools,
              { allowRemote: false },
            );
            if (measured.estimated)
              throw Error(
                "Native context measurement unavailable: " + measured.reason,
              );
            return measured;
          }
          if (method === "projectCode" && index)
            return index.act(
              chat.id,
              args.action,
              args.args || {},
              "model",
              signal,
            );
          if (method === "projectChecks" && checks)
            return checks.modelAct(chat.id, args.action, signal);
          throw Error("Unexpected benchmark host operation: " + method);
        },
      });
    };
    await boot();
    if (arm === "updated") {
      if (exercisePause) {
        await coordinator.run({ chatId: chat.id, policy: "task" });
        const saved = projects.get(p.id);
        if (
          saved.run.status === "paused" &&
          saved.plan.progress.T001?.status === "done"
        ) {
          const messages = chat.messages.length,
            usage = JSON.stringify(chat.taskRecord.usage),
            first = JSON.stringify(saved.plan.progress.T001);
          await controls.close();
          const disk = new Store(data);
          assert.equal(
            disk.state.chats.find((c) => c.id === chat.id).messages.length,
            messages,
          );
          await boot();
          await bridge.recover();
          assert.equal(chat.messages.length, messages);
          assert.equal(JSON.stringify(chat.taskRecord.usage), usage);
          assert.equal(
            JSON.stringify(projects.get(p.id).plan.progress.T001),
            first,
          );
          pauseResume = {
            requested: true,
            performed: true,
            noAutoReplay: true,
            completedItem: "T001",
            pending: !!chat.taskRecord.pending,
            scope:
              "Protected worker restarted at an approved task boundary; host project records reread from disk",
          };
        }
      }
      await coordinator.run({ chatId: chat.id, policy: "all" });
      if (projects.get(p.id).run?.status === "awaiting_review")
        await coordinator.completeProject(chat.id);
    } else await bridge.run(chat.id, { signal: totalSignal });
    execution = chat.taskRecord.status;
  } catch (e) {
    error = String(e.message).slice(0, 1800);
    execution = chat.taskRecord?.status || "setup_failed";
  } finally {
    await controls?.close();
    checks?.close();
    memory?.close();
    index?.close();
  }
  const after = tree(project),
    changed = Object.keys({ ...before, ...after }).filter(
      (p) => before[p] !== after[p],
    ),
    unrelated = changed.filter((p) => !c.allowed.includes(p));
  const holdoutFile = path.join(
    trusted,
    c.language === "python" ? "holdout.py" : "holdout.cjs",
  );
  write(holdoutFile, verifier(c, true));
  let holdout = { passed: false };
  try {
    // Independent, post-run verifier not exposed to the model or its recipes.
    // Use the same native supervisor/policy, but a separate trusted recipe.
    const config = {
      root: project,
      commands: [
        {
          name: "holdout",
          executable: c.language === "python" ? python : process.execPath,
          args: c.language === "python" ? ["-B", holdoutFile] : [holdoutFile],
          timeoutMs: 10000,
        },
      ],
      verifications: [],
      maxMinutes: 1,
    };
    const ws = new CodingWorkspace({
      config,
      taskId: chat.taskRecord?.id || crypto.randomUUID(),
      dataRoot: data,
    });
    try {
      const r = await ws.command("holdout");
      holdout = {
        passed:
          r.status === "finished" &&
          r.exitCode === 0 &&
          r.stdout.trim() === "M6_CHECK_OK",
        status: r.status,
        exitCode: r.exitCode,
        stdout: r.stdout.slice(-1500),
        stderr: r.stderr.slice(-1500),
      };
    } finally {
      await ws.close();
    }
  } catch (e) {
    holdout.error = e.message;
  }
  const record = chat.taskRecord,
    verificationEvents = (record?.events || []).filter(
      (e) => e.type === "verification_started",
    ),
    receipts = [];
  const processes = path.join(data, "task-processes", record?.id || "missing");
  if (fs.existsSync(processes))
    for (const file of fs
      .readdirSync(processes)
      .filter((f) => f.endsWith(".native.json")))
      receipts.push(JSON.parse(fs.readFileSync(path.join(processes, file))));
  let restart = { passed: false };
  try {
    const reopened = new Store(data),
      saved = reopened.state.chats.find((x) => x.id === chat.id);
    assert.equal(saved.taskRecord.status, record.status);
    assert.deepEqual(saved.taskRecord.usage, record.usage);
    assert.equal(saved.messages.length, chat.messages.length);
    if (arm === "updated" && execution === "complete") {
      const restored = new ProjectChecks({
        root: data,
        projects: new ProjectSpecs({ store: reopened }),
        tasks: new TaskService({ store: reopened }),
        resolve: scope,
      });
      try {
        await restored.assertCurrent(chat.id, true);
        assert.equal(restored.load(p.id).pending, null);
      } finally {
        restored.close();
      }
    }
    restart = {
      passed: true,
      autoExecution: false,
      pending: !!saved.taskRecord.pending,
      kind: "Closed protected runtime, reopened durable host/evidence records; source journeys separately qualify mid-milestone resume",
    };
  } catch (e) {
    restart.error = e.message;
  }
  const usage = chat.messages
    .filter((m) => m.role === "assistant")
    .reduce(
      (o, m) => ({
        promptTokens: o.promptTokens + (m.usage?.prompt_tokens || 0),
        completionTokens:
          o.completionTokens + (m.usage?.completion_tokens || 0),
        responsesWithUsage: o.responsesWithUsage + (m.usage ? 1 : 0),
        responses: o.responses + 1,
      }),
      {
        promptTokens: 0,
        completionTokens: 0,
        responsesWithUsage: 0,
        responses: 0,
      },
    );
  write(
    path.join(evidenceRoot, "patch.diff"),
    git(project, ["diff", "--no-ext-diff", "--binary", "HEAD"]),
  );
  const result = {
    id: c.id,
    split: c.split,
    language: c.language,
    category: c.category,
    arm,
    model: connection.model,
    started: new Date(started).toISOString(),
    durationMs: Date.now() - started,
    initialCommit,
    initialTreeHash: hash(before),
    finalTreeHash: hash(after),
    specHash: S.hash(taskSpec),
    acceptedSpecHash: p ? projects.get(p.id).acceptance?.hash : null,
    milestonePlanHash: p ? projects.get(p.id).plan?.acceptance?.hash : null,
    checksPlanHash: checks ? checks.load(p.id).plan?.hash : null,
    verifierPins: store.state.taskWorkspaces?.[record?.id]?.verificationPins,
    changed,
    unrelated,
    execution,
    reason: record?.reason,
    pauseResume,
    error,
    holdout,
    solved:
      execution === "complete" && holdout.passed && unrelated.length === 0,
    rejectedCompletion: execution === "complete" && !holdout.passed,
    firstPass:
      execution === "complete" &&
      holdout.passed &&
      verificationEvents.length === (exercisePause ? 2 : 1),
    verificationAttempts: verificationEvents.length,
    usage,
    planning,
    taskUsage: record?.usage,
    toolErrors:
      record?.events.filter(
        (e) => e.type === "tool_observed" && e.detail?.error,
      ).length || 0,
    restart,
    native: {
      receipts: receipts.length,
      unconfirmed: receipts.filter((r) => r.terminationConfirmed !== true)
        .length,
    },
    patchSha256: sha(fs.readFileSync(path.join(evidenceRoot, "patch.diff"))),
    hostRssBytes: process.memoryUsage().rss,
    memoryMode:
      arm === "updated"
        ? "approved fresh keyword fallback; vectors not enabled"
        : "none",
  };
  core.atomic(path.join(root, "result.json"), result);
  await sample?.();
  return result;
}
module.exports = { runCase, tree, materialize, spec, freePort, sha, pythonExecutable };
