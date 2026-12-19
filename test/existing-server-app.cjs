"use strict";
// Real first-run renderer, OS listener discovery and transport, restricted to G3 fixtures.
const { app } = require("electron"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { startInferenceServer } = require("./fixtures/inference-server.cjs");
// Chromium can write on exit after Electron's quit event. Clean up from the parent.
if (!process.versions.electron) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-o1-"));
  try {
    const args =
      process.platform === "linux" && process.env.WAYLAND_DISPLAY
        ? ["--ozone-platform=wayland"]
        : [];
    require("node:child_process").execFileSync(
      require("electron"),
      [...args, __filename],
      {
        env: { ...process.env, INFERINT_O1_TEMP: temp },
        stdio: "inherit",
        timeout: 90000,
      },
    );
  } finally {
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
  }
  return;
}
const root = process.env.INFERINT_O1_TEMP;
assert(root && path.isAbsolute(root) && !fs.readdirSync(root).length);
process.env.INFERINT_DATA_DIR = path.join(root, "data");
app.setPath("userData", root);
app.getAppPath = () => path.resolve(__dirname, "..");
app.disableHardwareAcceleration();
const schemes = require("../src/native/protocols.cjs");
schemes.registerAppSchemes(require("electron").protocol);
schemes.registerAppSchemes = () => {};
const core = require("../src/core.cjs"),
  inspect = core.inspect;
const adapter = require("../src/platform.cjs").PlatformAdapter.prototype,
  listen = adapter.listeningEndpoints;
const fixtures = [];
const managed = process.env.INFERINT_TEST_MANAGED === "1";
let managedBase,
  launchReviews = 0;
let online = false,
  checking = false,
  cancelled = false;
core.inspect = async (base, ...args) => {
  if (base === "https://pending.invalid") {
    checking = true;
    return new Promise((resolve, reject) =>
      args[1].signal.addEventListener(
        "abort",
        () => {
          cancelled = true;
          reject(Error("Cancelled"));
        },
        { once: true },
      ),
    );
  }
  if (base === "https://approved.invalid")
    return {
      base,
      kind: "openai-compatible",
      models: [{ id: "remote-fixture" }],
    };
  if (managed && base === managedBase) return inspect(base, ...args);
  if (!online || !fixtures.some((f) => f.base === base))
    throw Error("Outside test endpoints");
  return inspect(base, ...args);
};
adapter.listeningEndpoints = async function () {
  const endpoints = (await listen.call(this)).filter(
    (e) =>
      (managedBase && Number(new URL(managedBase).port) === e.port) ||
      fixtures.some((f) => Number(new URL(f.base).port) === e.port),
  );
  return [...endpoints, ...endpoints];
};
function fail(error) {
  console.error(error);
  app.exit(1);
}
process.on("unhandledRejection", fail);
process.on("uncaughtException", fail);
setTimeout(() => fail(Error("O1 desktop test timed out")), 75000).unref();
app
  .whenReady()
  .then(async () => {
    fixtures.push(await startInferenceServer(), await startInferenceServer());
    const [first, second] = fixtures;
    let modelReviews = 0,
      acceptModel = false;
    let acceptInstall = false,
      reviewCount = 0;
    const runtime = require("../src/deployment/setup-runtime.cjs").plan(
      process.env.INFERINT_DATA_DIR,
    );
    require("electron").dialog.showMessageBox = async (_win, options) => {
      if (managed && options.title === "Run a managed model server") {
        assert(
          options.detail.includes(
            "Port " + new URL(first.base).port + " is occupied",
          ),
        );
        managedBase = options.detail.match(
          /Save (http:\/\/127\.0\.0\.1:\d+)/,
        )[1];
        assert.equal(options.defaultId, 0);
        return { response: launchReviews++ === 0 ? 0 : 1 };
      }
      if (options.title === "Download GGUF model") {
        modelReviews++;
        assert.match(options.detail, /Apache 2.0/);
        assert.match(options.detail, /396705472 bytes/);
        assert.match(options.detail, /CPU|RAM/);
        assert.equal(options.defaultId, 0);
        return { response: acceptModel ? 1 : 0 };
      }
      if (options.title !== "Install local inference server")
        return { response: 0 };
      reviewCount++;
      assert(options.message.includes(runtime.version));
      for (const field of [
        runtime.url,
        String(runtime.bytes),
        runtime.location,
        runtime.sha256,
      ])
        assert(options.detail.includes(field));
      assert.equal(options.defaultId, 0);
      return { response: acceptInstall ? 1 : 0 };
    };
    require("electron").dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [path.join(root, "llama-server")],
    });
    app.once("browser-window-created", (_, win) => {
      win.webContents.setBackgroundThrottling(false);
      win.webContents.once("did-finish-load", async () => {
        const js = (expression) =>
          win.webContents.executeJavaScript(expression);
        async function wait(expression) {
          for (let i = 0; i < 400; i++) {
            if (await js(expression)) return;
            await new Promise((r) => setTimeout(r, 75));
          }
          console.log(
            await js(
              "document.querySelector('#runner-setup-dialog [role=status]')?.textContent",
            ),
          );
          throw Error("Timed out waiting for " + expression);
        }
        const idle = "typeof discoveryBusy!=='undefined'&&!discoveryBusy";
        const cards = "document.querySelectorAll('#discovery-results article')";
        const state = () => js("window.inferint.call('bootstrap')");
        await wait(
          "document.body.dataset.onboarding==='true' && !!state?.environment",
        );
        for (const id of ["setup-local", "setup-existing", "setup-remote"])
          assert(
            await js(
              "document.getElementById('" + id + "').getClientRects().length>0",
            ),
          );
        await js("$('setup-local').click()");
        assert(await js("$('setup-runner').getClientRects().length>0"));
        await wait("document.querySelector('#setup-fit strong')!==null");
        assert(
          await js("$('setup-fit').textContent.includes('profile drive')"),
        );
        console.log("O4 desktop:", await js("$('setup-fit').innerText"));
        await js("$('setup-install').click()");
        await wait("!installingRuntime");
        assert.equal(reviewCount, 1);
        assert(!fs.existsSync(runtime.location));
        assert(
          await js("$('discovery-state').textContent.includes('cancelled')"),
        );
        if (managed || process.env.INFERINT_TEST_RUNTIME_DOWNLOAD === "1") {
          acceptInstall = true;
          await js("$('setup-install').click()");
          await wait("!installingRuntime");
          assert.equal(reviewCount, 2);
          assert(
            fs.existsSync(runtime.executable),
            await js("$('discovery-state').textContent"),
          );
          assert.equal(
            await js("$('profile-command').value"),
            runtime.executable,
          );
          assert.equal(await js("$('profile-kind').value"), "llama.cpp");
          assert.equal((await state()).profiles.length, 0);
          if (managed) {
            const service = require("../src/deployment/setup-model.cjs");
            const model = service.selected("qwen3-06b");
            const folder = path.join(process.env.INFERINT_DATA_DIR, "models");
            fs.mkdirSync(folder, { recursive: true });
            fs.copyFileSync(
              path.join(process.env.INFERINT_MODEL_DIR, model.filename),
              path.join(folder, model.filename),
            );
            await wait("$('setup-model')?.options.length===3");
            await js(
              "$('setup-model').value='qwen3-06b';$('setup-model').onchange();$('setup-model-review').click()",
            );
            await wait("!$('setup-model-review').disabled");
            assert(
              JSON.parse(await js("$('profile-args').value")).includes(
                path.join(folder, model.filename),
              ),
            );
            const port = new URL(first.base).port;
            await js(
              "$( 'profile-base').value=" +
                JSON.stringify(first.base) +
                ";$('profile-args').value=$('profile-args').value.replace('8080','" +
                port +
                "');$('profile-form').requestSubmit()",
            );
            const status =
              "document.querySelector('#runner-setup-dialog [role=status]')?.textContent";
            await wait(status + "?.includes('Launch profile saved')");
            const start =
              "[...document.querySelectorAll('#profile-list .profile-actions button')].find(b=>b.textContent==='Start').click()";
            await js(start);
            await wait(
              status +
                "?.includes('Start cancelled')||" +
                status +
                "?.includes('Error')",
            );
            assert.equal(launchReviews, 1, await js(status));
            assert.equal((await state()).profiles[0].base, first.base);
            assert.equal((await state()).profiles[0].owned, false);
            online = true;
            await js(start);
            try {
              await wait(
                "($('discovery-state').textContent.includes('Test reply from')&&!discoveryBusy)||(" +
                  status +
                  "?.includes('Error'))",
              );
              const profile = (await state()).profiles[0];
              assert(profile.owned, await js(status));
              assert.equal(profile.base, managedBase);
              assert.notEqual(profile.base, first.base);
              assert.equal(
                profile.args[profile.args.indexOf("--port") + 1],
                new URL(profile.base).port,
              );
              const message = await js("$('discovery-state').textContent");
              console.log(message);
              assert.match(message, /Test reply from/);
              assert(
                await js(
                  "$('discovery-results').innerText.includes(" +
                    JSON.stringify(profile.base) +
                    ")",
                ),
              );
            } finally {
              const profile = (await state()).profiles[0];
              if (profile.owned)
                await js(
                  "window.inferint.call('runner',{id:" +
                    JSON.stringify(profile.id) +
                    ",action:'stop'})",
                );
            }
            assert.equal((await state()).profiles[0].owned, false);
            assert((await fetch(first.base + "/v1/models")).ok);
            assert(
              await require("../src/deployment/providers.cjs").portFree(
                Number(new URL(managedBase).port),
              ),
            );
            console.log(
              "O7 PASS real inference, alternate port and isolated stop",
            );
            await Promise.all(fixtures.map((f) => f.close()));
            win.destroy();
            app.quit();
            return;
          }
          await js("$('runner-setup-dialog').close()");
          await wait("!runnerSetupDialog");
          console.log(
            "O5 PASS: consent, cancellation, verified download and local profile editor handoff",
          );
        }
        await js("$('setup-runner').click()");
        await wait("!!document.querySelector('#runner-setup-dialog[open]')");
        assert.equal(await js("$('profile-kind').value"), "llama.cpp");
        await wait("$('setup-model')?.options.length===3");
        const beforeReview = await js("$('profile-args').value");
        await js(
          "$('setup-model').value='qwen3-06b';$('setup-model').onchange();$('setup-model-review').click()",
        );
        await wait("!$('setup-model-review').disabled");
        assert.equal(modelReviews, 1);
        assert.equal(await js("$('profile-args').value"), beforeReview);
        assert.equal(await js("$('profile-form').inert"), false);
        if (process.env.INFERINT_TEST_MODEL_DOWNLOAD === "1") {
          acceptModel = true;
          for (const pass of ["Downloaded", "Reused"]) {
            await js("$('setup-model-review').click()");
            await wait("!$('setup-model-review').disabled");
            const status = await js(
              "runnerSetupDialog.querySelector('[role=status]').textContent",
            );
            assert(status.includes(pass), status);
            const args = JSON.parse(await js("$('profile-args').value"));
            assert.equal(args[0], "--model");
            assert.equal(fs.statSync(args[1]).size, 396705472);
            assert.deepEqual(args.slice(2), JSON.parse(beforeReview));
            assert.equal(modelReviews, 2);
          }
          console.log("O6 PASS verified download, reuse and launch arguments");
        }
        await js("$('runner-setup-dialog').close()");
        await wait("!runnerSetupDialog");
        await js("$('setup-back').click()");
        for (const nav of ["setup-back", "setup-cancel"]) {
          await js(
            "$('setup-remote').click();$('setup-address').value='http://example.invalid';$('setup-key').value='test-only';$('setup-remote-page').requestSubmit()",
          );
          assert(
            await js("$('discovery-state').textContent.includes('HTTPS')"),
          );
          await js("$('" + nav + "').click()");
          assert(
            await js(
              "!$('setup-key').value && !$('setup-address').value && !$('setup-choices').hidden",
            ),
          );
        }
        await js(
          "$('setup-remote').click();$('setup-address').value='https://pending.invalid';$('setup-remote-page').requestSubmit()",
        );
        for (let i = 0; i < 100 && !checking; i++)
          await new Promise((r) => setTimeout(r, 20));
        assert(checking);
        await js("$('setup-cancel').click()");
        await wait("!setupSaving && setupPage==='choices'");
        assert(cancelled);
        if (process.env.INFERINT_TEST_REMOTE_ROUTE === "1") {
          await js(
            "$('setup-remote').click();$('setup-address').value='https://approved.invalid';$('setup-remote-page').requestSubmit()",
          );
          await wait(
            "!setupSaving && document.body.dataset.onboarding==='false'",
          );
          assert.equal(
            await js("connection().base"),
            "https://approved.invalid",
          );
          assert.equal(await js("$('model').value"), "remote-fixture");
          await Promise.all(fixtures.map((f) => f.close()));
          console.log(
            "O3 PASS: simulated HTTPS server active after explicit submission",
          );
          win.destroy();
          app.quit();
          return;
        }
        const before = await state();
        assert.equal(before.connections.length, 0);
        assert.equal(before.profiles.length, 0);
        assert.equal(before.environment.approved, null);
        assert.equal(
          await js("discoveryBusy || runnerSetupBusy || setupSaving"),
          false,
        );
        await js("$('setup-existing').click()");
        await wait(
          idle +
            " && document.querySelector('#discovery-state').textContent.includes('No running inference server')",
        );
        for (const id of [
          "setup-existing-local",
          "discover-environment",
          "runner-port",
        ])
          assert(
            await js(
              "document.getElementById('" + id + "').getClientRects().length>0",
            ),
          );
        await js("$('setup-cancel').click()");
        assert(
          await js(
            "setupPage==='choices' && !discoveryBusy && !automaticDiscoveryPort",
          ),
        );
        console.log(
          "O3 PASS: three paths, Back, Cancel, cleared credentials, no saved connections or jobs",
        );
        await js("$('setup-existing').click()");
        await wait(idle);
        online = true;
        await js("document.getElementById('discover-environment').click()");
        await wait(idle + " && " + cards + ".length===2");
        for (const f of fixtures)
          assert(
            await js(
              "document.getElementById('discovery-results').textContent.includes(" +
                JSON.stringify(f.base) +
                ")",
            ),
          );
        assert.equal((await state()).connections.length, 0);
        assert(
          await js(
            "document.getElementById('runner-port').getClientRects().length>0",
          ),
        );
        const firstCount = first.requests.length;
        await js(
          "document.getElementById('runner-port').value='" +
            new URL(second.base).port +
            "';document.querySelector('#port-form button').click()",
        );
        await wait(idle + " && " + cards + ".length===1");
        assert.equal(first.requests.length, firstCount);
        assert(
          await js(
            cards +
              "[0].textContent.includes(" +
              JSON.stringify(second.base) +
              ")",
          ),
        );
        assert.equal((await state()).environment.approved, null);
        await js(cards + "[0].querySelector('button.primary').click()");
        await wait("document.body.dataset.onboarding==='false'");
        const result = await state();
        assert.deepEqual(
          result.connections.map((c) => c.base),
          [second.base],
        );
        assert.equal(result.environment.approved.endpoint.base, second.base);
        assert.equal(
          result.environment.approved.management.launchPermission,
          false,
        );
        assert.equal(await js("connection().base"), second.base);
        assert(
          fixtures.every((f) => f.requests.every((r) => r.method === "GET")),
        );
        console.log(
          "O1 PASS: empty scan, retry, two distinct servers, manual port, read-only approval and active selection",
        );
        await Promise.all(fixtures.map((f) => f.close()));
        win.destroy();
        app.quit();
      });
    });
    process.argv.push("--web-ui-test");
    require("../src/main.cjs");
  })
  .catch(fail);
