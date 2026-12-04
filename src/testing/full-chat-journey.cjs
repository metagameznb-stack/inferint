"use strict";
// Real shared renderer, authenticated HTTP/SSE, file import/output and protected
// coding. Model replies and the tunnel are fixtures; provider quality is separate.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
async function run({
  browser,
  win,
  store,
  root,
  restart,
  wait,
  call,
  result,
  connectionId,
  getCalls,
  publish,
  dialog,
}) {
  const web = (s) => browser.webContents.executeJavaScript(s, true);
  await web(
    'document.getElementById("password").value="source app testing passphrase";document.getElementById("login").requestSubmit()',
  );
  await wait(
    () =>
      web(
        '!!window.inferint?.remote&&!!window.InferintComposer&&document.getElementById("composer").querySelector("#attach-file")',
      ),
    "shared browser composer",
  );
  await wait(
    () => web('document.body.dataset.onboarding==="false"'),
    "remote environment ready",
  );
  result.sharedComposer = true;
  await require("./ui-help.cjs").run({win,browser,wait,result,root,restart});
  if(!restart)await require('./chat-performance.cjs').run({browser,win,store,call,wait,result,connectionId,publish});
  if(!restart)await require('./harness-capabilities.cjs').run({browser,win,store,call,wait,result,root,dialog});
  result.primaryModelShared = true;
  const layout = await web(
    '(()=>{const m=document.querySelector("main").getBoundingClientRect(),t=document.getElementById("remote-toolbar").getBoundingClientRect();return {width:m.width,left:m.left,right:m.right,top:m.top,toolbarBottom:t.bottom,viewport:innerWidth}})()',
  );
  assert.ok(
    layout.width > layout.viewport * 0.5 &&
      layout.right <= layout.viewport + 1 &&
      layout.top >= layout.toolbarBottom - 1,
    JSON.stringify(layout),
  );
  result.usableChatLayout = true;
  const api = (name, p) =>
    web(
      "window.inferint.call(" +
        JSON.stringify(name) +
        "," +
        JSON.stringify(p) +
        ")",
    );
  const chooseQuestion = async () => {
    await wait(
      () => web('!!document.querySelector(".remote-question")'),
      "browser confirmation",
    );
    await web(
      'document.querySelectorAll(".remote-question > button")[1].click()',
    );
  };
  if (!restart) {
    await web('document.getElementById("new-chat").click()');
    await wait(
      () => web("!!window.InferintSpeechChat()"),
      "primary model conversation",
    );
    const chatId = await web("window.InferintSpeechChat()");
    const local = path.join(root, "browser-source.txt");
    fs.writeFileSync(local, "REMOTE_UPLOAD_EVIDENCE");
    await web('document.getElementById("attach-file").click()');
    await wait(
      () =>
        web('!!document.querySelector(".remote-question input[type=file]")'),
      "browser upload picker",
    );
    browser.webContents.debugger.attach("1.3");
    const doc =
      await browser.webContents.debugger.sendCommand("DOM.getDocument");
    const found = await browser.webContents.debugger.sendCommand(
      "DOM.querySelector",
      {
        nodeId: doc.root.nodeId,
        selector: ".remote-question input[type=file]",
      },
    );
    await browser.webContents.debugger.sendCommand("DOM.setFileInputFiles", {
      nodeId: found.nodeId,
      files: [local],
    });
    browser.webContents.debugger.detach();
    await web(
      '[...document.querySelectorAll(".remote-question button")].find(b=>b.textContent.includes("Upload and use")).click()',
    );
    await wait(
      () =>
        store.state.chats.find((c) => c.id === chatId).attachments?.length ===
        1,
      "durable imported file",
    );
    assert.equal(
      fs.readFileSync(
        store.state.chats.find((c) => c.id === chatId).attachments[0].path,
        "utf8",
      ),
      "REMOTE_UPLOAD_EVIDENCE",
    );
    result.realBrowserUpload = true;
    store.state.extensions.files = true;
    store.state.advancedMode = true;
    store.save();
    await api("bootstrap");
    await web(
      'document.getElementById("composer-source-tools").checked=true;document.getElementById("prompt-mode").value="chat";document.getElementById("input").value="Create a downloadable file from the attached source";document.getElementById("composer").requestSubmit()',
    );
    await wait(
      () =>
        store.state.chats
          .find((c) => c.id === chatId)
          .messages.some(
            (m) =>
              m.role === "assistant" &&
              m.status === "complete" &&
              m.content.includes("PORTAL_FULL_READY"),
          ),
      "tool-enabled primary chat",
    );
    await wait(
      () => web('!!document.querySelector(".remote-file-download")'),
      "generated file download control",
    );
    await web('document.querySelector(".remote-file-download").click()');
    await wait(
      () => web('!!document.querySelector("#remote-downloads a")'),
      "download grant",
    );
    const content = await web(
      '(async()=>{const r=await fetch(document.querySelector("#remote-downloads a").getAttribute("href"));return r.text()})()',
    );
    assert.equal(content, "FILE_FROM_REMOTE_CHAT");
    result.realBrowserDownload = true;
    result.nativeChatFileTool = true;
    // Model choice belongs to the desktop; the portal follows it read-only.
    assert.equal(await web('document.getElementById("model").disabled'),true);
    assert.equal(await web('document.getElementById("connection").disabled'),true);
    const denied = await api('primary-select',{connectionId,model:'portal-secondary'}).then(()=>false,()=>true);
    assert.equal(denied,true);
    const desktop = source => win.webContents.executeJavaScript(source,true);
    await desktop('activateSession('+JSON.stringify({chatId})+')');
    await wait(() => desktop('!document.getElementById("model").disabled'), 'desktop model picker ready');
    const beforeSwap = store.state.chats.find(c => c.id === chatId).messages.length;
    await desktop('document.getElementById("input").value="Unsent model-switch draft";document.getElementById("input").dispatchEvent(new Event("input",{bubbles:true}));document.getElementById("model").value="portal-secondary";document.getElementById("model").dispatchEvent(new Event("change",{bubbles:true}))');
    await wait(() => store.state.chats.find(c => c.id === chatId).model === 'portal-secondary', 'desktop same-thread model switch');
    assert.equal(await desktop('window.InferintSpeechChat()'),chatId);
    assert.equal(await desktop('document.getElementById("input").value'),'Unsent model-switch draft');
    assert.equal(store.state.chats.find(c => c.id === chatId).messages.length,beforeSwap);
    result.desktopSameThreadModelSwitch = true;
    result.desktopModelSwitchDraftPreserved = true;
    result.remoteModelSwitchDenied = true;
    await wait(
      () => web('document.getElementById("model").value==="portal-secondary"'),
      "primary model selection propagated",
    );
    const other = await call('new-chat',{connectionId,model:'portal-fixture'});
    assert.equal(store.state.primarySelection.model,'portal-fixture');
    const reopened = await call('session-restore',{chatId,useCache:false});
    assert.equal(store.state.primarySelection.model,'portal-secondary');
    await desktop('activateSession('+JSON.stringify(reopened)+')');
    // A browser may reopen history, but cannot use it as a model-swap route.
    await api('session-restore',{chatId:other,useCache:false});
    assert.equal(store.state.primarySelection.model,'portal-secondary');
    result.desktopRestorePrimaryAligned = true;
    result.portalRestoreDoesNotSwapPrimary = true;
    const coding = await api("new-chat", {});
    let p = await api("project-start", {
      chatId: coding,
      name: "Remote coding acceptance",
      idea: "Create and verify the remote fixture",
    });
    p = await api("project-save", {
      projectId: p.id,
      expectedRevision: p.revision,
      spec: {
        objective: "Write answer.txt containing 42",
        audience: "Tester",
        workflow: "Write then verify a fixture",
        scope: "Only the approved fixture folder",
        environment: "Windows Node",
        requirements: [
          {
            when: "running the checker",
            expected: "answer.txt contains 42 and check exits successfully",
            method: "automated",
            check: "node checker",
            reviewer: "",
          },
        ],
      },
    });
    p = await api("project-accept", {
      projectId: p.id,
      expectedRevision: p.revision,
      expectedHash: p.specHash,
    });
    await api("project-task", { chatId: coding, expectedRevision: p.revision });
    const folder = path.join(
      path.dirname(root),
      path.basename(root) + "-coding-workspace",
    );
    fs.mkdirSync(folder);
    const task = store.state.chats.find((c) => c.id === coding).taskRecord;
    const config = {
      chatId: coding,
      root: folder,
      enableCoding: true,
      projectMap: false,
      maxMinutes: 1,
      commands: [
        {
          name: "check",
          executable: process.env.INFERINT_PROJECT_SPEC_NODE,
          args: [
            "-e",
            "process.exit(require('fs').readFileSync('answer.txt','utf8')==='42'?0:1)",
          ],
          timeoutMs: 5000,
        },
      ],
      verifications: [{ criterionId: task.criteria[0].id, command: "check" }],
    };
    const listener = require("node:net").createServer();
    await new Promise((r) => listener.listen(0, "127.0.0.1", r));
    const smokePort = listener.address().port;
    await new Promise((r) => listener.close(r));
    config.commands.push({
      name: "smoke-http",
      executable: process.env.INFERINT_PROJECT_SPEC_NODE,
      args: [
        "-e",
        `require('http').createServer((q,r)=>r.end('REMOTE_WORKFLOW_READY')).listen(${smokePort},'127.0.0.1')`,
      ],
      timeoutMs: 2500,
    });
    const configure = api("task-configure", config);
    await chooseQuestion();
    await configure;
    result.browserCodingApproval = true;
    const definition = {
      checks: [
        {
          name: "Focused answer",
          kind: "focused",
          method: "command",
          command: "check",
          requirementIds: ["R001"],
        },
        {
          name: "Regression answer",
          kind: "regression",
          method: "command",
          command: "check",
          requirementIds: ["R001"],
        },
        {
          name: "Actual remote workflow",
          kind: "smoke",
          method: "http",
          command: "smoke-http",
          requirementIds: ["R001"],
          demonstration:
            "Launch the fixture app and read its actual HTTP workflow",
          http: {
            port: smokePort,
            path: "/",
            status: 200,
            contains: "REMOTE_WORKFLOW_READY",
          },
        },
      ],
    };
    const review = api("project-evidence-configure", {
      chatId: coding,
      definition,
    });
    await chooseQuestion();
    await review;
    await api("project-evidence-run", { chatId: coding, phase: "baseline" });
    await wait(async () => {
      const v = await api("project-evidence-view", { chatId: coding });
      return !v.busy && v.baselines.some((r) => r.state === "failed");
    }, "actual pre-existing baseline failure recorded");
    const baseline = await api("project-evidence-view", { chatId: coding }),
      failure = baseline.baselines.find((r) => r.state === "failed");
    const acknowledge = api("project-evidence-baseline-review", {
      chatId: coding,
      revision: baseline.revision,
      runId: failure.id,
      note: "The missing answer file is the observed starting defect the approved task is intended to implement",
    });
    await chooseQuestion();
    await acknowledge;
    await api("task-run", coding);
    await wait(
      () =>
        store.state.chats.find((c) => c.id === coding).taskRecord.status ===
        "complete",
      "actual remote coding verification",
    );
    assert.equal(
      fs.readFileSync(path.join(folder, "answer.txt"), "utf8"),
      "42",
    );
    assert.equal(
      store.state.chats.find((c) => c.id === coding).model,
      "portal-secondary",
    );
    assert.equal(
      store.state.chats.find((c) => c.id === coding).taskRecord.criteria[0]
        .verified,
      true,
    );
    result.protectedCodingAndNativeCheck = true;
    const checks = await api("project-evidence-view", { chatId: coding });
    assert.ok(checks.checks.every((c) => c.state === "passed"));
    result.actualProjectBaseline = true;
    result.projectEvidenceCurrent = true;
    result.actualOwnedHttpSmoke = checks.checks.some(
      (c) => c.receipt?.smoke?.terminationConfirmed,
    );
    await web(
      "InferintProjects.open({chatId:" +
        JSON.stringify(coding) +
        ",call:window.inferint.call,refresh:async()=>{}})",
    );
    await wait(
      () => web('!!document.querySelector(".project-checks-panel")'),
      "project evidence panel",
    );
    await web('document.querySelector(".project-checks-panel").open=true');
    await wait(
      () =>
        web(
          'document.querySelector(".project-checks-panel").textContent.includes("C003")',
        ),
      "rendered requirement-linked evidence",
    );
    await web(
      'document.querySelector(".project-checks-panel").scrollIntoView();new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))',
    );
    fs.writeFileSync(
      path.join(root, "project-checks-browser.png"),
      (await browser.webContents.capturePage()).toPNG(),
    );
    await web(
      'document.querySelector(".project-checks-panel").closest("dialog").close()',
    );
    result.projectEvidenceRendered = true;
    await require('./automations.cjs').run({win,browser,store,root,restart,call,wait,result,dialog,coding});

    fs.writeFileSync(
      path.join(root, "full-chat-receipt-private.json"),
      JSON.stringify({
        chatId,
        coding,
        checkRunIds: (await api('project-evidence-view',{chatId:coding})).history.map((r) => r.id),
      }),
    );
  } else {
    const prior = JSON.parse(
      fs.readFileSync(path.join(root, "full-chat-receipt-private.json")),
    );
    assert.ok(
      store.state.chats.find((c) => c.id === prior.chatId).attachments.length,
    );
    assert.equal(
      store.state.chats.find((c) => c.id === prior.coding).taskRecord.status,
      "complete",
    );
    assert.equal(getCalls(), 0);
    const checks = await api("project-evidence-view", { chatId: prior.coding });
    assert.ok(checks.checks.every((c) => c.state === "passed"));
    assert.deepEqual(
      checks.history.map((r) => r.id),
      prior.checkRunIds,
    );
    assert.equal(checks.pending, null);
    assert.equal(checks.busy, false);
    result.projectEvidenceRestored = true;
    result.noCheckReplay = true;
    result.filesAndCodingRestored = true;
    result.noModelReplay = true;
    await require('./automations.cjs').run({win,browser,store,root,restart,call,wait,result,dialog,coding:prior.coding});
  }
  for (const action of [
    "speech-status",
    "voice-status",
    "vision-status",
    "cowork-status",
    "capability-controls-status",
  ]) {
    const state = await api(action, {});
    assert.ok(state && typeof state === "object");
  }
  result.nativeModalityStatusRoutes = true;
  result.browserMediaAPIs = await web(
    '!!navigator.mediaDevices?.getUserMedia&&typeof AudioContext==="function"',
  );
  assert.equal(result.browserMediaAPIs, true);
  await web('document.getElementById("send").scrollIntoView({block:"center"})');
  assert.equal(
    await web(
      '(()=>{const r=document.getElementById("send").getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight&&r.right<=innerWidth})()',
    ),
    true,
  );
  assert.equal(
    await web('!document.getElementById("backup-repository-prompt")'),
    true,
  );
  result.composerReachable = true;
  await web(
    "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
  );
  fs.writeFileSync(
    path.join(
      root,
      restart ? "full-chat-restart.png" : "full-chat-browser.png",
    ),
    (await browser.webContents.capturePage()).toPNG(),
  );
  if (!restart) {
    browser.setContentSize(390, 844);
    await wait(() => web("innerWidth===390"), "small browser viewport");
    await web(
      "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
    );
    await web(
      'document.getElementById("send").scrollIntoView({block:"center"})',
    );
    const mobile = await web(
      '(()=>{const r=document.getElementById("send").getBoundingClientRect();return {width:innerWidth,scrollWidth:document.documentElement.scrollWidth,top:r.top,bottom:r.bottom,right:r.right,height:innerHeight}})()',
    );
    assert.ok(
      mobile.scrollWidth <= mobile.width + 1 &&
        mobile.top >= 0 &&
        mobile.bottom <= mobile.height &&
        mobile.right <= mobile.width,
      JSON.stringify(mobile),
    );
    await web(
      "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
    );
    fs.writeFileSync(
      path.join(root, "full-chat-mobile.png"),
      (await browser.webContents.capturePage()).toPNG(),
    );
    result.smallScreenLayout = true;
  }
  result.fullChatClient = true;
  result.modelCalls = getCalls();
  result.passed = true;
}
module.exports = { run };
