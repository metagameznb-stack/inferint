"use strict";
// Opt-in source rehearsal. No installed desktop or human acceptance credit.
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const { randomUUID } = require("node:crypto");
const https = require("node:https"),
  http = require("node:http");
const { plan } = require("../src/deployment/setup-runtime.cjs");
const { choosePort } = require("../src/deployment/providers.cjs");
const model = "Qwen3-0.6B-Q4_K_M.gguf";
async function parent() {
  if (!process.argv.includes("--download"))
    throw Error(
      "Use --download to install the pinned CPU runtime and Qwen3 0.6B in a temporary profile.",
    );
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-o9-"));
  const key = randomUUID(),
    cert = path.join(root, "test.crt"),
    privateFile = path.join(root, "test.key");
  let server,
    proxy,
    authenticated = 0;
  async function run(route, base) {
    const folder = path.join(root, route);
    fs.mkdirSync(folder);
    const args =
      process.platform === "linux" && process.env.WAYLAND_DISPLAY
        ? ["--ozone-platform=wayland", "--password-store=gnome-libsecret"]
        : [];
    const child = spawn(require("electron"), [...args, __filename], {
      env: {
        ...process.env,
        INFERINT_O9_ROUTE: route,
        INFERINT_O9_FOLDER: folder,
        INFERINT_O9_BASE: base,
        ...(route === "remote"
          ? { INFERINT_O9_KEY: key, NODE_EXTRA_CA_CERTS: cert }
          : {}),
      },
      stdio: "inherit",
      timeout: 480000,
    });
    const [code] = await once(child, "exit");
    assert.equal(code, 0, route);
    const receipt = JSON.parse(
      fs.readFileSync(path.join(folder, "result.json")),
    );
    assert.equal(receipt.route, route);
    console.log(JSON.stringify(receipt));
  }
  try {
    await run("local", "http://127.0.0.1:8080");
    const data = path.join(root, "local", "data");
    const port = await choosePort(20191, new Set());
    const base = "http://127.0.0.1:" + port;
    server = spawn(
      plan(data).executable,
      [
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--model",
        path.join(data, "models", model),
        "--ctx-size",
        "8192",
        "--parallel",
        "1",
      ],
      { stdio: "ignore", cwd: path.dirname(plan(data).executable) },
    );
    await once(server, "spawn");
    const entry = { child: server };
    const owned = require("../src/managed-runner-process.cjs").endpointOwned;
    for (let i = 0; ; i++) {
      if (i > 120 || server.exitCode !== null)
        throw Error("External test server failed to start");
      if (
        (await owned(entry, base)) &&
        (
          await fetch(base + "/health", {
            signal: AbortSignal.timeout(2000),
          }).catch(() => null)
        )?.ok
      )
        break;
      await delay(250);
    }
    await run("existing", base);
    assert(await owned(entry, base));
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-days",
        "1",
        "-subj",
        "/CN=walkthrough",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
        "-keyout",
        privateFile,
        "-out",
        cert,
      ],
      { stdio: "ignore" },
    );
    proxy = https.createServer(
      { key: fs.readFileSync(privateFile), cert: fs.readFileSync(cert) },
      (req, res) => {
        if (req.headers.authorization !== "Bearer " + key) {
          res.writeHead(401).end();
          return;
        }
        if (req.method === "POST" && req.url === "/v1/chat/completions")
          authenticated++;
        const upstream = http.request(
          {
            host: "127.0.0.1",
            port,
            method: req.method,
            path: req.url,
            headers: { "content-type": "application/json" },
          },
          (r) => {
            res.writeHead(r.statusCode, r.headers);
            r.pipe(res);
          },
        );
        upstream.on("error", () => res.destroy());
        req.pipe(upstream);
      },
    );
    proxy.listen(0, "127.0.0.1");
    await once(proxy, "listening");
    await run("remote", "https://127.0.0.1:" + proxy.address().port);
    assert(authenticated > 0);
  } finally {
    proxy?.close();
    proxy?.closeAllConnections();
    if (server?.pid && server.exitCode === null && server.signalCode === null) {
      const end = once(server, "exit");
      server.kill();
      await end;
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
}
async function desktop() {
  const { app, dialog } = require("electron");
  const { INFERINT_O9_ROUTE: route, INFERINT_O9_FOLDER: folder } = process.env;
  let base = route === "local" ? null : process.env.INFERINT_O9_BASE;
  assert(path.isAbsolute(folder) && !fs.readdirSync(folder).length);
  process.env.INFERINT_DATA_DIR = path.join(folder, "data");
  app.setPath("userData", folder);
  app.getAppPath = () => path.resolve(__dirname, "..");
  app.disableHardwareAcceleration();
  const schemes = require("../src/native/protocols.cjs");
  schemes.registerAppSchemes(require("electron").protocol);
  schemes.registerAppSchemes = () => {};
  const adapter = require("../src/platform.cjs").PlatformAdapter.prototype,
    listen = adapter.listeningEndpoints;
  adapter.listeningEndpoints = async function () {
    return (await listen.call(this)).filter(
      (e) =>
        base && route !== "remote" && e.port === Number(new URL(base).port),
    );
  };
  const core = require("../src/core.cjs"),
    inspect = core.inspect;
  core.inspect = async (url, ...args) => {
    if (core.normalizeBase(url) !== base)
      throw Error("Outside rehearsal endpoint");
    return inspect(url, ...args);
  };
  const actions = [];
  await app.whenReady();
  const dialogs = [
    "Install local inference server",
    "Download GGUF model",
    "Run a managed model server",
  ];
  dialog.showMessageBox = async (_, options) => {
    assert.equal(route, "local");
    assert.equal(options.title, dialogs.shift());
    if (options.title === "Download GGUF model")
      assert(options.detail.includes(model));
    if (options.title === "Run a managed model server") {
      base =
        options.detail.match(/Save (http:\/\/127\.0\.0\.1:\d+)/)?.[1] ||
        process.env.INFERINT_O9_BASE;
      assert(options.detail.includes(model));
    }
    actions.push(options.buttons[1]);
    return { response: 1 };
  };
  app.once("browser-window-created", (_, win) => {
    win.webContents.setBackgroundThrottling(false);
    win.webContents.once("did-finish-load", async () => {
      const js = (s) => win.webContents.executeJavaScript(s);
      async function wait(expr, limit = 60000) {
        const deadline = Date.now() + limit;
        do {
          if (await js(expr)) return;
          await delay(100);
        } while (Date.now() < deadline);
        throw Error(
          "Timed out: " +
            expr +
            " — " +
            (await js(
              "document.querySelector('#runner-setup-dialog [role=status]')?.textContent||$('notice').textContent||$('discovery-state').textContent",
            )),
        );
      }
      async function click(selector) {
        const el = "document.querySelector(" + JSON.stringify(selector) + ")";
        await wait(
          el +
            "?.getClientRects().length && !" +
            el +
            ".matches(':disabled') && !" +
            el +
            ".closest('[inert]')",
        );
        actions.push(selector);
        await js(el + ".scrollIntoView({block:'center'});" + el + ".click()");
      }
      try {
        await wait(
          "document.body.dataset.onboarding==='true' && !!state?.environment",
        );
        const start = performance.now();
        await click("#setup-" + route);
        if (route === "local") {
          await click("#setup-install");
          await wait("$('setup-model')?.options.length===3", 180000);
          await js(
            "$('setup-model').value='qwen3-06b';$('setup-model').dispatchEvent(new Event('change'))",
          );
          actions.push("Select Qwen3 0.6B");
          assert(await js("!$('profile-advanced').open"));
          await click("#setup-model-review");
          await wait(
            "document.querySelector('#runner-setup-dialog [role=status]')?.textContent.includes('Downloaded verified model')",
            240000,
          );
          await click("#profile-form button.primary");
          await wait(
            "document.querySelector('#runner-setup-dialog [role=status]')?.textContent.includes('Launch profile saved')",
          );
          await click("#profile-list .profile-actions button:first-child");
          await wait(
            "$('discovery-state').textContent.includes('Test reply from')",
            190000,
          );
          assert.equal(dialogs.length, 0);
        }
        if (route === "remote") {
          await js(
            "$('setup-address').value=" +
              JSON.stringify(base) +
              ";$('setup-key').value=" +
              JSON.stringify(process.env.INFERINT_O9_KEY),
          );
          await click("#setup-remote-page button.primary");
        } else await click("#discovery-results article button.primary");
        await wait(
          "document.body.dataset.onboarding==='false' && $('model').value && !$('send').disabled",
        );
        assert.equal(await js("connection().base"), base);
        await js(
          "$('input').value='What is two plus two? Please answer briefly.';$('input').dispatchEvent(new Event('input'))",
        );
        await click("#send");
        await wait(
          "chat()?.messages.at(-1)?.role==='assistant' && !working && chat().messages.at(-1).status==='complete' && chat().messages.at(-1).content.trim().length>0 && document.querySelector('#messages .message.assistant')?.innerText.trim().length>0",
        );
        const elapsedMs = Math.round(performance.now() - start);
        const answer = await js("chat().messages.at(-1).content.trim()");
        assert(answer.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, "").trim());
        fs.writeFileSync(
          path.join(folder, "result.json"),
          JSON.stringify({
            route,
            elapsedMs,
            buttonActivations: actions.filter((a) => !a.startsWith("Select "))
              .length,
            actions,
            answer,
            automated: true,
          }),
        );
        await delay(750);
        win.close();
      } catch (e) {
        console.error(route, e.message);
        app.quit();
      }
    });
  });
  process.argv.push("--web-ui-test");
  require("../src/main.cjs");
}
(process.versions.electron ? desktop() : parent()).catch((error) => {
  console.error(error);
  if (process.versions.electron) require("electron").app.quit();
  process.exitCode = 1;
});
