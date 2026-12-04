"use strict";
// Actual protected execution and native checks; only model output and the
// approval click are fixtures. Every artifact lives in a marked test profile.
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict");
async function run({
  app,
  win,
  store,
  projects,
  coordinator,
  dialog,
  renderErrors,
}) {
  const root = store.root,
    restart = process.argv.includes("--project-spec-restart");
  if (
    (app.isPackaged &&
      !require("./packaged-qualification.cjs").authorize(app, root)) ||
    path.resolve(process.env.INFERINT_PROJECT_SPEC_TEST_DIR || ".") !==
      path.resolve(root) ||
    !fs.existsSync(path.join(root, ".project-spec-test"))
  )
    throw Error("Use a marked disposable milestone profile");
  const result = {
      passed: false,
      sourceApp: !app.isPackaged,
      packaged: app.isPackaged,
      archiveSha256: app.isPackaged
        ? process.env.INFERINT_QUALIFICATION_ARCHIVE_SHA256
        : null,
      modelFixture: true,
      restart,
    },
    rounds = new Map();
  let server,
    chatId,
    id,
    modelCalls = 0,
    planningCalls = 0;
  const oldMessage = dialog.showMessageBox,
    js = (s) => win.webContents.executeJavaScript(s, true),
    call = (n, p) =>
      js(
        "window.inferint.call(" +
          JSON.stringify(n) +
          "," +
          JSON.stringify(p) +
          ")",
      );
  const wait = async (fn, label) => {
    console.log("Milestone check: " + label);
    for (let i = 0; i < 600; i++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    console.log(await js('document.querySelector(".project-plan")?.innerText'));
    throw Error("Milestone check timed out: " + label);
  };
  const definition = {
    milestones: [
      {
        id: "M001",
        title: "Greeting",
        outcome: "Greeting and reopen behavior",
        tasks: [
          {
            id: "T001",
            title: "Write greeting",
            requirementIds: ["R001"],
            dependsOn: [],
            steps: ["Create the first greeting artifact", "Verify greeting"],
          },
          {
            id: "T002",
            title: "Add reopen fixture",
            requirementIds: ["R001"],
            dependsOn: ["T001"],
            steps: ["Create the reopening artifact", "Verify greeting"],
          },
        ],
      },
      {
        id: "M002",
        title: "Finish",
        outcome: "Final greeting check",
        tasks: [
          {
            id: "T003",
            title: "Add final fixture",
            requirementIds: ["R001"],
            dependsOn: ["T002"],
            steps: ["Create the final artifact", "Verify greeting"],
          },
        ],
      },
    ],
  };
  try {
    win.webContents.setBackgroundThrottling(false);
    await wait(
      () => js("!!window.InferintProjects&&!discoveryBusy"),
      "renderer ready",
    );
    if (restart) {
      const prior = JSON.parse(
        fs.readFileSync(path.join(root, "milestone-acceptance.json")),
      );
      chatId = prior.chatId;
      id = prior.projectId;
    }
    server = http.createServer(async (req, res) => {
      if (req.url === "/v1/models") {
        res.setHeader("Content-Type", "application/json");
        return res.end('{"data":[{"id":"milestone-fixture"}]}');
      }
      if (req.url !== "/v1/chat/completions") {
        res.statusCode = 404;
        return res.end("{}");
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks));
      let delta;
      if (!body.tools) {
        planningCalls++;
        const candidate = structuredClone(definition);
        if (planningCalls === 1) candidate.milestones[0].tasks[0].requirementIds = ["R999"];
        delta = { content: JSON.stringify(candidate) };
      } else {
        const step = store.state.chats.find((c) => c.id === chatId).taskRecord
          .projectStep;
        assert.ok(step);
        modelCalls++;
        const n = (rounds.get(step.itemId) || 0) + 1;
        rounds.set(step.itemId, n);
        const name = n === 1 ? "write_file" : "finish_task",
          args =
            n === 1
              ? {
                  path: "part-" + step.itemId.toLowerCase() + ".txt",
                  content: "Welcome",
                  expectedSha256: null,
                }
              : { summary: "Ready for the approved greeting check" };
        delta = {
          tool_calls: [
            {
              index: 0,
              id: step.itemId + "-" + n,
              type: "function",
              function: { name, arguments: JSON.stringify(args) },
            },
          ],
        };
      }
      res.setHeader("Content-Type", "text/event-stream");
      res.end(
        "data: " +
          JSON.stringify({ choices: [{ delta }] }) +
          "\n\ndata: [DONE]\n\n",
      );
    });
    const port = restart
      ? Number(
          new URL(
            store.state.connections.find(
              (c) =>
                c.id ===
                store.state.chats.find((c) => c.id === chatId).connectionId,
            ).base,
          ).port,
        )
      : 0;
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", resolve);
    });
    const workspace = path.join(
      path.dirname(root),
      path.basename(root) + "-workspace",
    );
    if (!restart) {
      const found = await call("discover", { port: server.address().port }),
        candidate = found.candidates.find(
          (c) =>
            c.endpoint.base === "http://127.0.0.1:" + server.address().port,
        );
      assert.ok(candidate);
      await js(
        "showDiscoveryResults(" +
          JSON.stringify({ ...found, candidates: [candidate] }) +
          ");document.querySelector('#discovery-results button').click()",
      );
      await wait(
        () => js('document.body.dataset.onboarding==="false"'),
        "environment approved",
      );
      const connection = store.state.connections.find(
        (c) => c.base === "http://127.0.0.1:" + server.address().port,
      );
      chatId = await call("new-chat", {
        connectionId: connection.id,
        model: "milestone-fixture",
      });
      let p = await call("project-start", {
        chatId,
        name: "Milestone acceptance",
        idea: "Create greeting fixtures",
      });
      id = p.id;
      p = await call("project-save", {
        projectId: id,
        expectedRevision: p.revision,
        spec: {
          objective: "Create greeting fixtures",
          audience: "Fixture user",
          workflow: "Open the greeting",
          scope: "Greeting fixture files",
          environment: "Windows",
          requirements: [
            {
              when: "opening greeting fixtures",
              expected: "the greeting is Welcome",
              method: "automated",
              check: "approved greeting checker",
            },
          ],
        },
      });
      await call("project-accept", {
        projectId: id,
        expectedRevision: p.revision,
        expectedHash: p.specHash,
      });
    }
    await js(
      "(async()=>{chatId=" +
        JSON.stringify(chatId) +
        ";state=await api.call('bootstrap');render();setView('chat')})()",
    );
    await js(
      'InferintProjects.open({chatId,call:action,refresh:async()=>{state=await api.call("bootstrap");render()}})',
    );
    const click = (label) =>
      js(
        '[...document.querySelectorAll(".project-plan[open] button")].find(b=>b.textContent===' +
          JSON.stringify(label) +
          ").click()",
      );
    if (!restart) {
      await click("Break into milestones");
      await wait(
        () => !!projects.view(id).plan && !projects.view(id).busy,
        "milestone proposal",
      );
      assert.equal(coordinator.view(id).planReady, false);
      assert.equal(planningCalls, 2);
      result.repairedMilestoneProposal = true;
      await click("Accept milestone plan");
      await wait(
        () => coordinator.view(id).planReady,
        "plan explicitly accepted",
      );
      let p = projects.view(id);
      await call("project-task", { chatId, expectedRevision: p.revision });
      fs.mkdirSync(workspace);
      const chat = store.state.chats.find((c) => c.id === chatId),
        node = process.env.INFERINT_PROJECT_SPEC_NODE;
      assert.ok(node && fs.existsSync(node));
      const listener = require("node:net").createServer();
      await new Promise((r) => listener.listen(0, "127.0.0.1", r));
      const smokePort = listener.address().port;
      await new Promise((r) => listener.close(r));
      dialog.showMessageBox = async (w, options) =>
        [
          "Approve coding workspace and commands",
          "Project check evidence",
        ].includes(options.title)
          ? { response: 1 }
          : oldMessage.call(dialog, w, options);
      await call("task-configure", {
        chatId,
        root: workspace,
        enableCoding: true,
        projectMap: false,
        maxMinutes: 1,
        commands: [
          {
            name: "check",
            executable: node,
            args: [
              "-e",
              "const fs=require('fs'),files=fs.readdirSync('.').filter(n=>/^part-t\\d+\\.txt$/.test(n));process.exit(files.length&&files.every(n=>fs.readFileSync(n,'utf8')==='Welcome')?0:1)",
            ],
            timeoutMs: 5000,
          },
          {
            name: "smoke",
            executable: node,
            args: [
              "-e",
              `require('http').createServer((q,r)=>r.end('GREETING_WORKFLOW_READY')).listen(${smokePort},'127.0.0.1')`,
            ],
            timeoutMs: 2500,
          },
        ],
        verifications: [
          { criterionId: chat.taskRecord.criteria[0].id, command: "check" },
        ],
      });
      // M5 now applies to new projects. Exercise it here rather than exempting
      // this earlier multi-milestone journey from the new baseline/check gates.
      await call("project-evidence-configure", {
        chatId,
        definition: {
          checks: [
            {
              name: "Focused greeting",
              kind: "focused",
              method: "command",
              command: "check",
              requirementIds: ["R001"],
            },
            {
              name: "Greeting regression",
              kind: "regression",
              method: "command",
              command: "check",
              requirementIds: ["R001"],
            },
            {
              name: "Greeting workflow",
              kind: "smoke",
              method: "http",
              command: "smoke",
              requirementIds: ["R001"],
              demonstration:
                "Launch the fixture HTTP workflow and verify its response",
              http: {
                port: smokePort,
                path: "/",
                status: 200,
                contains: "GREETING_WORKFLOW_READY",
              },
            },
          ],
        },
      });
      await call("project-evidence-run", { chatId, phase: "baseline" });
      await wait(
        async () => !(await call("project-evidence-view", { chatId })).busy,
        "M5 baseline settled",
      );
      const baseline = await call("project-evidence-view", { chatId });
      await call("project-evidence-baseline-review", {
        chatId,
        revision: baseline.revision,
        runId: baseline.baselines.find((r) => r.state === "failed").id,
        note: "The absent greeting files are the observed starting defect this task is intended to implement",
      });
      await js('document.querySelectorAll("dialog").forEach(d=>d.close())');
      await js(
        'InferintProjects.open({chatId,call:action,refresh:async()=>{state=await api.call("bootstrap");render()}})',
      );
      await click("Run one task");
      await wait(
        () =>
          projects.view(id).run?.status === "paused" &&
          !coordinator.owns(chatId),
        "one task boundary",
      );
      assert.deepEqual([...rounds.keys()], ["T001"]);
      await click("Refresh project");
      await click("Run to selected milestone");
      await wait(
        () =>
          projects.view(id).plan.progress.T002?.status === "done" &&
          !coordinator.owns(chatId),
        "first milestone boundary",
      );
      assert.equal(projects.view(id).plan.progress.T003, undefined);
      assert.deepEqual([...rounds.keys()], ["T001", "T002"]);
      result.projectId = id;
      result.chatId = chatId;
      result.pausedAtMilestone = true;
      result.oneTaskBoundary = true;
    } else {
      const p = projects.view(id);
      assert.equal(p.run.status, "paused");
      assert.equal(p.plan.progress.T001.status, "done");
      assert.equal(p.plan.progress.T002.status, "done");
      assert.equal(modelCalls, 0);
      await click("Run through the accepted plan");
      await wait(
        () =>
          projects.view(id).run.status === "awaiting_review" &&
          !coordinator.owns(chatId),
        "resumed remaining task",
      );
      assert.deepEqual([...rounds.keys()], ["T003"]);
      assert.equal(modelCalls, 2);
      assert.equal(projects.view(id).plan.progress.T001.evidenceState, "stale");
      assert.equal(
        fs.readFileSync(path.join(workspace, "part-t003.txt"), "utf8"),
        "Welcome",
      );
      result.resumedWithoutReplay = true;
      result.completedTasks = 3;
      await js('document.querySelectorAll("dialog").forEach(d=>d.close())');
      const draft = projects.view(id);
      projects.save({
        projectId: id,
        expectedRevision: draft.revision,
        spec: {
          ...draft.spec,
          constraints: "Revised spec after completing the fixture",
        },
      });
      await assert.rejects(call("task-run", chatId), /specification/);
      result.specEditInvalidatesPlan = true;
    }
    const task = store.state.chats.find((c) => c.id === chatId).taskRecord,
      checks = task.events.filter(
        (e) => e.type === "project_step_completed",
      ).length;
    assert.equal(checks, restart ? 3 : 2);
    assert.ok(
      task.events.some(
        (e) => e.type === "runtime_owner" && e.detail.pid !== process.pid,
      ),
    );
    assert.equal(renderErrors.length, 0);
    Object.assign(result, {
      passed: true,
      modelCalls,
      nativeVerifiedSteps: checks,
      actualRuntime: true,
    });
  } finally {
    dialog.showMessageBox = oldMessage;
    server?.closeAllConnections();
    server?.close();
    fs.writeFileSync(
      path.join(
        root,
        restart ? "milestone-restart.json" : "milestone-acceptance.json",
      ),
      JSON.stringify(result, null, 2),
    );
  }
}
module.exports = { run };
