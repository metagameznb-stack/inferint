"use strict";
// Actual source app, IPC, source preparation and controls; the planning model is
// deterministic. This establishes workflow behavior, not arbitrary model quality.
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict");
async function run({ app, win, store, projects, attachments, renderErrors }) {
  const root = store.root;
  if (
    (app.isPackaged &&
      !require("./packaged-qualification.cjs").authorize(app, root)) ||
    path.resolve(process.env.INFERINT_PROJECT_SPEC_TEST_DIR || ".") !==
      path.resolve(root) ||
    !fs.existsSync(path.join(root, ".project-spec-test"))
  )
    throw Error("Use a marked disposable project-spec test profile");
  const restart = process.argv.includes("--project-spec-restart"),
    result = {
      passed: false,
      sourceApp: !app.isPackaged,
      packaged: app.isPackaged,
      archiveSha256: app.isPackaged
        ? process.env.INFERINT_QUALIFICATION_ARCHIVE_SHA256
        : null,
      modelFixture: true,
      restart,
    },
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
    console.log("Project check: " + label);
    for (let i = 0; i < 300; i++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw Error("Project check timed out: " + label);
  };
  const refresh =
    'async()=>{state=await window.inferint.call("bootstrap");render()}';
  let server;
  try {
    win.webContents.setBackgroundThrottling(false);
    await wait(
      () => js("!!window.InferintProjects&&!discoveryBusy"),
      "renderer ready",
    );
    if (restart) {
      const prior = JSON.parse(
          fs.readFileSync(path.join(root, "project-acceptance.json")),
        ),
        p = projects.view(prior.projectId);
      assert.equal(p.specRevision, prior.specRevision);
      assert.equal(p.status, "draft");
      assert.ok(p.discussion.length >= 2);
      assert.equal(p.inputs[0].attachments.length, 1);
      assert.ok(
        attachments.read(prior.chatId, p.inputs[0].attachments[0].id).bytes
          .length > 0,
      );
      assert.throws(
        () => projects.assertExecution(prior.chatId),
        /specification/,
      );
      await js(
        "(async()=>{chatId=" +
          JSON.stringify(prior.chatId) +
          ";state=await api.call('bootstrap');render();setView('chat')})()",
      );
      await js(
        "InferintProjects.open({chatId,call:action,refresh:" + refresh + "})",
      );
      await wait(
        () =>
          js(
            'document.querySelector(".project-plan")?.textContent.includes("specification")',
          ),
        "reopened project plan",
      );
      result.restoredDraft = true;
      result.projectId = p.id;
      result.passed = true;
      return;
    }
    let requests = 0,
      noTools = true;
    const proposal = {
      summary:
        "Which greeting should appear? I suggest Welcome. Please review the offline assumption.",
      spec: {
        title: "Greeting",
        objective: "Add a welcome message",
        audience: "Desktop users",
        workflow: "Open the app",
        scope: "Only the welcome view",
        exclusions: "No server changes",
        constraints: "Preserve saved chats",
        environment: "Windows x64",
        requirements: [
          {
            when: "opening the app",
            expected: "the welcome message is shown",
            method: "automated",
            check: "welcome view test",
            reviewer: "",
          },
        ],
        questions: [
          {
            text: "Which greeting?",
            blocking: true,
            suggested: "Welcome",
            answer: "invented",
          },
        ],
        assumptions: [{ text: "Must work offline", accepted: true }],
      },
    };
    server = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const b of req) chunks.push(b);
      if (req.url === "/v1/models") {
        res.setHeader("Content-Type", "application/json");
        return res.end('{"data":[{"id":"planning-fixture"}]}');
      }
      if (req.url === "/v1/chat/completions") {
        const body = JSON.parse(Buffer.concat(chunks));
        requests++;
        noTools = noTools && !body.tools;
        const data = JSON.parse(body.messages[1].content);
        const answer = data.currentSpec.questions?.[0]?.id;
        const response = answer
          ? {
              summary:
                "The greeting is Welcome, with offline operation confirmed. Review your finished specification.",
              spec: data.currentSpec,
              decisions: [
                { kind: "answer", id: answer, quote: "Welcome" },
                {
                  kind: "assumption",
                  id: data.currentSpec.assumptions[0].id,
                  quote: "I accept the offline assumption",
                },
              ],
            }
          : proposal;
        res.setHeader("Content-Type", "text/event-stream");
        return res.end(
          "data: " +
            JSON.stringify({
              choices: [{ delta: { content: requests === 1 ? "{malformed proposal" : JSON.stringify(requests === 2 ? { ...response, spec: { ...response.spec, questions: [{ ...proposal.spec.questions[0], id: "Q999" }] } } : response) } }],
            }) +
            "\n\ndata: [DONE]\n\n",
        );
      }
      res.statusCode = 404;
      res.end("{}");
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    await call("advanced-mode", true);
    const found = await call("discover", { port: server.address().port }),
      intended = found.candidates.find(
        (c) => c.endpoint.base === "http://127.0.0.1:" + server.address().port,
      );
    assert.ok(intended);
    await js(
      "showDiscoveryResults(" +
        JSON.stringify({ ...found, candidates: [intended] }) +
        ");document.querySelector('#discovery-results button').click()",
    );
    await wait(
      () =>
        store.state.connections.some(
          (c) => c.base === "http://127.0.0.1:" + server.address().port,
        ),
      "approved environment",
    );
    await wait(
      () => js('document.body.dataset.onboarding === "false"'),
      "approved chat visible",
    );
    const connection = store.state.connections.find(
        (c) => c.base === "http://127.0.0.1:" + server.address().port,
      ),
      chatId = await call("new-chat", {
        connectionId: connection.id,
        model: "planning-fixture",
      });
    attachments.add(
      chatId,
      "spec.md",
      Buffer.from(
        "The greeting must appear on reopening. Do not change server settings.",
      ),
    );
    await js(
      "(async()=>{chatId=" +
        JSON.stringify(chatId) +
        ";state=await api.call('bootstrap');render();setView('chat')})()",
    );
    const route = await call("send", {
      id: chatId,
      text: "Implement the welcome component from this specification",
      mode: "coding",
      attachmentIds: store.state.chats.find((c) => c.id === chatId)
        .composeAttachments,
    });
    assert.equal(route.step, "spec");
    await js(
      "InferintTasks.fromPrompt({chatId,requestId:" +
        JSON.stringify(route.requestId) +
        ",call:action,refresh:" +
        refresh +
        "})",
    );
    const fill = (label, value) =>
      js(
        '(()=>{const l=[...document.querySelectorAll(".project-plan label")].find(l=>l.firstChild.textContent===' +
          JSON.stringify(label) +
          ');if(!l)throw Error("Missing field");l.querySelector("textarea").value=' +
          JSON.stringify(value) +
          ";})()",
      );
    const click = (label) =>
      js(
        '[...document.querySelectorAll(".project-plan button")].find(b=>b.textContent===' +
          JSON.stringify(label) +
          ").click()",
      );
    await fill("Project name", "Alpha planning test");
    await click("Build my specification");
    await wait(
      () => projects.summary().length === 1,
      "durable project created",
    );
    const id = store.state.chats.find((c) => c.id === chatId).projectId;
    assert.equal(projects.view(id).inputs[0].attachments.length, 1);
    assert.ok(projects.view(id).inputs[0].prepared.includes("reopening"));
    assert.equal(
      store.state.chats.find((c) => c.id === chatId).taskRecord,
      undefined,
    );
    await wait(
      () => !!projects.view(id).proposal && !projects.view(id).busy,
      "tool-free model proposal",
    );
    assert.ok(requests > 0);
    assert.equal(projects.view(id).proposal.recovery.attempts, 3);
    await wait(() => js('document.querySelector(".project-plan").textContent.includes("corrected a validation error after 3 attempts")'), "repaired proposal review notice");
    assert.equal(noTools, true);
    assert.equal(projects.view(id).status, "draft");
    assert.equal(projects.view(id).proposal.spec.questions[0].answer, "");
    assert.equal(
      projects.view(id).proposal.spec.assumptions[0].accepted,
      false,
    );
    await fill(
      "Your reply or changes to the specification",
      "Welcome. I accept the offline assumption.",
    );
    await click("Use this draft and reply");
    await wait(
      () =>
        projects.view(id).proposal?.interpretations?.length === 2 &&
        !projects.view(id).busy,
      "natural language answers interpreted for review",
    );
    assert.equal(projects.view(id).spec.questions[0].answer, "");
    assert.equal(projects.view(id).spec.assumptions[0].accepted, false);
    await assert.rejects(call("task-run", chatId), /specification/);
    await assert.rejects(
      call("task-create", {
        chatId,
        objective: "bypass",
        criteria: ["passes"],
        plan: ["run"],
      }),
      /accepted specification/,
    );
    await click("Use proposal as a new draft");
    await wait(() => projects.view(id).readiness.ready, "done is defined");
    await js(
      'document.querySelector(".project-plan").scrollTop=0;new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))',
    );
    fs.writeFileSync(
      path.join(root, "project-plan.png"),
      (await win.webContents.capturePage()).toPNG(),
    );
    await click("Accept this definition of done");
    await wait(
      () => projects.view(id).status === "accepted",
      "explicit acceptance",
    );
    await click("Create task and review coding setup");
    await wait(
      () => !!store.state.chats.find((c) => c.id === chatId).taskRecord,
      "bound coding task",
    );
    assert.equal(
      Object.keys(store.state.taskWorkspaces || {}).length,
      0,
      "Planning grants no command authority",
    );
    assert.doesNotThrow(() => projects.assertExecution(chatId));
    assert.match(
      store.state.chats.find((c) => c.id === chatId).taskRecord.criteria[0]
        .label,
      /R001/,
    );
    await js('document.querySelectorAll("dialog").forEach(d=>d.close())');
    const p = projects.view(id);
    projects.save({
      projectId: id,
      expectedRevision: p.revision,
      spec: { ...p.spec, constraints: "Only the welcome component may change" },
    });
    await assert.rejects(call("task-run", chatId), /specification/);
    assert.equal(renderErrors.length, 0);
    Object.assign(result, {
      passed: true,
      projectId: id,
      chatId,
      specRevision: projects.view(id).specRevision,
      fileSources: true,
      naturalLanguageSpec: true,
      noRequiredFormEditing: true,
      toolFreePlanning: true,
      modelApprovalRejected: true,
      explicitAcceptance: true,
      taskBoundToRevision: true,
      noWorkspaceAuthority: true,
      changedSpecBlocksExecution: true,
    });
  } finally {
    server?.closeAllConnections();
    server?.close();
    fs.writeFileSync(
      path.join(
        root,
        restart ? "project-restart.json" : "project-acceptance.json",
      ),
      JSON.stringify(result, null, 2),
    );
  }
}
module.exports = { run };
