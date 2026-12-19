"use strict";
// Actual first-run UI, automatic discovery and managed Start; model-free HTTP
// fixtures and an isolated data directory keep production servers out of the test.
const { app, dialog } = require("electron"),
  fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict");
const root = process.env.INFERINT_AUTOMATIC_APP_DIR;
if (!root || !path.isAbsolute(root) || fs.existsSync(root))
  throw Error("Use a fresh absolute automatic-discovery test directory");
fs.mkdirSync(root, { recursive: true });
process.env.INFERINT_DATA_DIR = path.join(root, "data");
app.getAppPath = () => path.resolve(__dirname, "..");
app.disableHardwareAcceleration();
const P = require("../src/native/protocols.cjs");
P.registerAppSchemes(require("electron").protocol);
P.registerAppSchemes = () => {};
let answer = 0,
  picks = 0,
  port,
  base,
  started = false,
  profileId;
const exe = process.env.INFERINT_AUTOMATIC_NODE_EXE;
if (!exe || !path.isAbsolute(exe) || !fs.statSync(exe).isFile())
  throw Error("Supply the installed Node executable for the model-free child");
const hintExe = path.join(root, "llama-server.exe"),
  hintModel = path.join(root, "selection-only.gguf");
fs.writeFileSync(hintExe, "selection fixture, never executed");
fs.writeFileSync(hintModel, "selection fixture, never loaded");
let chosenExe = hintExe,
  modelPicks = 0;
dialog.showOpenDialog = async (_win, options) => {
  if (options.title.includes("GGUF")) {
    modelPicks++;
    return { canceled: false, filePaths: [hintModel] };
  }
  picks++;
  return { canceled: false, filePaths: [chosenExe] };
};
dialog.showMessageBox = async () => ({ response: answer });
const core = require("../src/core.cjs"),
  inspect = core.inspect;
core.inspect = async (url, ...args) => {
  if (url !== base) throw Error("Outside fixture endpoint");
  return inspect(url, ...args);
};
const Platform = require("../src/platform.cjs").PlatformAdapter,
  listeningEndpoints = Platform.prototype.listeningEndpoints;
// Exercise native socket enumeration but expose only our isolated fixture port.
Platform.prototype.listeningEndpoints = async function () {
  return (await listeningEndpoints.call(this)).filter((e) => e.port === port);
};
const response = (req, res) => {
  res.setHeader("Content-Type", "application/json");
  if (req.url === "/v1/models")
    return res.end('{"data":[{"id":"automatic-fixture"}]}');
  if (req.url === "/props")
    return res.end(
      '{"build_info":"model-free","default_generation_settings":{"n_ctx":2048}}',
    );
  res.statusCode = 404;
  res.end("{}");
};
const server = http.createServer(response);
const fail = (e) => {
  fs.writeFileSync(path.join(root, "error.txt"), e.stack || String(e));
  app.exit(1);
};
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);
const wait = async (fn, label) => {
  for (let i = 0; i < 800; i++) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw Error("Timed out: " + label);
};
app
  .whenReady()
  .then(async () => {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    port = server.address().port;
    base = "http://127.0.0.1:" + port;
    const child = path.join(root, "server.cjs");
    fs.writeFileSync(
      child,
      "setTimeout(()=>process.exit(0),90000).unref();const http=require('node:http');http.createServer(" +
        response.toString() +
        ").listen(Number(process.argv[2]),'127.0.0.1');",
    );
    app.on("browser-window-created", (_event, win) => {
      if (started) return;
      started = true;
      win.webContents.setBackgroundThrottling(false);
      win.webContents.once("did-finish-load", async () => {
        try {
          const js = (s) => win.webContents.executeJavaScript(s),
            call = (name, p) =>
              js(
                "window.inferint.call(" +
                  JSON.stringify(name) +
                  "," +
                  JSON.stringify(p) +
                  ")",
              );
          await js("document.getElementById('setup-existing').click()");
          await wait(
            () =>
              js(
                "typeof discoveryBusy!=='undefined'&&!discoveryBusy&&document.querySelectorAll('#discovery-results article').length===1",
              ),
            "automatic custom-port discovery",
          );
          assert.match(
            await js(
              "document.getElementById('discovery-results').textContent",
            ),
            /automatic-fixture/,
          );
          assert.equal((await call("environment-status")).approved, null);
          const before = await call("bootstrap");
          assert.equal(before.profiles.length, 0);
          // No server now: the same initial setup offers an executable without advanced mode.
          server.closeAllConnections();
          await new Promise((r) => server.close(r));
          await js("discoverEnvironment()");
          await wait(() => js("!discoveryBusy"), "empty scan");
          assert.match(
            await js("document.getElementById('discovery-state').textContent"),
            /No running inference server/,
          );
          await js("document.getElementById('setup-runner').click()");
          await wait(
            () => js("!!document.querySelector('#runner-setup-dialog[open]')"),
            "executable setup dialog",
          );
          assert.equal(picks, 1);
          assert.equal(
            await js("document.getElementById('profile-command').value"),
            hintExe,
          );
          assert.equal(
            await js("document.getElementById('profile-kind').value"),
            "llama.cpp",
          );
          await js(
            "[...document.querySelectorAll('#runner-setup-dialog button')].find(b=>b.textContent==='Choose GGUF model…').click()",
          );
          await wait(
            () =>
              js(
                "document.getElementById('profile-args').value.includes('selection-only.gguf')",
              ),
            "model picker",
          );
          assert.equal(modelPicks, 1);
          const hinted = await js(
            "JSON.parse(document.getElementById('profile-args').value)",
          );
          assert.deepEqual(hinted.slice(0, 2), ["--model", hintModel]);
          assert.ok(hinted.includes("2048"));
          assert.equal((await call("bootstrap")).profiles.length, 0);
          await js("document.getElementById('runner-setup-dialog').close()");
          await wait(
            () => js("!document.getElementById('runner-setup-dialog')"),
            "selection cancelled",
          );
          chosenExe = exe;
          await js("document.getElementById('setup-runner').click()");
          await wait(
            () => js("!!document.querySelector('#runner-setup-dialog[open]')"),
            "generic executable setup",
          );
          assert.equal(
            await js("document.getElementById('profile-command').value"),
            exe,
          );
          assert.equal((await call("bootstrap")).profiles.length, 0);
          await js(
            "document.getElementById('profile-name').value='Model-free server';document.getElementById('profile-base').value=" +
              JSON.stringify(base) +
              ";document.getElementById('profile-kind').value='openai-compatible';document.getElementById('profile-args').value=" +
              JSON.stringify(JSON.stringify([child, String(port)])) +
              ";document.getElementById('profile-recover').checked=false;document.getElementById('profile-form').onsubmit({preventDefault(){}})",
          );
          await wait(async () => {
            const s = await call("bootstrap");
            profileId = s.profiles[0]?.id;
            return !!profileId;
          }, "saved launch profile");
          await wait(
            () =>
              js(
                "document.querySelectorAll('#runner-setup-dialog #profile-list button').length>0",
              ),
            "saved Start button",
          );
          // Native cancellation is honored; there is no process until Start is accepted.
          await js(
            "[...document.querySelectorAll('#runner-setup-dialog #profile-list button')].find(b=>b.textContent==='Start').click()",
          );
          await wait(
            () =>
              js(
                "document.querySelector('#runner-setup-dialog [role=status]').textContent.includes('cancelled')",
              ),
            "cancelled launch",
          );
          assert.ok(
            !(await fetch(base + "/v1/models")
              .then((r) => r.ok)
              .catch(() => false)),
          );
          answer = 1;
          await js(
            "[...document.querySelectorAll('#runner-setup-dialog #profile-list button')].find(b=>b.textContent==='Start').click()",
          );
          await wait(
            () => js("!document.querySelector('#runner-setup-dialog')"),
            "accepted managed launch",
          );
          await wait(
            () =>
              js(
                "!discoveryBusy&&document.getElementById('discovery-results').textContent.includes('automatic-fixture')",
              ),
            "automatic rediscovery after Start",
          );
          await js(
            "document.querySelector('#discovery-results article button').click()",
          );
          await wait(
            () => js("document.body.dataset.onboarding==='false'"),
            "approved launched environment",
          );
          assert.equal(
            (await call("environment-status")).connectionState,
            "connected",
          );
          await call("runner", { id: profileId, action: "stop" });
          const restored = await js(
            "document.getElementById('profile-form').parentElement.id",
          );
          assert.equal(restored, "view-runners");
          fs.writeFileSync(
            path.join(root, "result.json"),
            JSON.stringify(
              {
                passed: true,
                actualMainPreloadRenderer: true,
                automaticCustomPortDetection: true,
                nativeSocketEnumeration: true,
                noImplicitApprovalOrLaunch: true,
                executablePickerWithoutAdvancedMode: true,
                llamaHintsAndModelPicker: true,
                savedProfileReused: true,
                cancelledStartDidNotRun: true,
                realModelFreeChildStarted: true,
                automaticRediscoveryAfterStart: true,
                approvedConnection: true,
                sharedEditorRestored: true,
                actualModelsLoaded: 0,
              },
              null,
              2,
            ),
          );
          win.destroy();
          app.quit();
        } catch (e) {
          fail(e);
        }
      });
    });
    process.argv.push("--web-ui-test");
    require("../src/main.cjs");
  })
  .catch(fail);
setTimeout(
  () => fail(Error("Automatic-discovery desktop exceeded budget")),
  120000,
).unref();
