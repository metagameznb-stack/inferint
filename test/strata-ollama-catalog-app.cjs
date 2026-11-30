"use strict";
// Real main/preload staging against metadata-only HTTP fixtures. Any inference,
// model mutation or server command is a test failure; no native model is loaded.
const { app } = require("electron"),
  fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict");
const root = process.env.INFERINT_CATALOG_APP_DIR,
  base = path.resolve(__dirname, "..");
if (!root || !path.isAbsolute(root) || fs.existsSync(root))
  throw Error("Use a fresh absolute catalog test directory");
fs.mkdirSync(root, { recursive: true });
process.env.INFERINT_DATA_DIR = path.join(root, "data");
app.getAppPath = () => base;
app.disableHardwareAcceleration();
const protocols = require("../src/native/protocols.cjs");
protocols.registerAppSchemes(require("electron").protocol);
protocols.registerAppSchemes = () => {};
const calls = [];
let started = false,
  strataVersion = "fixture-strata-1";
const server = (kind) =>
  http.createServer((req, res) => {
    let input = "";
    req.on("data", (b) => (input += b));
    req.on("end", () => {
      calls.push({ kind, method: req.method, route: req.url });
      res.setHeader("Content-Type", "application/json");
      const model = kind + "-fixture";
      if (req.method === "GET" && req.url === "/v1/models")
        return res.end(JSON.stringify({ data: [{ id: model }] }));
      if (kind === "strata" && req.method === "GET" && req.url === "/v1/status")
        return res.end(
          JSON.stringify({
            service: "strata",
            engine: strataVersion,
            model,
            loaded: false,
            context: { native: 8192 },
          }),
        );
      if (
        kind === "ollama" &&
        req.method === "GET" &&
        req.url === "/api/version"
      )
        return res.end('{"version":"fixture-ollama-1"}');
      if (kind === "ollama" && req.method === "GET" && req.url === "/api/tags")
        return res.end(JSON.stringify({ models: [{ name: model }] }));
      if (kind === "ollama" && req.method === "GET" && req.url === "/api/ps")
        return res.end('{"models":[]}');
      if (
        kind === "ollama" &&
        req.method === "POST" &&
        req.url === "/api/show"
      ) {
        assert.equal(JSON.parse(input).model, model);
        return res.end(
          JSON.stringify({
            model_info: { "general.architecture": "fixture" },
            details: { family: "fixture" },
            capabilities: ["completion"],
          }),
        );
      }
      res.statusCode = 404;
      res.end("{}");
    });
  });
const strata = server("strata"),
  ollama = server("ollama");
const fail = (e) => {
  fs.writeFileSync(path.join(root, "error.txt"), e.stack || String(e));
  app.exit(1);
};
process.on("uncaughtException", fail);
process.on("unhandledRejection", fail);
const wait = async (fn) => {
  const until = Date.now() + 20000;
  while (Date.now() < until) {
    if (await fn()) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw Error("Catalog app timed out");
};
app
  .whenReady()
  .then(async () => {
    await Promise.all(
      [strata, ollama].map(
        (s) => new Promise((r) => s.listen(0, "127.0.0.1", r)),
      ),
    );
    const { Store } = require("../src/core.cjs"),
      store = new Store(process.env.INFERINT_DATA_DIR);
    store.state.advancedMode = true;
    store.state.connections = [
      ["strata", strata],
      ["ollama", ollama],
    ].map(([kind, s]) => ({
      id: kind,
      kind,
      base: "http://127.0.0.1:" + s.address().port,
      models: [{ id: kind + "-fixture" }],
    }));
    store.save();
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
          await wait(() => js('typeof state!=="undefined"&&!!window.inferint'));
          const outcomes = [];
          for (const c of store.state.connections) {
            const native =
              c.kind === "strata"
                ? {
                    startup: { "--kv": "k8v4", reasoning_budget_tokens: 2048 },
                    environment: { STRATA_FUTURE_OPTION: "1" },
                  }
                : {
                    request: { temperature: 0.4, num_ctx: 8192, stop: ["END"] },
                    model: { seed: 42, repeat_penalty: 1.1 },
                  };
            const payload = { base: c.base, model: c.kind + "-fixture" },
              evaluated = await call("config-evaluate", {
                ...payload,
                patch: { native },
              });
            assert.equal(
              evaluated.catalog.settings.length,
              c.kind === "strata" ? 84 : 55,
            );
            assert.equal(evaluated.catalog.upstreams.length, c.kind === "strata" ? 2 : 3);
            assert.equal(evaluated.applyAvailable, false);
            const result = await call("config-stage", {
              ...payload,
              config: { native },
              expectedSnapshotId: evaluated.snapshotId,
            });
            assert.deepEqual(result.native, native);
            assert.equal(result.applyAvailable, false);
            assert.equal(result.token, undefined);
            const status = await call("config-status", payload);
            assert.equal(status.nativeDraft.phase, "staged");
            assert.equal(status.nativeDraft.needsReevaluation, false);
            assert.ok(result.settings.some((s) => s.support === "documented"));
            outcomes.push({
              kind: c.kind,
              settings: evaluated.catalog.settings.length,
              stageOnly: true,
            });
          }
          const c = store.state.connections[0],
            payload = { base: c.base, model: "strata-fixture" },
            native = { startup: { "--kv": "k8v4" } },
            review = await call("config-evaluate", {
              ...payload,
              patch: { native },
            });
          strataVersion = "fixture-strata-2";
          await assert.rejects(
            call("config-stage", {
              ...payload,
              config: { native },
              expectedSnapshotId: review.snapshotId,
            }),
            /version or adapter schema changed/,
          );
          assert.ok(
            calls.every(
              (c) =>
                c.method === "GET" ||
                (c.kind === "ollama" &&
                  c.method === "POST" &&
                  c.route === "/api/show"),
            ),
          );
          assert.ok(
            !calls.some((c) =>
              /completions|\/generate|\/chat|\/load|\/unload/.test(c.route),
            ),
          );
          const {
              NativeSettingsStaging,
            } = require("../src/runner-settings-staging.cjs"),
            reopened = new NativeSettingsStaging({
              store,
              inspect: async () => {
                throw Error("No network on status");
              },
            });
          for (const c of store.state.connections) {
            const draft = reopened.status(c.base, c.kind + "-fixture");
            assert.equal(draft.applyAvailable, false);
            assert.equal(draft.needsReevaluation, true);
          }
          fs.writeFileSync(
            path.join(root, "result.json"),
            JSON.stringify(
              {
                passed: true,
                realMainPreloadRenderer: true,
                metadataHttpFixtures: true,
                outcomes,
                versionDriftRejected: true,
                draftsSurviveReload: true,
                metadataRequests: calls.length,
                modelInferenceOrMutationRequests: 0,
                actualModelsLoaded: 0,
              },
              null,
              2,
            ),
          );
          for (const s of [strata, ollama]) {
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
  () => fail(Error("Catalog app qualification timed out")),
  60000,
).unref();
