"use strict";
// Scripted model decisions exercise real protected execution, parsers, source
// writes, review persistence and native verification. No model quality is claimed.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  http = require("node:http"),
  net = require("node:net");
const { Store } = require("../src/core.cjs"),
  { TaskService } = require("../src/tasks/service.cjs"),
  { ProjectSpecs } = require("../src/projects/service.cjs"),
  { ProjectCode } = require("../src/projects/code/service.cjs"),
  { CodingWorkspace } = require("../src/tasks/workspace.cjs"),
  { CapabilityControls } = require("../src/runtime/controls.cjs"),
  { ExecutionBridge } = require("../src/runtime/execution-bridge.cjs");
test("protected runtime uses current map tools, attaches edit impacts and records a scoped decision before real verification", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-map-runtime-")),
    project = path.join(root, "project");
  fs.mkdirSync(project);
  fs.writeFileSync(
    path.join(project, "util.cjs"),
    "function score(value) { return value + 1; }\nmodule.exports = {score};\n",
  );
  fs.writeFileSync(
    path.join(project, "view.cjs"),
    "const {score}=require('./util');\nmodule.exports = score(2);\n",
  );
  const store = new Store(path.join(root, "data")),
    chat = store.newChat("fixture", "fixture"),
    tasks = new TaskService({ store }),
    projects = new ProjectSpecs({ store });
  let p = projects.create({
    chatId: chat.id,
    name: "Score",
    idea: "Increase score",
  });
  p = projects.save({
    projectId: p.id,
    expectedRevision: p.revision,
    spec: {
      objective: "Increase score",
      audience: "Developer",
      workflow: "Call score",
      scope: "Only util.cjs",
      environment: "Windows",
      requirements: [
        {
          when: "calling score with 2",
          expected: "result is 4",
          method: "automated",
          check: "approved node check",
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
  const listener = net.createServer();
  await new Promise((r) => listener.listen(0, "127.0.0.1", r));
  const smokePort = listener.address().port;
  await new Promise((r) => listener.close(r));
  const config = {
    projectMap: true,
    chatId: chat.id,
    root: project,
    maxMinutes: 1,
    commands: [
      {
        name: "check",
        executable: process.execPath,
        args: ["-e", "process.exit(require('./util.cjs').score(2)===4?0:1)"],
        timeoutMs: 5000,
      },
    ],
    verifications: [
      { criterionId: chat.taskRecord.criteria[0].id, command: "check" },
    ],
  };
  config.commands.push({
    name: "smoke",
    executable: process.execPath,
    args: [
      "-e",
      `require('http').createServer((q,r)=>r.end('PROJECT_WORKFLOW_READY')).listen(${smokePort},'127.0.0.1')`,
    ],
    timeoutMs: 2500,
  });
  config.verificationPins =
    require("../src/execution/verification-integrity.cjs").pinVerification(
      config,
    );
  config.approval = require("../src/execution/policy.cjs").approvePolicy(
    config,
  );
  store.state.taskWorkspaces = { [chat.taskRecord.id]: config };
  store.save();
  const index = new ProjectCode({
    root: store.root,
    projects,
    watch: false,
    resolve: async () => ({
      projectId: p.id,
      taskId: chat.taskRecord.id,
      specRevision: p.specRevision,
      workspace: new CodingWorkspace({
        config,
        taskId: chat.taskRecord.id,
        dataRoot: store.root,
      }),
    }),
  });
  const memory =
    new (require("../src/projects/memory/service.cjs").ProjectMemory)({
      root: store.root,
      code: index,
      projects,
      provider: { profiles: async () => [] },
      seal: (v) => v,
      open: (v) => v,
      auto: false,
    });
  index.memory = memory;
  await memory.configure(chat.id, await memory.review(chat.id, {}));
  const checks =
    new (require("../src/projects/checks/service.cjs").ProjectChecks)({
      root: store.root,
      projects,
      tasks,
      resolve: async () => {
        const workspace = new CodingWorkspace({
          config,
          taskId: chat.taskRecord.id,
          dataRoot: store.root,
        });
        return {
          workspace,
          config,
          hash: await workspace.fingerprint(),
          identity: require("../src/tasks/service.cjs").hash(config),
        };
      },
      processAt: (port) =>
        new (require("../src/platform.cjs").PlatformAdapter)().processAt(port),
    });
  const definition = {
    checks: [
      {
        name: "Focused score",
        kind: "focused",
        method: "command",
        command: "check",
        requirementIds: ["R001"],
      },
      {
        name: "Regression score",
        kind: "regression",
        method: "command",
        command: "check",
        requirementIds: ["R001"],
      },
      {
        name: "Actual server workflow",
        kind: "smoke",
        method: "http",
        command: "smoke",
        requirementIds: ["R001"],
        demonstration:
          "Launch the fixture app and read its live workflow response",
        http: {
          port: smokePort,
          path: "/",
          status: 200,
          contains: "PROJECT_WORKFLOW_READY",
        },
      },
    ],
  };
  await checks.configure(chat.id, await checks.review(chat.id, definition));
  await assert.rejects(checks.beforeRun(chat.id), /baseline failures/);
  let view = await checks.view(chat.id);
  const baseline = view.baselines.find((r) => r.state === "failed");
  await checks.acknowledgeBaseline(chat.id, {
    revision: view.revision,
    runId: baseline.id,
    note: "The initial score assertion is the known defect this approved fixture task fixes",
  });
  await checks.beforeRun(chat.id);
  chat.projectChecksRequired = true;
  store.save();
  let requests = 0,
    reviewId,
    impactAttached = false;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const input = JSON.parse(Buffer.concat(chunks));
    requests++;
    assert.ok(input.tools.some((t) => t.function.name === "get_project_map"));
    // Current references travel after history; the trusted system prefix stays
    // stable between ordinary tool rounds and never promotes source evidence.
    assert.equal(input.messages.at(-1).role, 'user');
    assert.match(input.messages.at(-1).content, /Current local project map/);
    assert.match(input.messages.at(-1).content, /Current project memory/);
    assert.doesNotMatch(input.messages[0].content, /Current local project map|Current project memory/);
    assert.ok(
      input.tools.some((t) => t.function.name === "search_project_memory"),
    );
    let name, args;
    const last = [...input.messages].reverse().find((m) => m.role === "tool");
    if (requests === 1) {
      name = "find_code_references";
      args = { query: "score" };
    }
    if (requests === 2) {
      const r = JSON.parse(last.content);
      assert.ok(
        Array.isArray(r.matches),
        "find_code_references must return matches, got: " +
          JSON.stringify(r).slice(0, 400),
      );
      assert.ok(
        r.matches.some(
          (r) => r.path === "view.cjs" && r.kind === "resolved-import",
        ),
      );
      name = "search_project_memory";
      args = { query: "score", mode: "lexical" };
    }
    if (requests === 3) {
      const r = JSON.parse(last.content);
      assert.ok(
        Array.isArray(r.evidence),
        "memory search must return evidence, got: " +
          JSON.stringify(r).slice(0, 400),
      );
      assert.ok(
        r.evidence.some(
          (r) => r.path === "view.cjs" && r.projectId === p.id && r.sha256,
        ),
      );
      name = "read_file";
      args = { path: "util.cjs" };
    }
    if (requests === 4) {
      name = "edit_file";
      args = { path: "util.cjs", oldText: "value + 1", newText: "value + 2" };
    }
    if (requests === 5) {
      const r = JSON.parse(last.content);
      impactAttached = r.relatedChanges.reports.some((r) =>
        r.locations.some((l) => l.path === "view.cjs"),
      );
      name = "get_related_changes";
      args = { path: "util.cjs" };
    }
    if (requests === 6) {
      reviewId = JSON.parse(last.content).reports.find(
        (r) => r.path === "util.cjs",
      ).id;
      name = "record_impact_review";
      args = {
        reportId: reviewId,
        decision: "not_needed",
        note: "Caller signature is unchanged; no caller edit required within this task",
      };
    }
    if (requests === 7) {
      name = "report_blocker";
      args = {
        kind: "requirement",
        reason: "Need the agreed final publication decision",
        question:
          "Should this fixture retain its approved result in the current workspace?",
        recommendedOption: "Keep the verified result in the current workspace",
        effect: "Clarifies the existing scope; no new commands or permissions",
      };
    }
    if (requests >= 8) {
      name = "finish_task";
      args = { summary: "Ready for the approved check" };
    }
    res.setHeader("Content-Type", "text/event-stream");
    res.end(
      "data: " +
        JSON.stringify({
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: "call-" + requests,
                    type: "function",
                    function: { name, arguments: JSON.stringify(args) },
                  },
                ],
              },
            },
          ],
        }) +
        "\n\ndata: [DONE]\n\n",
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const controls = new CapabilityControls({
    root: path.join(store.root, "runtime"),
    assetKey: "7".repeat(64),
  });
  await controls.start();
  t.after(async () => {
    checks.close();
    memory.close();
    index.close();
    await controls.close();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const bridge = new ExecutionBridge({
    controls,
    store,
    host: async ({ method, args, signal }) => {
      projects.assertExecution(chat.id);
      if (method === "projectChecks")
        return checks.modelAct(chat.id, args.action, signal);
      if (method === "projectCode")
        return index.act(chat.id, args.action, args.args, "model", signal);
      if (method === "resolve")
        return {
          context: {
            connection: {
              base: "http://127.0.0.1:" + server.address().port,
              kind: "generic",
              model: "fixture",
              context: 60000,
            },
            key: "",
            system: "Approved fixture",
            generation: {},
            compression: { enabled: false },
          },
          capabilities: { tools: [], localNames: [], effects: {} },
        };
      if (method === "measure") return { tokens: 100 };
      throw Error("Unexpected host operation");
    },
  });
  const stopped = await bridge.run(chat.id, {
    signal: new AbortController().signal,
  });
  assert.equal(stopped.status, "blocked");
  const decision = await checks.view(chat.id);
  assert.equal(decision.blocker.kind, "requirement");
  assert.equal(decision.blocker.adviceSource, "model proposal");
  assert.equal(decision.blocker.requirementIds[0], "R001");
  checks.replies = new (require("../src/tasks/attention.cjs").TaskReplies)({
    store,
    tasks,
    journal: new (require("../src/execution/run-journal.cjs").RunJournal)(
      store.root,
    ),
  });
  const saved = await checks.answer(chat.id, {
    projectRevision: decision.projectRevision,
    blockerId: decision.blocker.id,
    taskId: chat.taskRecord.id,
    answer: "Keep the verified result in this same workspace as already agreed",
  });
  assert.equal(saved.started, false);
  assert.equal(saved.ready, true);
  await checks.beforeRun(chat.id);
  const result = await bridge.run(chat.id, {
    signal: new AbortController().signal,
  });
  assert.equal(result.status, "complete");
  assert.equal(requests, 8);
  assert.equal(projects.get(p.id).blockerDecisions.length, 1);
  assert.equal(impactAttached, true);
  await checks.assertCurrent(chat.id, true);
  assert.ok(
    (await checks.view(chat.id)).checks.every((c) => c.state === "passed"),
  );
  assert.equal(chat.taskRecord.criteria[0].evidence.source, "command");
  assert.equal(projects.get(p.id).relatedReviews[0].reportId, reviewId);
  assert.equal(projects.get(p.id).relatedReviews[0].source, "model");
  assert.equal(
    fs
      .readFileSync(path.join(project, "util.cjs"), "utf8")
      .includes("value + 2"),
    true,
  );
});
