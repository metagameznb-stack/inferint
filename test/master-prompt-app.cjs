"use strict";
// Real main/preload/editor and conversation routing, with an isolated profile,
// loopback inference fixture and simulated speech capture. No user data/model.
const { app, dialog } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict"),
  Module = require("node:module");
const root = process.env.INFERINT_MASTER_APP_DIR,
  base = path.resolve(__dirname, "..");
if (!root || !path.isAbsolute(root) || fs.existsSync(root))
  throw Error("Use a fresh absolute master-prompt test directory");
fs.mkdirSync(root, { recursive: true });
process.env.INFERINT_DATA_DIR = path.join(root, "data");
app.getAppPath = () => base;
app.disableHardwareAcceleration();
const protocols = require("../src/native/protocols.cjs");
protocols.registerAppSchemes(require("electron").protocol);
const requests = [],
  pending = [];
let hold = false,
  codingCalls = 0,
  started = false;
dialog.showMessageBox = async () => ({ response: 1 });
const answer = (res, delta = { content: "Fixture answer." }) => {
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  res.end(
    "data: " +
      JSON.stringify({ choices: [{ delta }] }) +
      "\n\ndata: [DONE]\n\n",
  );
};
const server = http.createServer((req, res) => {
  let raw = "";
  req.on("data", (data) => (raw += data));
  req.on("end", () => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/v1/models")
      return res.end(JSON.stringify({ data: [{ id: "prompt-fixture" }] }));
    if (req.url === "/props")
      return res.end(
        JSON.stringify({
          build_info: "b11960-fixture",
          default_generation_settings: { n_ctx: 32768 },
          total_slots: 1,
        }),
      );
    if (req.url === "/health") return res.end('{"status":"ok"}');
    if (req.url === "/slots") return res.end("[]");
    if (req.url === "/v1/chat/completions") {
      const body = JSON.parse(raw);
      requests.push(body);
      if (hold) {
        pending.push(res);
        return;
      }
      if (body.tools?.some((t) => t.function.name === "write_file")) {
        codingCalls++;
        const name = codingCalls === 1 ? "write_file" : "finish_task",
          args =
            codingCalls === 1
              ? { path: "answer.txt", content: "42", expectedSha256: null }
              : { summary: "Completed fixture" };
        return answer(res, {
          tool_calls: [
            {
              index: 0,
              id: "coding-" + codingCalls,
              type: "function",
              function: { name, arguments: JSON.stringify(args) },
            },
          ],
        });
      }
      return answer(res);
    }
    res.statusCode = 404;
    res.end("{}");
  });
});
const fail = (error) => {
  fs.writeFileSync(path.join(root, "error.txt"), error.stack || String(error));
  app.exit(1);
};
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);
const wait = async (fn, label) => {
  const until = Date.now() + 30000;
  while (Date.now() < until) {
    const result = await fn();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw Error("Master prompt app timed out: " + label);
};
app
  .whenReady()
  .then(async () => {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { Store } = require("../src/core.cjs"),
      store = new Store(process.env.INFERINT_DATA_DIR),
      endpoint = "http://127.0.0.1:" + server.address().port;
    store.state.advancedMode = true;
    store.state.connections = [
      {
        id: "fixture",
        base: endpoint,
        kind: "llama.cpp",
        context: 32768,
        models: [{ id: "prompt-fixture" }],
      },
    ];
    const first = store.newChat("fixture", "prompt-fixture");
    store.save();
    const project = path.join(root, "project");
    fs.mkdirSync(project);
    app.on("browser-window-created", (_event, win) => {
      if (started) return;
      started = true;
      win.webContents.setBackgroundThrottling(false);
      win.webContents.once("did-finish-load", async () => {
        try {
          const js = (code) => win.webContents.executeJavaScript(code),
            call = (name, payload) =>
              js(
                "window.inferint.call(" +
                  JSON.stringify(name) +
                  "," +
                  JSON.stringify(payload) +
                  ")",
              );
          await wait(
            () =>
              js(
                "!!window.InferintMasterPrompt && typeof state !== 'undefined'",
              ),
            "renderer ready",
          );
          const environment = await call("discover", {
            port: server.address().port,
          });
          await call("approve-environment", environment.candidates[0].id);
          await js("window.InferintMasterPrompt.open()");
          await wait(
            () => js("!!document.querySelector('#master-prompt-dialog')?.open"),
            "editor opened",
          );
          await wait(
            () =>
              js(
                "document.querySelector('#master-prompt-dialog [role=status]').textContent.includes('built-in defaults')",
              ),
            "defaults loaded",
          );
          const type = async (text) =>
            js(
              "(()=>{const n=document.querySelector('#master-prompt-dialog textarea');n.value=" +
                JSON.stringify(text) +
                ";n.dispatchEvent(new Event('input'));})()",
            );
          const click = (text) =>
            js(
              "[...document.querySelectorAll('#master-prompt-dialog button')].find(b=>b.textContent===" +
                JSON.stringify(text) +
                ").click()",
            );
          await type("MASTER_FIRST: Prefer metric units.");
          assert.equal((await call("master-prompt-status")).text, "");
          assert.ok(
            await js(
              "document.querySelector('#master-prompt-dialog textarea[readonly]').value.includes('MASTER_FIRST')",
            ),
          );
          await click("Save new version");
          await wait(
            async () =>
              (await call("master-prompt-status")).text.includes(
                "MASTER_FIRST",
              ),
            "first save",
          );
          let saved = await call("master-prompt-status"),
            firstVersion = saved.revision;
          await type("MASTER_SECOND: Use Canadian spelling.");
          await click("Save new version");
          await wait(
            async () =>
              (await call("master-prompt-status")).history.length === 2,
            "second save",
          );
          await js(
            "document.querySelector('#master-prompt-dialog select').value=" +
              JSON.stringify(firstVersion),
          );
          await click("Load selected version into editor");
          await wait(
            () =>
              js(
                "document.querySelector('#master-prompt-dialog textarea').value.includes('MASTER_FIRST')",
              ),
            "history draft",
          );
          assert.ok(
            (await call("master-prompt-status")).text.includes("MASTER_SECOND"),
          );
          await click("Save new version");
          await wait(
            async () =>
              (await call("master-prompt-status")).history.length === 3,
            "rollback save",
          );
          saved = await call("master-prompt-status");
          assert.equal(saved.history[0].restoredFrom, firstVersion);
          await js(
            "document.querySelector('#master-prompt-dialog details').open=true;new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))",
          );
          fs.writeFileSync(
            path.join(root, "editor.png"),
            (await win.webContents.capturePage()).toPNG(),
          );
          await click("Close");
          const send = async (id, text) => {
            const before = requests.length;
            await call("send", { id, text, mode: "chat", attachmentIds: [] });
            await wait(
              async () =>
                !(await call("bootstrap")).busyChatIds.includes(id) &&
                requests.length > before,
              "chat completed",
            );
          };
          await send(first.id, "Hello from the prompt fixture");
          assert.match(requests.at(-1).messages[0].content, /MASTER_FIRST/);
          assert.ok(
            !requests.at(-1).messages[0].content.includes("MASTER_SECOND"),
          );
          await call("session-save", {
            chatId: first.id,
            name: "Master prompt state",
            includeCache: false,
          });
          const durable = new Store(process.env.INFERINT_DATA_DIR),
            entry = durable.state.sessionStates[first.id].find(
              (s) => !s.automatic,
            );
          const checkpoint = JSON.parse(
            fs.readFileSync(
              path.join(durable.root, "sessions", first.id, entry.id + ".json"),
            ),
          );
          assert.match(
            checkpoint.configuration.masterPrompt.text,
            /MASTER_FIRST/,
          );
          assert.match(checkpoint.configuration.system, /MASTER_FIRST/);
          hold = true;
          const beforeBusy = requests.length;
          await call("send", {
            id: first.id,
            text: "Keep this request pending",
            mode: "chat",
            attachmentIds: [],
          });
          await wait(
            () => requests.length > beforeBusy,
            "active model request",
          );
          await assert.rejects(
            call("master-prompt-prepare", {
              expectedRevision: saved.revision,
              text: "Blocked edit",
            }),
            /active work/,
          );
          hold = false;
          for (const res of pending.splice(0)) answer(res);
          await wait(
            async () =>
              !(await call("bootstrap")).busyChatIds.includes(first.id),
            "pending request finished",
          );
          const voice = globalThis.__masterPromptVoice;
          assert.ok(voice);
          voice.authorize = async () => {};
          voice.speech.beginCapture = async () => ({
            id: "fixture-microphone",
          });
          voice.speech.finishCapture = async () => ({
            text: "Voice prompt check",
          });
          let session = await voice.start({ chatId: first.id, mode: "chat" }),
            capture = await voice.begin(session);
          await voice.finish({ ...session, ...capture });
          await voice.pending;
          assert.equal(voice.state().phase, "reply-ready");
          assert.match(requests.at(-1).messages[0].content, /MASTER_FIRST/);
          await voice.stop();
          const coding = await call("new-chat", {
            connectionId: "fixture",
            model: "prompt-fixture",
          });
          const task = await call("task-create", {
            chatId: coding,
            objective: "Create answer.txt",
            criteria: ["answer.txt is exactly 42"],
            plan: ["Write", "Verify"],
          });
          await call("task-configure", {
            chatId: coding,
            root: project,
            enableCoding: true,
            maxMinutes: 1,
            commands: [
              {
                name: "check",
                executable:
                  process.env.INFERINT_TEST_NODE ||
                  "C:\\Program Files\\nodejs\\node.exe",
                args: [
                  "-e",
                  "process.exit(require('fs').readFileSync('answer.txt','utf8')==='42'?0:1)",
                ],
                timeoutMs: 5000,
              },
            ],
            verifications: [
              { criterionId: task.criteria[0].id, command: "check" },
            ],
          });
          const beforeCoding = requests.length;
          await call("task-run", coding);
          await wait(() => codingCalls >= 2, "coding model requests");
          await wait(
            async () => !(await call("bootstrap")).busyChatIds.includes(coding),
            "coding completion",
          );
          assert.equal(
            fs.readFileSync(path.join(project, "answer.txt"), "utf8"),
            "42",
          );
          for (const request of requests.slice(beforeCoding))
            assert.match(request.messages[0].content, /MASTER_FIRST/);
          const current = await call("master-prompt-status"),
            reset = await call("master-prompt-prepare", {
              expectedRevision: current.revision,
              restoreVersion: "built-in",
            });
          await call("master-prompt-apply", { token: reset.token });
          await send(first.id, "Confirm default instructions");
          assert.ok(
            !requests.at(-1).messages[0].content.includes("MASTER_FIRST"),
          );
          const reloaded = new Store(process.env.INFERINT_DATA_DIR);
          assert.equal(reloaded.state.masterPrompt.versions.length, 4);
          fs.writeFileSync(
            path.join(root, "result.json"),
            JSON.stringify(
              {
                passed: true,
                realMainPreloadRenderer: true,
                draftAndPreview: true,
                saveAndRollback: true,
                defaults: true,
                busySaveBlocked: true,
                checkpointPromptRecorded: true,
                durableHistory: true,
                chatRequestHasPrompt: true,
                codingRequestHasPrompt: true,
                voiceRequestHasPrompt: true,
                loopbackModelRequests: requests.length,
                simulatedModel: true,
                simulatedSpeechCapture: true,
                actualExternalRequests: 0,
              },
              null,
              2,
            ),
          );
          server.closeAllConnections();
          server.close();
          app.quit();
        } catch (error) {
          fail(error);
        }
      });
    });
    process.argv.push("--web-ui-test");
    const filename = path.join(base, "src/main.cjs"),
      original = fs.readFileSync(filename, "utf8");
    const source = original
      .replace(
        "require('./native/protocols.cjs').registerAppSchemes(protocol);",
        "",
      )
      .replace(
        "voiceDesktop = new (",
        "voiceDesktop = globalThis.__masterPromptVoice = new (",
      );
    if (
      source === original ||
      !source.includes("globalThis.__masterPromptVoice")
    )
      throw Error("Voice fixture hook missing");
    const mod = new Module(filename, module);
    mod.filename = filename;
    mod.paths = Module._nodeModulePaths(path.dirname(filename));
    mod._compile(source, filename);
  })
  .catch(fail);
setTimeout(() => fail(Error("Master prompt app timed out")), 120000).unref();
