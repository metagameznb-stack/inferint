"use strict";
// Runs only from the isolated availability journey. Model replies are fixtures;
// browser input, host admission, runtime custody and approvals are real.
const assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path");
async function run({ win, browser, store, call, wait, result, root, dialog }) {
  const desktop = (s) => win.webContents.executeJavaScript(s, true),
    web = (s) => browser.webContents.executeJavaScript(s, true),
    oldPrimary = require("../remote/primary.cjs").current(store),
    original = await web("window.InferintSpeechChat()"),
    localOriginal = await desktop("window.InferintSpeechChat()"),
    oldDialog = dialog.showMessageBox;
  const oldAdvanced = store.state.advancedMode;
  let stopHeld = false;
  let release,
    first = true;
  const requests = [],
    failures = [];
  const server = http.createServer(async (req, res) => {
    try {
      if (req.url === "/v1/models") {
        res.setHeader("Content-Type", "application/json");
        return res.end(JSON.stringify({ data: [{ id: "harness-fixture" }] }));
      }
      if (req.url !== "/v1/chat/completions") {
        res.statusCode = 404;
        return res.end("{}");
      }
      let data = "";
      for await (const b of req) data += b;
      const body = JSON.parse(data);
      requests.push(body);
      let content;
      if (
        body.messages[0]?.content.startsWith(
          "Build a new instruction-only workflow",
        )
      ) {
        assert.equal(body.tools?.length || 0, 0);
        content = JSON.stringify({
          name: "review-changes",
          description: "Review scoped changes with approved checks",
          instructions:
            "Inspect scoped changes, run approved checks and report the actual outcome.",
          evidence: [
            { path: "SKILL.md", reason: "Supplies the review procedure" },
          ],
          prerequisites: "An approved workspace and check recipes",
          limitations: "Fixture source only; reuse needs evaluation",
        });
      } else {
        const text = body.messages
          .filter((m) => m.role === "user")
          .at(-1)?.content;
        if (text === "HARNESS_STOP") {
          res.setHeader("Content-Type", "text/event-stream");
          res.write(
            "data: " +
              JSON.stringify({
                choices: [{ delta: { content: "Interrupted fixture " } }],
              }) +
              "\n\n",
          );
          stopHeld = true;
          await new Promise((r) => res.once("close", r));
          return;
        }
        if (text === "HARNESS_WORKFLOW") {
          assert.match(
            body.messages[0].content,
            /User-selected workflow guidance/,
          );
          assert.ok(
            body.tools.some((t) => t.function.name === "cap_tool_search"),
          );
          const last = body.messages.filter((m) => m.role === "tool").at(-1);
          const value = last ? JSON.parse(last.content) : null;
          let delta;
          if (value?.kind === "skill") {
            assert.match(value.instructions, /actual outcome/);
            delta = { content: "WORKFLOW_CATALOG_READY" };
          } else {
            const name = value?.tool
                ? "cap_tool_call"
                : value?.results
                  ? "cap_tool_describe"
                  : "cap_tool_search",
              args = value?.tool
                ? {
                    name: value.tool.function.name,
                    contractHash: value.contractHash,
                    arguments: {},
                  }
                : value?.results
                  ? {
                      name: value.results.find((r) =>
                        r.name.endsWith("_use_skill"),
                      ).name,
                    }
                  : { query: "review" };
            delta = {
              tool_calls: [
                {
                  index: 0,
                  id: "catalog-" + requests.length,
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
          return;
        }
        content =
          text === "HARNESS_NEXT"
            ? "NEXT_READY"
            : text === "HARNESS_AFTER_STOP"
              ? "AFTER_STOP_READY"
              : "CORRECTED_VIOLET";
        if (first) {
          first = false;
          content = "INITIAL_READY";
          res.setHeader("Content-Type", "text/event-stream");
          res.write(
            "data: " +
              JSON.stringify({
                choices: [{ delta: { content: "Working… " } }],
              }) +
              "\n\n",
          );
          await new Promise((r) => (release = r));
        } else if (text !== "HARNESS_NEXT")
          assert.equal(
            body.messages.filter(
              (m) => m.role === "user" && m.content === "HARNESS_ADJUST_VIOLET",
            ).length,
            1,
          );
      }
      if (!res.headersSent) res.setHeader("Content-Type", "text/event-stream");
      res.end(
        "data: " +
          JSON.stringify({ choices: [{ delta: { content } }] }) +
          "\n\ndata: [DONE]\n\n",
      );
    } catch (e) {
      failures.push(e.message);
      if (!res.headersSent) res.statusCode = 500;
      res.end();
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const connectionId = crypto.randomUUID();
  store.state.connections.push({
    id: connectionId,
    kind: "generic",
    base: "http://127.0.0.1:" + server.address().port,
    context: 32768,
    models: [{ id: "harness-fixture" }],
  });
  store.save();
  const choose = (execute, id) =>
      execute(
        `(async()=>{state=await window.inferint.call('bootstrap',{chatId:${JSON.stringify(id)}});chatId=${JSON.stringify(id)};connectionId=chat()?.connectionId;render();setView('chat')})()`,
      ),
    click = (execute, label) =>
      execute(
        `[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent===${JSON.stringify(label)}).click()`,
      ),
    field = (execute, label, value) =>
      execute(
        `[...document.querySelectorAll('.workflow-dialog[open]')].at(-1).querySelector('[aria-label='+${JSON.stringify(JSON.stringify(label))}+']').value=${JSON.stringify(value)}`,
      );
  try {
    store.state.advancedMode = true;
    store.save();
    await call("primary-select", { connectionId, model: "harness-fixture" });
    const id = await call("new-chat", {
      connectionId,
      model: "harness-fixture",
    });
    await choose(web, id);
    await choose(desktop, id);
    await web(
      'document.getElementById("prompt-mode").value="chat";document.getElementById("input").value="HARNESS_START";document.getElementById("composer").requestSubmit()',
    );
    await wait(() => !!release, "held model response for live input");
    await wait(
      () =>
        web(
          '!document.getElementById("active-input-kind").hidden&&!document.getElementById("send").disabled',
        ),
      "live correction controls",
    );
    await web(
      'document.getElementById("active-input-kind").value="adjust";document.getElementById("input").value="HARNESS_ADJUST_VIOLET";document.getElementById("composer").requestSubmit()',
    );
    await wait(
      () =>
        web(
          'document.getElementById("queued-inputs").textContent.includes("HARNESS_ADJUST_VIOLET")',
        ),
      "browser correction admitted",
    );
    await desktop(
      'document.getElementById("active-input-kind").value="next";document.getElementById("input").value="HARNESS_NEXT";document.getElementById("composer").requestSubmit()',
    );
    await wait(
      () =>
        desktop(
          'document.getElementById("queued-inputs").textContent.includes("HARNESS_NEXT")',
        ),
      "desktop follow-up admitted",
    );
    release();
    release = null;
    await wait(
      () =>
        store.state.chats
          .find((c) => c.id === id)
          ?.messages.some(
            (m) => m.content === "NEXT_READY" && m.status === "complete",
          ),
      "automatic settled follow-up",
    );
    await wait(
      async () => !(await call("bootstrap")).busyChatIds.includes(id),
      "queued run settled",
    );
    assert.equal(requests.length, 3);
    assert.deepEqual(failures, []);
    assert.equal((await call("chat-input-list", { chatId: id })).length, 0);
    const chat = store.state.chats.find((c) => c.id === id);
    assert.equal(
      chat.messages.filter((m) => m.content === "HARNESS_ADJUST_VIOLET").length,
      1,
    );
    assert.equal(
      chat.messages.filter((m) => m.content === "HARNESS_NEXT").length,
      1,
    );
    result.liveDesktopPortalSteering = true;
    result.followupStartsOnceAfterSettlement = true;
    await desktop('document.getElementById("workflows-open").click()');
    await wait(
      () => desktop('!!document.querySelector(".workflow-dialog")'),
      "workflow import dialog",
    );
    const skill =
      "---\nname: review-changes\ndescription: Review approved source changes\n---\nInspect scoped changes, run approved checks and report evidence.";
    await desktop(
      `[...document.querySelectorAll('.workflow-dialog details')].find(d=>d.querySelector('summary')?.textContent==='Other skill import options').open=true`,
    );
    await field(desktop, "Or paste an existing SKILL.md", skill);
    await click(desktop, "Import pasted skill");
    await wait(
      () =>
        desktop(
          '!!document.querySelector(".workflow-dialog[open][data-workflow-review]")',
        ),
      "inactive imported skill review",
    );
    let state = await call("bootstrap"),
      row = state.capabilities.find((c) => c.workflow);
    assert.ok(row);
    assert.notEqual(row.status, "active");
    await desktop(
      `[...document.querySelectorAll('.workflow-dialog details')].find(d=>d.querySelector('summary')?.textContent==='Draft again from source').open=true`,
    );
    await field(
      desktop,
      "What should this skill help you do?",
      "Create a reusable source review workflow",
    );
    await click(desktop, "Redraft from source with the primary model");
    await wait(
      async () =>
        (await call("skills-detail", { id: row.id })).skillOrigin ===
        "ai-defined",
      "no-tool workflow build",
    );
    await wait(
      () =>
        desktop(
          `[...document.querySelectorAll('.workflow-dialog[open] textarea')].some(t=>t.getAttribute('aria-label')==='Skill instructions'&&t.value.includes('Fixture source only'))`,
        ),
      "generated draft shown",
    );
    dialog.showMessageBox = async (w, o) =>
      ["Activate connector permissions", "Activate this workflow?"].includes(
        o.title,
      )
        ? { response: 1 }
        : oldDialog.call(dialog, w, o);
    await click(desktop, "Review and activate this version");
    await wait(async () => {
      const d = await call("skills-detail", { id: row.id });
      return d.activeVersion === d.version;
    }, "owner-reviewed activation");
    await click(desktop, "Use this workflow in the current conversation");
    await wait(
      () => !!chat.workflowSelection,
      "exact approved workflow selected",
    );
    result.workflowImportBuildReviewSelect = true;
    await desktop(
      '[...document.querySelectorAll("dialog[open]")].forEach(d=>d.close())',
    );
    await call("recall-configure", {
      chatId: id,
      chatIds: [],
      toolDiscovery: true,
    });
    await desktop(
      'document.getElementById("prompt-mode").value="chat";document.getElementById("input").value="HARNESS_WORKFLOW";document.getElementById("composer").requestSubmit()',
    );
    await wait(
      () =>
        chat.messages.some(
          (m) =>
            m.status === "complete" && m.content === "WORKFLOW_CATALOG_READY",
        ),
      "approved workflow through version-bound tool discovery",
    );
    await wait(
      async () => !(await call("bootstrap")).busyChatIds.includes(id),
      "workflow catalog turn settled",
    );
    assert.deepEqual(failures, []);
    result.hostGuardedToolDiscovery = true;
    result.selectedWorkflowReachesModel = true;
    await desktop(
      'document.getElementById("input").value="HARNESS_STOP";document.getElementById("composer").requestSubmit()',
    );
    await wait(() => stopHeld, "interruptible second model response");
    await wait(
      () => web('!document.getElementById("active-input-kind").hidden'),
      "portal stop queue controls ready",
    );
    await web(
      'document.getElementById("active-input-kind").value="next";document.getElementById("input").value="HARNESS_NEVER_AUTO";document.getElementById("composer").requestSubmit()',
    );
    await wait(
      async () =>
        (await call("chat-input-list", { chatId: id })).some(
          (r) => r.text === "HARNESS_NEVER_AUTO",
        ),
      "follow-up queued before stop",
    );
    await desktop('document.getElementById("stop").click()');
    await wait(
      async () => !(await call("bootstrap")).busyChatIds.includes(id),
      "stop settled without replay",
    );
    const stopped = await call("chat-input-list", { chatId: id });
    assert.equal(stopped[0]?.state, "review");
    await desktop(
      'document.getElementById("input").value="HARNESS_AFTER_STOP";document.getElementById("composer").requestSubmit()',
    );
    await wait(
      () =>
        chat.messages.some(
          (m) => m.status === "complete" && m.content === "AFTER_STOP_READY",
        ),
      "new request after stopped queue",
    );
    await wait(
      async () => !(await call("bootstrap")).busyChatIds.includes(id),
      "new request settled",
    );
    assert.equal(
      requests.some((b) =>
        b.messages.some(
          (m) => m.role === "user" && m.content === "HARNESS_NEVER_AUTO",
        ),
      ),
      false,
    );
    await call("chat-input-cancel", { chatId: id, id: stopped[0].id });
    result.stopPreservesQueueForReview = true;
    const source = store.newChat(connectionId, "harness-fixture");
    source.title = "Selected project decisions";
    source.messages = [
      {
        id: crypto.randomUUID(),
        role: "user",
        content: "The approved dashboard colour is violet.",
        status: "complete",
      },
    ];
    const privateChat = store.newChat(connectionId, "harness-fixture");
    privateChat.messages = [
      {
        id: crypto.randomUUID(),
        role: "user",
        content: "PRIVATE_FORBIDDEN violet",
        status: "complete",
      },
    ];
    store.save();
    await choose(web, id);
    await web('document.getElementById("workflows-open").click()');
    await wait(
      () =>
        web(
          `[...document.querySelectorAll('.workflow-dialog[open] button')].some(b=>b.textContent==='Save recall and tool choices')`,
        ),
      "portal workflow and recall dialog",
    );
    await web(
      `{const s=document.querySelector('[aria-label="Earlier conversations allowed for this chat"]');for(const o of s.options)o.selected=o.value===${JSON.stringify(source.id)}}`,
    );
    await click(web, "Save recall and tool choices");
    await wait(
      () => chat.recall?.chatIds?.includes(source.id),
      "explicit recall scope saved",
    );
    await field(web, "Find an earlier decision", "violet");
    await click(web, "Search selected conversations");
    await wait(
      () =>
        web(
          'document.querySelector(".workflow-dialog").textContent.includes("The approved dashboard colour is violet.")',
        ),
      "attributed selected-history result",
    );
    assert.equal(
      await web(
        'document.querySelector(".workflow-dialog").textContent.includes("PRIVATE_FORBIDDEN")',
      ),
      false,
    );
    result.portalScopedRecall = true;
    browser.setContentSize(390, 844);
    await wait(() => web("innerWidth===390"), "workflow mobile width");
    await web(
      "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
    );
    assert.equal(
      await web("document.documentElement.scrollWidth<=innerWidth+1"),
      true,
    );
    fs.writeFileSync(
      path.join(root, "workflows-mobile.png"),
      (await browser.webContents.capturePage()).toPNG(),
    );
    await web("InferintUIHelp.refresh()");
    const audit = await web("InferintUIHelp.audit()");
    assert.deepEqual(audit.uncovered, []);
    result.workflowMobileTooltips = true;
    browser.setContentSize(1100, 850);
    await web(
      '[...document.querySelectorAll("dialog[open]")].forEach(d=>d.close())',
    );
    await call("skills-select", { chatId: id, id: null });
    await call("capability-disable", row.id);
    assert.equal(requests.length, 10);
    result.harnessFixtureModelCalls = requests.length;
  } catch (error) {
    console.log("Harness journey failure: " + error.stack);
    console.log(
      await desktop(
        'JSON.stringify({notice:document.getElementById("notice")?.textContent,dialogs:[...document.querySelectorAll("dialog")].map(d=>({open:d.open,text:d.textContent.slice(0,1200)})),busy:state.busyChatIds})',
      ),
    );
    throw error;
  } finally {
    release?.();
    dialog.showMessageBox = oldDialog;
    store.state.advancedMode = oldAdvanced;
    if (oldPrimary) await call("primary-select", oldPrimary);
    store.state.chats = store.state.chats.filter(
      (c) => c.connectionId !== connectionId,
    );
    store.state.connections = store.state.connections.filter(
      (c) => c.id !== connectionId,
    );
    store.save();
    await choose(web, original || null);
    await choose(desktop, localOriginal || null);
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}
module.exports = { run };
