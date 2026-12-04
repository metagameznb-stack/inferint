"use strict";
// Real shared UI, runtime custody, report inference transport and native checks.
// Only primary model text and owner approval are fixtures, in a disposable profile.
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  http = require("node:http");
async function run({
  win,
  browser,
  store,
  root,
  restart,
  call,
  wait,
  result,
  dialog,
  coding,
}) {
  const web = (s) => browser.webContents.executeJavaScript(s, true),
    desktop = (s) => win.webContents.executeJavaScript(s, true),
    api = (n, p) =>
      web(
        "window.inferint.call(" +
          JSON.stringify(n) +
          "," +
          JSON.stringify(p) +
          ")",
      ),
    file = path.join(root, "automations-private-receipt.json");
  if (restart) {
    const prior = JSON.parse(fs.readFileSync(file, "utf8")),
      state = await api("automations-status");
    for (const id of prior.jobs) {
      assert.equal(state.jobs.find((j) => j.id === id).state, "paused");
      const detail = await api("automations-detail", { id });
      assert.equal(detail.history.length, 1);
      assert.equal(detail.history[0].state, "completed");
    }
    const inbox = await api("automations-inbox", {});
    assert.ok(inbox.items.some((i) => i.title === "Portal test reminder"));
    result.automationHistoryRestoredWithoutReplay = true;
    return;
  }
  const click = (label) =>
      web(
        `[...document.querySelectorAll('#automations-dialog button')].find(b=>b.textContent===${JSON.stringify(label)}).click()`,
      ),
    set = (label, value) =>
      web(
        `document.querySelector('#automations-dialog').querySelector('[aria-label='+${JSON.stringify(JSON.stringify(label))}+']').value=${JSON.stringify(value)}`,
      );
  await web('document.getElementById("automations-open").click()');
  await wait(
    () => web('!!document.getElementById("automations-dialog")'),
    "automation inbox in portal",
  );
  await set(
    "Describe the task and schedule",
    "Remind me in 10 minutes to Portal test reminder",
  );
  await click("Draft schedule from description");
  await wait(
    () =>
      web(
        `document.querySelector('#automations-dialog input[aria-label="Name"]').value==='Portal test reminder'`,
      ),
    "natural-language reminder draft",
  );
  assert.equal((await api("automations-status")).jobs.length, 0);
  await click("Preview schedule");
  await wait(
    () =>
      web(
        `[...document.querySelectorAll('#automations-dialog button')].some(b=>b.textContent==='Approve this schedule')`,
      ),
    "schedule preview without creation",
  );
  assert.equal((await api("automations-status")).jobs.length, 0);
  await click("Approve this schedule");
  await wait(
    () => web('!!document.querySelector(".remote-question")'),
    "browser schedule approval",
  );
  await web(
    'document.querySelectorAll(".remote-question > button")[1].click()',
  );
  await wait(
    async () =>
      (await api("automations-status")).jobs.some(
        (j) => j.title === "Portal test reminder",
      ),
    "reviewed portal schedule saved",
  );
  const reminder = (await api("automations-status")).jobs.find(
    (j) => j.title === "Portal test reminder",
  );
  await wait(
    () =>
      web(
        `[...document.querySelectorAll('#automations-dialog button')].some(b=>b.textContent==='Run once now (keep schedule)')`,
      ),
    "approved run-now control",
  );
  await click("Run once now (keep schedule)");
  await wait(
    async () =>
      (await api("automations-inbox", {})).items.some(
        (i) => i.jobId === reminder.id && i.state === "completed",
      ),
    "durable reminder inbox result",
  );
  assert.equal(
    (
      await api("automations-output", {
        id: (await api("automations-detail", { id: reminder.id })).history[0]
          .id,
      })
    ).text,
    "Portal test reminder",
  );
  result.reviewedNaturalLanguageAutomation = true;
  browser.setContentSize(390, 844);
  await wait(() => web("innerWidth===390"), "automation mobile viewport");
  await web(
    "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
  );
  assert.equal(
    await web("document.documentElement.scrollWidth<=innerWidth+1"),
    true,
  );
  await web("InferintUIHelp.refresh()");
  assert.deepEqual((await web("InferintUIHelp.audit()")).uncovered, []);
  fs.writeFileSync(
    path.join(root, "automations-mobile.png"),
    (await browser.webContents.capturePage()).toPNG(),
  );
  browser.setContentSize(1100, 850);
  await web('document.getElementById("automations-dialog").close()');
  result.automationSharedMobileUI = true;
  const oldDialog = dialog.showMessageBox,
    oldPrimary = require("../remote/primary.cjs").current(store),
    oldAdvanced = store.state.advancedMode;
  let server,
    reportCalls = 0;
  const jobs = [reminder.id];
  try {
    dialog.showMessageBox = async (w, o) =>
      o.title === "Approve this automation?"
        ? { response: 1 }
        : oldDialog.call(dialog, w, o);
    const once = { type: "once", timeZone: "UTC", at: Date.now() + 3600000 },
      base = {
        schedule: once,
        sourceChatId: coding,
        tools: [],
        checkIds: [],
        limits: {
          minutes: 2,
          maxOutputTokens: 512,
          tokenBudget: 24000,
          maxRounds: 3,
        },
      };
    const check = await call("automations-preview", {
        definition: {
          ...base,
          title: "Scheduled native checks",
          kind: "check",
          prompt: "Run the approved focused and smoke checks.",
          checkIds: ["C001", "C003"],
        },
      }),
      checked = await call("automations-create", { token: check.token });
    jobs.push(checked.id);
    await call("automations-run", {
      id: checked.id,
      revision: checked.revision,
    });
    await wait(
      async () =>
        (await api("automations-inbox", {})).items.some(
          (i) => i.jobId === checked.id && i.state === "completed",
        ),
      "scheduled approved native checks",
    );
    const checkOutput = await api("automations-output", {
      id: (await api("automations-detail", { id: checked.id })).history[0].id,
    });
    assert.match(checkOutput.text, /passed/);
    assert.match(checkOutput.text, /C003/);
    result.scheduledNativeCheckAndHttpSmoke = true;
    server = http.createServer(async (req, res) => {
      if (req.url !== "/v1/chat/completions") {
        res.statusCode = 404;
        return res.end("{}");
      }
      let text = "";
      for await (const b of req) text += b;
      const body = JSON.parse(text);
      reportCalls++;
      assert.match(body.messages[0].content, /owner-reviewed scheduled report/);
      assert.ok(
        (body.tools || []).every((t) =>
          ["cap_answer_check", "cap_conversation_search"].includes(
            t.function.name,
          ),
        ),
      );
      assert.equal(body.max_tokens, 512);
      res.setHeader("Content-Type", "text/event-stream");
      res.end(
        "data: " +
          JSON.stringify({
            choices: [{ delta: { content: "AUTOMATION_REPORT_READY" } }],
          }) +
          "\n\ndata: [DONE]\n\n",
      );
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const connectionId = crypto.randomUUID();
    store.state.connections.push({
      id: connectionId,
      kind: "generic",
      base: "http://127.0.0.1:" + server.address().port,
      context: 32768,
      models: [{ id: "automation-fixture" }],
    });
    store.state.advancedMode = true;
    store.save();
    await call("primary-select", { connectionId, model: "automation-fixture" });
    const preview = await call("automations-preview", {
        definition: {
          ...base,
          title: "Read-only scheduled report",
          kind: "report",
          prompt: "Write a short scheduled greeting.",
        },
      }),
      report = await call("automations-create", { token: preview.token });
    jobs.push(report.id);
    await call("automations-run", { id: report.id, revision: report.revision });
    await wait(
      async () =>
        (await api("automations-inbox", {})).items.some(
          (i) => i.jobId === report.id && i.state === "completed",
        ),
      "real protected scheduled report",
    );
    const reportOutput = await api("automations-output", {
      id: (await api("automations-detail", { id: report.id })).history[0].id,
    });
    assert.equal(reportOutput.text, "AUTOMATION_REPORT_READY");
    assert.ok(
      store.state.chats.some(
        (c) => c.id === reportOutput.chatId && c.automationRun,
      ),
    );
    assert.equal(reportCalls, 1);
    result.scheduledReportUsesProtectedRuntime = true;
    for (const id of jobs) {
      const j = (await api("automations-detail", { id })).job;
      await call("automations-pause", { id, revision: j.revision });
    }
    fs.writeFileSync(file, JSON.stringify({ jobs }));
    result.automationPauseAndInboxPersist = true;
  } finally {
    dialog.showMessageBox = oldDialog;
    store.state.advancedMode = oldAdvanced;
    store.save();
    if (oldPrimary) await call("primary-select", oldPrimary);
    server?.closeAllConnections();
    if (server) await new Promise((r) => server.close(r));
  }
}
module.exports = { run };
