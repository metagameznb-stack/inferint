"use strict";
// Actual UI, parsers, secure file reads and restart. The connection lists a test
// model only to enter the app; source mapping makes zero inference requests.
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict");
async function run({
  app,
  win,
  store,
  dialog,
  projectCode,
  projectMemory,
  renderErrors,
}) {
  const root = store.root,
    restart = process.argv.includes("--project-spec-restart"),
    result = {
      passed: false,
      sourceApp: !app.isPackaged,
      packaged: app.isPackaged,
      archiveSha256: app.isPackaged
        ? process.env.INFERINT_QUALIFICATION_ARCHIVE_SHA256
        : null,
      restart,
      modelInferenceCalls: 0,
    };
  if (
    (app.isPackaged &&
      !require("./packaged-qualification.cjs").authorize(app, root)) ||
    path.resolve(process.env.INFERINT_PROJECT_SPEC_TEST_DIR || ".") !==
      path.resolve(root) ||
    !fs.existsSync(path.join(root, ".project-spec-test"))
  )
    throw Error("Use a marked disposable source-map profile");
  let server,
    chatId,
    oldMessage = dialog.showMessageBox;
  const js = (s) => win.webContents.executeJavaScript(s, true),
    call = (n, p) =>
      js(
        "window.inferint.call(" +
          JSON.stringify(n) +
          "," +
          JSON.stringify(p) +
          ")",
      );
  const wait = async (fn, label) => {
    console.log("Code map check: " + label);
    for (let i = 0; i < 400; i++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw Error("Source map check timed out: " + label);
  };
  try {
    win.webContents.setBackgroundThrottling(false);
    await wait(
      () => js("!!window.InferintProjectCode&&!discoveryBusy"),
      "renderer ready",
    );
    const workspace = path.join(
      path.dirname(root),
      path.basename(root) + "-workspace",
    );
    if (!restart) {
      server = http.createServer((req, res) => {
        if (req.url.includes("completions")) result.modelInferenceCalls++;
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/v1/models")
          res.end('{"data":[{"id":"map-connection-fixture"}]}');
        else {
          res.statusCode = 404;
          res.end("{}");
        }
      });
      await new Promise((r) => server.listen(0, "127.0.0.1", r));
      const found = await call("discover", { port: server.address().port }),
        candidate = found.candidates.find(
          (c) =>
            c.endpoint.base === "http://127.0.0.1:" + server.address().port,
        );
      assert.ok(candidate);
      await js(
        "showDiscoveryResults(" +
          JSON.stringify({ ...found, candidates: [candidate] }) +
          ');document.querySelector("#discovery-results button").click()',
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
        model: "map-connection-fixture",
      });
      let p = await call("project-start", {
        chatId,
        name: "Code map acceptance",
        idea: "Review score references",
      });
      p = await call("project-save", {
        projectId: p.id,
        expectedRevision: p.revision,
        spec: {
          objective: "Review score references",
          audience: "Developer",
          workflow: "Inspect related source",
          scope: "Approved source",
          environment: "Windows",
          requirements: [
            {
              when: "inspecting score",
              expected: "its callers and documentation appear",
              method: "manual",
              check: "source map demonstration",
              reviewer: "Tester",
            },
          ],
        },
      });
      p = await call("project-accept", {
        projectId: p.id,
        expectedRevision: p.revision,
        expectedHash: p.specHash,
      });
      await call("project-task", { chatId, expectedRevision: p.revision });
      fs.mkdirSync(workspace);
      fs.mkdirSync(path.join(workspace, "pkg"));
      fs.writeFileSync(
        path.join(workspace, "util.ts"),
        "export function score(value: number) { return value + 1; }\n",
      );
      fs.writeFileSync(
        path.join(workspace, "view.ts"),
        "import {score as rate} from './util';\nexport const show=()=>rate(2);\n",
      );
      fs.writeFileSync(
        path.join(workspace, "pkg", "util.py"),
        "def score(value):\n    return value + 1\n",
      );
      fs.writeFileSync(
        path.join(workspace, "pkg", "view.py"),
        "from .util import score as rate\ndef show():\n    return rate(2)\n",
      );
      fs.writeFileSync(
        path.join(workspace, "README.md"),
        "The score field must remain documented.\n",
      );
      dialog.showMessageBox = async (w, options) =>
        options.title === "Approve coding workspace and commands"
          ? { response: 1 }
          : oldMessage.call(dialog, w, options);
      await call("task-configure", {
        chatId,
        root: workspace,
        projectMap: true,
        enableCoding: false,
        commands: [],
        verifications: [],
        maxMinutes: 1,
      });
    } else {
      const prior = JSON.parse(
        fs.readFileSync(path.join(root, "code-acceptance.json")),
      );
      chatId = prior.chatId;
      assert.equal(
        store.state.chats.find((c) => c.id === chatId).taskRecord.status,
        "planned",
      );
    }
    await js(
      "(async()=>{chatId=" +
        JSON.stringify(chatId) +
        ';state=await api.call("bootstrap");render();setView("chat")})()',
    );
    await js(
      'InferintProjects.open({chatId,call:action,refresh:async()=>{state=await api.call("bootstrap");render()}})',
    );
    await js('document.querySelector(".project-code-panel").open=true');
    const click = (label) =>
      js(
        '[...document.querySelectorAll(".project-code-panel button")].find(b=>b.textContent===' +
          JSON.stringify(label) +
          ").click()",
      );
    await click("Build or refresh project map");
    await wait(
      () =>
        js(
          'document.querySelector(".project-code-panel").textContent.includes("files mapped")',
        ),
      "rendered project map",
    );
    const map = await call("project-code", { chatId, action: "map" });
    assert.equal(map.coverage.syntax, restart ? 3 : 4);
    assert.equal(map.coverage.lexical, 1);
    await js(
      'document.querySelector(".project-code-panel input").value="score"',
    );
    await click("Find related references");
    await wait(
      () =>
        js(
          'document.querySelector(".project-code-panel").textContent.includes("pkg/view.py:")',
        ),
      "cross-file Python references",
    );
    const refs = await call("project-code", {
      chatId,
      action: "references",
      args: { query: "score" },
    });
    assert.ok(
      refs.matches.some((r) => r.path === "pkg/view.py" && r.line === 3),
    );
    if (!restart) {
      const original = map.files.find((r) => r.path === "util.ts");
      fs.writeFileSync(
        path.join(workspace, "util.ts"),
        "export function score(value: number) { return value + 2; }\n",
      );
      await wait(
        () =>
          js(
            'document.querySelector(".project-code-panel").dataset.stale==="true"',
          ),
        "visible stale-source notification",
      );
      result.staleResultsMarked = true;
      await assert.rejects(
        call("project-code", {
          chatId,
          action: "excerpt",
          args: { path: "util.ts", line: 1, sha256: original.sha256 },
        }),
        /Source changed/,
      );
      const impact = await call("project-code", {
          chatId,
          action: "impact",
          args: { path: "util.ts" },
        }),
        report = impact.reports.find((r) => r.path === "util.ts");
      assert.ok(report.locations.some((r) => r.path === "view.ts"));
      await click("Review recent related changes");
      await wait(
        () => js('document.querySelectorAll(".impact-review").length>0'),
        "rendered follow-up controls",
      );
      fs.writeFileSync(
        path.join(workspace, "util.ts"),
        "export function score(value: number) { return value + 3; }\n",
      );
      await wait(
        () =>
          js(
            'document.querySelector(".project-code-panel").dataset.stale==="true" && [...document.querySelectorAll(".impact-review")].every(b=>b.disabled)',
          ),
        "stale follow-up controls disabled",
      );
      result.staleDecisionControlsDisabled = true;
      const refreshed = await call("project-code", {
        chatId,
        action: "impact",
        args: { path: "util.ts" },
      });
      const currentReport = refreshed.reports.find((r) => r.path === "util.ts");
      await call("project-code", {
        chatId,
        action: "review",
        args: {
          reportId: currentReport.id,
          decision: "not_needed",
          note: "Reviewed the caller signature and source documentation",
        },
      });
      fs.renameSync(
        path.join(workspace, "util.ts"),
        path.join(workspace, "math.ts"),
      );
      const renamed = await call("project-code", {
        chatId,
        action: "references",
        args: { query: "score" },
      });
      assert.ok(renamed.definitions.some((r) => r.path === "math.ts"));
      assert.ok(!renamed.definitions.some((r) => r.path === "util.ts"));
      fs.unlinkSync(path.join(workspace, "math.ts"));
      const deleted = await call("project-code", {
        chatId,
        action: "references",
        args: { query: "score" },
      });
      assert.ok(!deleted.definitions.some((r) => r.path === "math.ts"));
      result.chatId = chatId;
      Object.assign(result, {
        externalEditChecked: true,
        staleExcerptRejected: true,
        renameDeleteFresh: true,
        relatedDecisionSaved: true,
      });
    } else {
      assert.ok(
        !refs.definitions.some((r) => ["util.ts", "math.ts"].includes(r.path)),
      );
      const project = store.state.chats.find((c) => c.id === chatId).projectId;
      const p = await call("project-read", project);
      assert.equal(p.relatedReviews[0].source, "local-user");
      result.decisionsRestored = true;
      result.deletedSourceNotReintroduced = true;
      assert.equal(map.parsedFiles, 0);
      result.hashMatchedCacheReused = true;
    }
    await js(
      'document.querySelector(".project-code-panel").scrollIntoView();new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    fs.writeFileSync(
      path.join(root, restart ? "code-restart.png" : "code-map.png"),
      (await win.webContents.capturePage()).toPNG(),
    );
    if (process.argv.includes("--project-memory-self-test"))
      await require("./project-memory.cjs").run({
        root,
        win,
        chatId,
        call,
        js,
        dialog,
        memory: projectMemory,
        result,
        restart,
      });
    if (restart) {
      const project = store.state.chats.find((c) => c.id === chatId).projectId;
      const p = await call("project-read", project);
      await call("project-save", {
        projectId: p.id,
        expectedRevision: p.revision,
        spec: { ...p.spec, objective: "Review a revised source contract" },
      });
      await assert.rejects(
        call("project-code", { chatId, action: "map" }),
        /Review and accept the current project specification/,
      );
      result.changedSpecBlocksMapping = true;
    }
    assert.equal(result.modelInferenceCalls, 0);
    assert.equal(
      renderErrors.length,
      0,
      JSON.stringify(renderErrors.slice(0, 8)),
    );
    Object.assign(result, {
      passed: true,
      nativeFileReads: true,
      sourceFiles: map.coverage.indexed,
    });
  } finally {
    dialog.showMessageBox = oldMessage;
    server?.closeAllConnections();
    server?.close();
    fs.writeFileSync(
      path.join(root, restart ? "code-restart.json" : "code-acceptance.json"),
      JSON.stringify(result, null, 2),
    );
  }
}
module.exports = { run };
