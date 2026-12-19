"use strict";
// Actual source main/preload/renderer, HTTP inference/reviewer fixtures and a
// simulated web provider. No real model, search service or user profile is used.
const { app, dialog } = require("electron"),
  fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict");
const root = process.env.INFERINT_COMPATIBILITY_APP_DIR;
if (!root || !path.isAbsolute(root) || fs.existsSync(root))
  throw Error("Use a fresh absolute compatibility test directory");
fs.mkdirSync(root, { recursive: true });
process.env.INFERINT_DATA_DIR = path.join(root, "data");
app.getAppPath = () => path.resolve(__dirname, "..");
app.disableHardwareAcceleration();
const P = require("../src/native/protocols.cjs");
P.registerAppSchemes(require("electron").protocol);
P.registerAppSchemes = () => {};
let proposalReviews = 0;
dialog.showMessageBox = async (_, options) => {
  if (options.title === "Review proposed adapter") {
    assert.equal(options.defaultId, 0);
    assert.equal(options.cancelId, 0);
    assert.match(options.detail, /\/research\/chat/);
    assert(!calls.some((c) => c.route === "/research/chat"));
    proposalReviews++;
  }
  return { response: 1 };
};
const D = require("../src/inference/definitions.cjs"),
  calls = [];
let webCalls = 0,
  reviewerCalls = 0,
  started = false;
const web = require("../src/web/bridge.cjs").NativeWebBridge;
web.prototype.available = () => true;
web.prototype.call = async (name) => {
  assert.equal(name, "cap_web_research");
  webCalls++;
  return {
    status: "ok",
    jobId: "fixture-research",
    sources: [
      {
        sourceId: "fixture-source",
        url: "https://github.com/example/fixture/blob/pin/api.md",
        status: "ok",
        sourceType: "page",
        text: "POST /research/chat accepts messages, streams OpenAI completions and supports tools. POST /v1/messages/count_tokens returns the input token count.",
      },
    ],
  };
};
const make = (kind) =>
  http.createServer((req, res) => {
    let input = "";
    req.on("data", (b) => (input += b));
    req.on("end", () => {
      const b = input ? JSON.parse(input) : {},
        route = req.url;
      calls.push({ kind, route, method: req.method, body: b });
      res.setHeader("Content-Type", "application/json");
      if (route === "/v1/models")
        return res.end(JSON.stringify({ data: kind === "target" ? [
          { id: kind, context_length: 1048576, capabilities: { tools: true } },
          { id: "short", context_length: 2048, capabilities: { tools: false } },
        ] : [{ id: kind }] }));
      if (kind === "target" && route === "/v1/models/target")
        return res.end(
          JSON.stringify({
            id: "target",
            config: {
              max_position_embeddings: 1048576,
              rope_scaling: {
                factor: 8,
                original_max_position_embeddings: 131072,
              },
              num_nextn_predict_layers: 1,
            },
            max_output_tokens: 4096,
            capabilities: {
              effort: { low: { supported: true }, high: { supported: true } },
            },
          }),
        );
      if (kind === "target" && route === "/openapi.json") {
        const operation = {
          post: {
            requestBody: {
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      model: { type: "string" },
                      messages: { type: "array" },
                      temperature: { type: "number", minimum: 0, maximum: 2 },
                      reasoning_effort: {
                        type: "string",
                        enum: ["low", "high"],
                      },
                    },
                  },
                },
              },
            },
          },
        };
        return res.end(
          JSON.stringify({
            paths: {
              "/v1/chat/completions": operation,
              "/research/chat": operation,
            },
          }),
        );
      }
      if (kind === "reviewer") {
        if (route === "/api/version")
          return res.end('{"version":"fixture-reviewer-1"}');
        if (route === "/api/tags")
          return res.end('{"models":[{"name":"reviewer"}]}');
        if (route === "/api/ps")
          return res.end(
            '{"models":[{"name":"reviewer","context_length":32768}]}',
          );
        if (route === "/api/show")
          return res.end(
            '{"model_info":{"general.architecture":"fixture"},"capabilities":["completion"]}',
          );
        if (route === "/v1/chat/completions") {
          reviewerCalls++;
          const content = JSON.stringify({
            definition: {
              ...D.standard("openai"),
              chatRoute: "/research/chat",
              countTokensRoute: "/v1/messages/count_tokens",
            },
            sourceIds: ["fixture-source"],
          });
          res.setHeader("Content-Type", "text/event-stream");
          return res.end(
            "data: " +
              JSON.stringify({
                choices: [{ delta: { content }, finish_reason: "stop" }],
              }) +
              "\n\ndata: [DONE]\n\n",
          );
        }
      } else {
        if (route === "/v1/messages/count_tokens")
          return res.end('{"input_tokens":7}');
        if (["/v1/chat/completions", "/research/chat"].includes(route)) {
          const raw = JSON.stringify(b.messages),
            marker = /inferint_[a-f0-9]{16}/.exec(raw)?.[0] || "ordinary",
            probe =
              b.tools?.some((t) => t.function?.name === "inferint_probe") &&
              raw.includes("Call inferint_probe");
          if (route === "/v1/chat/completions" && probe) {
            res.statusCode = 400;
            return res.end("{}");
          }
          const content = raw.includes("What is the solid color")
              ? "red"
              : raw.includes("JSON object")
                ? JSON.stringify({ marker })
                : marker,
            message = probe
              ? {
                  content: "",
                  tool_calls: [
                    {
                      id: "probe-call",
                      type: "function",
                      function: {
                        name: "inferint_probe",
                        arguments: JSON.stringify({ marker }),
                      },
                    },
                  ],
                }
              : { content };
          if (b.stream) {
            res.setHeader("Content-Type", "text/event-stream");
            return res.end(
              "data: " +
                JSON.stringify({
                  choices: [
                    {
                      delta: message,
                      finish_reason: probe ? "tool_calls" : "stop",
                    },
                  ],
                  usage: { prompt_tokens: 8, completion_tokens: 4 },
                }) +
                "\n\ndata: [DONE]\n\n",
            );
          }
          return res.end(
            JSON.stringify({
              choices: [
                { message, finish_reason: probe ? "tool_calls" : "stop" },
              ],
            }),
          );
        }
      }
      res.statusCode = 404;
      res.end("{}");
    });
  });
const target = make("target"),
  reviewer = make("reviewer");
const fail = (e) => {
  console.error(e.stack || e);
  fs.writeFileSync(path.join(root, "error.txt"), e.stack || String(e));
  app.exit(1);
};
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);
const wait = async (fn, label) => {
  for (let i = 0; i < 400; i++) {
    if (await fn()) {
      console.log("Verified", label);
      return;
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  throw Error("Timed out: " + label);
};
app
  .whenReady()
  .then(async () => {
    await Promise.all(
      [target, reviewer].map(
        (s) => new Promise((r) => s.listen(0, "127.0.0.1", r)),
      ),
    );
    const base = "http://127.0.0.1:" + target.address().port,
      reviewerBase = "http://127.0.0.1:" + reviewer.address().port,
      { Store } = require("../src/core.cjs"),
      store = new Store(process.env.INFERINT_DATA_DIR);
    store.state.connections = [
      {
        id: "reviewer",
        base: reviewerBase,
        kind: "ollama",
        protocol: "openai",
        context: 32768,
        models: [{ id: "reviewer", loaded: true, context: 32768 }],
      },
    ];
    store.save();
    // Automatic first-run discovery must remain inside these isolated fixtures.
    const core = require("../src/core.cjs"),
      inspect = core.inspect;
    core.inspect = (url, ...args) =>
      [base, reviewerBase].includes(url)
        ? inspect(url, ...args)
        : Promise.reject(Error("Outside fixture endpoints"));
    require("../src/platform.cjs").PlatformAdapter.prototype.listeningEndpoints =
      async () => [
        { host: "127.0.0.1", port: target.address().port },
        { host: "127.0.0.1", port: reviewer.address().port },
      ];
    app.on("browser-window-created", (_e, win) => {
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
          await wait(
            () =>
              js(
                'typeof state!=="undefined"&&!!window.InferintServerCompatibility',
              ),
            "renderer",
          );
          await js(
            "document.getElementById('base-url').value=" +
              JSON.stringify(base) +
              ";document.getElementById('server-fit-mode').value='offline';document.getElementById('server-protocol').value='auto';document.getElementById('connect-form').onsubmit({preventDefault(){}})",
          );
          await wait(
            () =>
              js(
                "state.connections.some(c=>c.base===" +
                  JSON.stringify(base) +
                  ")",
              ),
            "connection",
          );
          const id = await js(
            "state.connections.find(c=>c.base===" +
              JSON.stringify(base) +
              ").id",
          );
          await wait(
            async () =>
              !(await call("runner-compatibility-status", { connectionId: id }))
                .busy,
            "offline fit",
          );
          const first = await call("runner-compatibility-status", {
            connectionId: id,
          });
          assert.equal(first.record.stage, 2);
          assert.equal(first.record.status, "partial");
          assert.equal(
            first.record.tests.find((t) => t.id === "chat.tools").status,
            "unknown",
          );
          const discovery = await call("discover", {
            port: target.address().port,
          });
          await call("approve-environment", discovery.candidates[0].id);
          await js(
            "(async()=>{state=await action('bootstrap');render();setView('servers')})()",
          );
          assert.equal(await js("document.body.dataset.onboarding"), "false");
          const selector =
            "[...document.querySelectorAll('.compatibility-panel')].find(p=>p.dataset.connectionId===" +
            JSON.stringify(id) +
            ")";
          await wait(() => js("!!(" + selector + ")"), "compatibility panel");
          await wait(
            () =>
              js(
                "![...(" +
                  selector +
                  ").querySelectorAll('button')].find(b=>b.textContent==='Research gaps online').disabled",
              ),
            "online button ready",
          );
          await js(
            "[...(" +
              selector +
              ").querySelectorAll('button')].find(b=>b.textContent==='Research gaps online').click()",
          );
          await wait(async () => {
            const s = await call("runner-compatibility-status", {
              connectionId: id,
            });
            return !s.busy && s.record.stage === 3;
          }, "online fit");
          const online = await call("runner-compatibility-status", {
            connectionId: id,
          });
          assert.equal(
            online.record.status,
            "compatible",
            JSON.stringify(online.record.notes),
          );
          assert.equal(
            online.record.active.definition.chatRoute,
            "/research/chat",
          );
          assert.equal(
            online.record.tests.filter((t) => t.status === "supported").length,
            6,
          );
          assert.equal(proposalReviews, 1);
          assert.equal(webCalls, 1);
          assert.equal(reviewerCalls, 1);
          // Read model facts through the actual UI and IPC without generating,
          // allocating a context or changing the tested chat profile.
          const postsBeforeRefresh = calls.filter(
            (c) => c.method === "POST",
          ).length;
          await wait(
            () =>
              js(
                "![...(" +
                  selector +
                  ").querySelectorAll('button')].find(b=>b.textContent==='Refresh model/settings').disabled",
              ),
            "metadata button ready",
          );
          await js(
            "[...(" +
              selector +
              ").querySelectorAll('button')].find(b=>b.textContent==='Refresh model/settings').click()",
          );
          await wait(async () => {
            const s = await call("runner-compatibility-status", {
              connectionId: id,
            });
            return (
              !s.busy &&
              s.discovery.features.find((f) => f.id === "context.native_max")
                .value === 131072
            );
          }, "model metadata refresh");
          const refreshed = await call("runner-compatibility-status", {
            connectionId: id,
          });
          const fact = (id) =>
            refreshed.discovery.features.find((f) => f.id === id);
          assert.equal(fact("context.model_max").value, 1048576);
          assert.equal(fact("generation.output_max").value, 4096);
          assert.equal(fact("speculation.mtp").modelSupport, "advertised");
          assert.equal(fact("speculation.mtp").verified, false);
          assert.deepEqual(fact("reasoning.effort").options, ["low", "high"]);
          assert.equal(
            calls.filter((c) => c.method === "POST").length,
            postsBeforeRefresh,
          );
          assert.equal(
            refreshed.record.active.expiresAt,
            online.record.active.expiresAt,
          );
          await js(
            "[...(" +
              selector +
              ").querySelectorAll('button')].find(b=>b.textContent==='Review and stage native settings').click()",
          );
          await wait(
            () =>
              js(
                "!!document.querySelector('dialog[open] textarea[aria-label=\"Native settings JSON\"]')",
              ),
            "native settings dialog",
          );
          await js(
            "{const e=document.querySelector('dialog[open] textarea');e.value=JSON.stringify({request:{temperature:0.25}});e.dispatchEvent(new Event('input'));[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='Review native settings').click();}",
          );
          await wait(
            () =>
              js(
                "![...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='Stage native settings').disabled",
              ),
            "native review",
          );
          await js(
            "[...document.querySelectorAll('dialog[open] button')].find(b=>b.textContent==='Stage native settings').click()",
          );
          await wait(
            async () =>
              (await call("config-status", { base, model: "target" }))
                .nativeDraft?.phase === "staged",
            "native draft saved",
          );
          assert.equal(
            (await call("config-status", { base, model: "target" })).nativeDraft
              .native.request.temperature,
            0.25,
          );
          await js("document.querySelector('dialog[open]').close()");
          const chatId = await call("new-chat", {
            connectionId: id,
            model: "target",
          });
          await js("(async()=>{state=await action('bootstrap');chatId="+JSON.stringify(chatId)+";connectionId="+JSON.stringify(id)+";render();setView('health')})()");
          for (const [model, label] of [["short","2K context · No tools"],["target","1024K context · Tools supported"]]) {
            await js("$('model').value="+JSON.stringify(model)+";$('model').onchange()");
            await wait(() => js("!modelSwitching && chat()?.model==="+JSON.stringify(model)), "switch to "+model);
            assert.equal(await js("$('context-label').textContent"), label);
            assert.equal(await js("chatId"), chatId);
            await wait(() => js("$('context-panel').querySelector('p').textContent.startsWith("+JSON.stringify(model+" · ")+")"), "context inspector for "+model);
            const info = await call("context-status",{connectionId:id,chatId,model});
            assert.equal(info.capacity,model==="short"?2048:1048576);
          }
          await call("send", { id: chatId, text: "ordinary" });
          await wait(
            () =>
              calls.some(
                (c) =>
                  c.route === "/research/chat" &&
                  JSON.stringify(c.body.messages).includes("ordinary"),
              ),
            "fitted request",
          );
          await wait(
            () =>
              js(
                "state.chats.find(c=>c.id===" +
                  JSON.stringify(chatId) +
                  ').messages.some(m=>m.role==="assistant"&&m.status==="complete")',
              ),
            "answer",
          );
          await new Promise((r) => setTimeout(r, 100));
          await js(
            "(async()=>{state=await action('bootstrap');render();setView('servers')})()",
          );
          assert.equal(await js("document.body.dataset.onboarding"), "false");
          await js(
            "(" +
              selector +
              ").querySelector('[data-role=model-settings]').scrollIntoView({block:'start'})",
          );
          const scrollBefore = await js(
            "document.getElementById('view-servers').scrollTop",
          );
          assert.ok(scrollBefore > 0);
          await js("render()");
          assert.equal(
            await js("document.getElementById('view-servers').scrollTop"),
            scrollBefore,
          );
          await wait(
            () =>
              js(
                "{const r=(" +
                  selector +
                  ").querySelector('[data-role=model-settings]').getBoundingClientRect();r.top>=90&&r.top<300}",
              ),
            "visible settings panel",
          );
          // Hidden Wayland windows may never receive a frame for capturePage.
          if (process.platform === "linux" && process.env.WAYLAND_DISPLAY) {
            win.showInactive();
            await js(
              "new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))",
            );
          }
          const image = await win.webContents.capturePage();
          assert(!image.isEmpty());
          fs.writeFileSync(path.join(root, "compatibility.png"), image.toPNG());
          const persisted = JSON.parse(
            fs.readFileSync(
              path.join(
                process.env.INFERINT_DATA_DIR,
                "inference-compatibility",
                D.hash({ base, model: "target" }) + ".json",
              ),
            ),
          );
          assert.equal(persisted.active.definition.chatRoute, "/research/chat");
          fs.writeFileSync(
            path.join(root, "result.json"),
            JSON.stringify(
              {
                passed: true,
                actualMainPreloadRenderer: true,
                offlineFit: true,
                onlineResearchAndLocalReviewer: true,
                groundedProposalTested: true,
                allSixCapabilitiesPassed: true,
                fittedAdapterUsedByChat: true,
                persisted: true,
                passiveModelSettingsRefresh: true,
                nativeVersusExtendedContext: true,
                modelMtpAdvertisementOnly: true,
                typedSettingsReviewedAndStaged: true,
                settingsVisibleAndScrollPreserved: true,
                webCalls,
                reviewerCalls,
                actualModelsLoaded: 0,
              },
              null,
              2,
            ),
          );
          console.log("Verified saved adapter and chat");
          win.destroy();
          for (const s of [target, reviewer]) {
            s.closeAllConnections();
            s.close();
          }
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
  () => fail(Error("Compatibility source app exceeded time budget")),
  120000,
).unref();
