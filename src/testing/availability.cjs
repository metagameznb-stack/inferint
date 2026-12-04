"use strict";
// Real desktop + protected chat + browser HTTP. Only Tailscale configuration,
// model output and the local approval click are fixtures; nothing is published.
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  net = require("node:net"),
  crypto = require("node:crypto"),
  assert = require("node:assert/strict");
async function run({
  app,
  win,
  store,
  dialog,
  BrowserWindow,
  session,
  availability,
  renderErrors,
}) {
  const fullMode = process.argv.includes("--full-chat-client");
  const root = store.root,
    restart = process.argv.includes("--availability-restart"),
    result = {
      passed: false,
      sourceApp: !app.isPackaged,
      packaged: app.isPackaged,
      archiveSha256: app.isPackaged
        ? process.env.INFERINT_QUALIFICATION_ARCHIVE_SHA256
        : null,
      restart,
      modelFixture: true,
      tunnelFixture: true,
      publicTunnelCreated: false,
    };
  if (
    (app.isPackaged &&
      !require("./packaged-qualification.cjs").authorize(app, root)) ||
    path.resolve(process.env.INFERINT_AVAILABILITY_TEST_DIR || ".") !==
      path.resolve(root) ||
    !fs.existsSync(path.join(root, ".availability-test"))
  )
    throw Error("Use an isolated availability source-app profile");
  const js = (s) => win.webContents.executeJavaScript(s, true),
    call = (n, p) =>
      js(
        "window.inferint.call(" +
          JSON.stringify(n) +
          "," +
          JSON.stringify(p) +
          ")",
      );
  async function wait(fn, label) {
    console.log("Availability check: " + label);
    for (let i = 0; i < 600; i++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw Error("Availability check timed out: " + label);
  }
  let server,
    browser,
    calls = 0,
    oldDialog = dialog.showMessageBox;
  const origin = "https://inferint.test.ts.net:8443",
    tunnelFile = path.join(root, "test-tunnel.json");
  let tunnel = fs.existsSync(tunnelFile)
    ? JSON.parse(fs.readFileSync(tunnelFile))
    : {};
  availability.tunnel.run = async (args) => {
    if (args[0] === "status")
      return JSON.stringify({
        BackendState: "Running",
        Self: { DNSName: "inferint.test.ts.net." },
      });
    if (args[0] === "serve") return JSON.stringify(tunnel);
    assert.equal(args[0], "funnel");
    if (args.includes("off")) tunnel = {};
    else {
      const target = args.at(-1);
      tunnel = {
        TCP: { 8443: { HTTPS: true } },
        Web: {
          "inferint.test.ts.net:8443": { Handlers: { "/": { Proxy: target } } },
        },
        AllowFunnel: { "inferint.test.ts.net:8443": true },
      };
    }
    fs.writeFileSync(tunnelFile, JSON.stringify(tunnel));
    return "";
  };
  try {
    win.webContents.setBackgroundThrottling(false);
    await wait(
      () => js("!!window.InferintAvailability&&!discoveryBusy"),
      "renderer ready",
    );
    if (!restart) {
      assert.equal(
        await js(
          '!document.getElementById("onboarding-lifecycle").hidden&&document.body.dataset.onboarding==="true"',
        ),
        true,
      );
      await js('document.getElementById("onboarding-lifecycle").click()');
      await wait(
        () => js('!!document.querySelector(".lifecycle-dialog")'),
        "early watchdog offer",
      );
      assert.equal(
        await js(
          'document.querySelector(".lifecycle-dialog").textContent.includes("before anyone signs in")',
        ),
        true,
      );
      await js(
        'document.querySelector(".lifecycle-dialog").close();document.querySelector(".lifecycle-dialog").remove()',
      );
      result.earlyStartupOffer = true;
    }
    const fixtureFile = path.join(root, "availability-fixture.json"),
      prior = restart ? JSON.parse(fs.readFileSync(fixtureFile)) : null;
    server = http.createServer(async (req, res) => {
      if (req.url === "/v1/models") {
        res.setHeader("Content-Type", "application/json");
        res.end(
          JSON.stringify({
            data: [
              { id: "portal-fixture" },
              ...(fullMode ? [{ id: "portal-secondary" }] : []),
            ],
          }),
        );
        return;
      }
      if (req.url !== "/v1/chat/completions" || req.method !== "POST") {
        res.statusCode = 404;
        res.end("{}");
        return;
      }
      console.log("Model fixture: request received");
      try {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const body = JSON.parse(Buffer.concat(chunks));
        calls++;
        let delta;
        if (fullMode) {
          result.fullToolsOffered ||= !!body.tools?.some(
            (t) => t.function.name === "create_file",
          );
          if (body.tools?.some((t) => t.function.name === "write_file")) {
            const wrote = body.messages.some(
              (m) => m.role === "tool" && m.content?.includes("answer.txt"),
            );
            delta = {
              tool_calls: [
                {
                  index: 0,
                  id: "coding-" + calls,
                  type: "function",
                  function: {
                    name: wrote ? "finish_task" : "write_file",
                    arguments: JSON.stringify(
                      wrote
                        ? { summary: "Fixture implemented and ready for check" }
                        : {
                            path: "answer.txt",
                            content: "42",
                            expectedSha256: null,
                          },
                    ),
                  },
                },
              ],
            };
          } else if (
            body.messages.some(
              (m) => m.role === "tool" && m.content?.includes('"created":true'),
            )
          )
            delta = { content: "PORTAL_FULL_READY" };
          else
            delta = {
              tool_calls: [
                {
                  index: 0,
                  id: "file-" + calls,
                  type: "function",
                  function: {
                    name: "create_file",
                    arguments: JSON.stringify({
                      path: "remote-generated.txt",
                      content: "FILE_FROM_REMOTE_CHAT",
                    }),
                  },
                },
              ],
            };
        } else {
          assert.ok(
            (body.tools || []).every((t) =>
              ["cap_answer_check", "cap_conversation_search"].includes(
                t.function.name,
              ),
            ),
          );
          result.onlyConversationHelpersOffered = true;
          delta = { content: "PORTAL_READY" };
        }
        result.requestBodyVerified = true;
        res.setHeader("Content-Type", "text/event-stream");
        res.end(
          "data: " +
            JSON.stringify({ choices: [{ delta }] }) +
            "\n\ndata: [DONE]\n\n",
        );
      } catch (e) {
        result.fixtureError = e.message;
        res.statusCode = 500;
        res.end(JSON.stringify({ error: { message: e.message } }));
      }
    });
    await new Promise((r) =>
      server.listen(prior?.modelPort || 0, "127.0.0.1", r),
    );
    let connectionId;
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
          ');document.querySelector("#discovery-results button").click()',
      );
      await wait(
        () => js('document.body.dataset.onboarding==="false"'),
        "environment approved",
      );
      connectionId = store.state.connections.find(
        (c) => c.base === candidate.endpoint.base,
      ).id;
    } else connectionId = prior.connectionId;
    const review = await call("optimization-review-status");
    await call("optimization-review-configure", {
      expectedRevision: review.revision,
      policy: { ...review.policy, enabled: false },
    });
    await js('document.getElementById("availability-settings").click()');
    await wait(
      () =>
        js(
          '[...document.querySelectorAll("dialog")].some(d=>d.textContent.includes("Self-improvement reviews"))',
        ),
      "care and portal controls",
    );
    fs.writeFileSync(
      path.join(
        root,
        restart ? "availability-restart.png" : "availability-setup.png",
      ),
      (await win.webContents.capturePage()).toPNG(),
    );
    const care = await call("availability-status");
    if (!restart) {
      await call("care-configure", {
        kind: "maintenance",
        enabled: true,
        intervalMinutes: 1440,
        expectedRevision: care.care.revision,
      });
      await call("care-run", { kind: "maintenance" });
      await availability.care.pending;
      assert.equal(
        availability.care.status().jobs.maintenance.lastRun.state,
        "completed",
      );
      result.actualMaintenanceRun = true;
    }
    if (!restart) {
      const listener = net.createServer();
      await new Promise((r) => listener.listen(0, "127.0.0.1", r));
      const port = listener.address().port;
      await new Promise((r) => listener.close(r));
      const plan = await call("remote-prepare", {
        password: "source app testing passphrase",
        ...(fullMode ? { access: "full-chat" } : {}),
        port,
        targets: [{ connectionId, model: "portal-fixture" }],
      });
      dialog.showMessageBox = async (w, o) =>
        o.title === "Enable password-protected remote chat"
          ? { response: 1 }
          : oldDialog.call(dialog, w, o);
      const enabled = await call("remote-enable", { token: plan.token });
      assert.equal(enabled.enabled, true);
      dialog.showMessageBox = oldDialog;
      fs.writeFileSync(
        fixtureFile,
        JSON.stringify({
          connectionId,
          modelPort: server.address().port,
          port,
        }),
      );
    } else await availability.start();
    // Chromium's trustworthy loopback origin stands in for HTTPS termination.
    // Rewrite only this test window's headers, never production session settings.
    const port = availability.portal.config.port,
      partition = "availability-browser-" + crypto.randomUUID(),
      browserSession = session.fromPartition(partition);
    browserSession.webRequest.onBeforeSendHeaders(
      { urls: ["http://127.0.0.1:" + port + "/*"] },
      (details, callback) =>
        callback({
          requestHeaders: {
            ...details.requestHeaders,
            Host: new URL(origin).host,
            Origin: origin,
          },
        }),
    );
    browser = new BrowserWindow({
      show: false,
      width: 1000,
      height: 850,
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    browser.webContents.setBackgroundThrottling(false);
    browser.webContents.on("console-message", (_event, details) => {
      if (details.level === "error")
        console.log("Portal browser error: " + details.message);
    });
    await browser.loadURL("http://127.0.0.1:" + port + "/");
    const web = (s) => browser.webContents.executeJavaScript(s, true);
    if (fullMode) {
      await require("./full-chat-journey.cjs").run({
        browser,
        win,
        store,
        root,
        restart,
        wait,
        call,
        result,
        connectionId,
        getCalls: () => calls,
        publish: event=>availability.full.publish(event),
        dialog,
      });
      return;
    }
    await web(
      'document.getElementById("password").value="source app testing passphrase";document.getElementById("login").requestSubmit()',
    );
    await wait(
      () => web('document.getElementById("login").hidden'),
      "browser password login",
    );
    result.browserPasswordLogin = true;
    if (!restart) {
      await web('document.getElementById("new").click()');
      await wait(
        () => web('document.getElementById("conversation").options.length===1'),
        "browser creates conversation",
      );
      store.state.extensions.files = true;
      store.save();
      await web(`{
        const originalFetch=window.fetch;let loseReply=true;
        window.fetch=async(...args)=>{const r=await originalFetch(...args);if(args[0]==='/api/send' && loseReply){loseReply=false;throw Error('Simulated lost acknowledgement');}return r;};
        true;
      }`);
      await web(
        'document.getElementById("text").value="Say portal ready";document.getElementById("compose").requestSubmit()',
      );
      await wait(
        () =>
          web(
            'document.getElementById("messages").textContent.includes("PORTAL_READY")',
          ),
        "actual protected chat response",
      );
      await wait(
        () => availability.portal.pending.size === 0,
        "request settled",
      );
      await web('document.getElementById("compose").requestSubmit()');
      await wait(
        () => web('document.getElementById("text").value===""'),
        "lost acknowledgement safely retried",
      );
      assert.equal(calls, 1);
      result.lostAcknowledgementDeduplicated = true;
      result.actualProtectedChat = true;
      result.noDesktopTools = true;
    } else {
      await wait(
        () =>
          web(
            'document.getElementById("messages").textContent.includes("PORTAL_READY")',
          ),
        "saved browser conversation restored",
      );
      assert.equal(calls, 0);
      result.historyRestoredWithoutReplay = true;
      assert.equal(availability.care.status().jobs.maintenance.enabled, true);
      result.scheduleRestored = true;
    }
    await wait(
      () =>
        web(
          '!document.getElementById("status").textContent.includes("Generating")',
        ),
      "browser paints settled response",
    );
    await web(
      "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
    );
    fs.writeFileSync(
      path.join(root, restart ? "portal-restart.png" : "portal-chat.png"),
      (await browser.webContents.capturePage()).toPNG(),
    );
    await call("remote-revoke");
    await wait(
      () => web('!document.getElementById("login").hidden'),
      "browser session revoked",
    );
    result.revocationVerified = true;
    if (restart) {
      await call("remote-disable");
      assert.equal(availability.portal.status().listening, false);
      assert.deepEqual(tunnel, {});
      result.disableVerified = true;
    }
    assert.equal(renderErrors.length, 0);
    result.modelCalls = calls;
    result.passed = true;
  } finally {
    dialog.showMessageBox = oldDialog;
    browser?.destroy();
    server?.closeAllConnections();
    server?.close();
    await availability.close();
    fs.writeFileSync(
      path.join(
        root,
        restart ? "availability-restart.json" : "availability-acceptance.json",
      ),
      JSON.stringify(result, null, 2),
    );
  }
}
module.exports = { run };
