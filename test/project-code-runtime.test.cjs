"use strict";
// Scripted model decisions exercise real protected execution, parsers, source
// writes, review persistence and native verification. No model quality is claimed.
const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  http = require("node:http");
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
  let requests = 0,
    reviewId,
    impactAttached = false;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const input = JSON.parse(Buffer.concat(chunks));
    requests++;
    assert.ok(input.tools.some((t) => t.function.name === "get_project_map"));
    assert.match(input.messages[0].content, /Current local project map/);
    assert.match(input.messages[0].content, /Current project memory/);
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
    if (requests >= 7) {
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
  const result = await bridge.run(chat.id, {
    signal: new AbortController().signal,
  });
  assert.equal(result.status, "complete");
  assert.equal(requests, 7);
  assert.equal(impactAttached, true);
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
