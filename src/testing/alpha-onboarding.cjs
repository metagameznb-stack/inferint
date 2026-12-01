"use strict";
// Fixed packaged acceptance, explicit disposable profile, real bounded CPU runner.
// Native selections/confirmations are simulated; UI, IPC, process and inference are real.
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict");
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
async function run({ app, win, store, dialog, renderErrors }) {
  const root = path.resolve(store.root),
    fixture = path.resolve(process.env.INFERINT_ALPHA_FIXTURES || "."),
    command = path.join(fixture, "runtime", "llama-server.exe"),
    modelFile = path.join(fixture, "model.gguf"),
    phase = Number(process.env.INFERINT_ALPHA_PHASE || 1),
    port = Number(process.env.INFERINT_ALPHA_PORT || 19291);
  if (
    !app.isPackaged ||
    !process.argv.includes("--inferint-alpha") ||
    path.resolve(process.env.INFERINT_PACKAGE_TEST_DIR || ".") !== root ||
    !fs.existsSync(path.join(root, ".alpha-test")) ||
    ![1, 2].includes(phase) ||
    !Number.isInteger(port) ||
    port < 1024 ||
    port > 65535 ||
    !fs.statSync(command).isFile() ||
    !fs.statSync(modelFile).isFile()
  )
    throw Error("Use the marked isolated alpha validation environment");
  const result = {
      passed: false,
      version: app.getVersion(),
      packaged: true,
      phase,
      model: path.basename(modelFile),
      appArchiveSha256: require("node:crypto")
        .createHash("sha256")
        .update(
          require("original-fs").readFileSync(
            path.join(process.resourcesPath, "app.asar"),
          ),
        )
        .digest("hex"),
      compute: "CPU",
      nativeDialogsSimulated: true,
      noDeveloperPath: !process.env.PATH.toLowerCase().includes("nodejs"),
      physicalMachineQualified: false,
    },
    js = (s) => win.webContents.executeJavaScript(s, true),
    call = (n, p) =>
      js(
        "window.inferint.call(" +
          JSON.stringify(n) +
          "," +
          JSON.stringify(p) +
          ")",
      );
  const wait = async (fn, label) => {
    console.log("Alpha check: " + label);
    for (let i = 0; i < 1200; i++) {
      if (await fn()) return;
      await pause(100);
    }
    throw Error("Alpha validation timed out: " + label);
  };
  const oldOpen = dialog.showOpenDialog,
    oldMessage = dialog.showMessageBox;
  let choose = command,
    answer = 0,
    profileId,
    occupied,
    auth;
  dialog.showOpenDialog = async (_w, options) => ({
    canceled: false,
    filePaths: [options.title.includes("GGUF") ? modelFile : choose],
  });
  dialog.showMessageBox = async () => ({ response: answer });
  win.webContents.setBackgroundThrottling(false);
  try {
    await wait(() => js("!discoveryBusy"), "initial automatic scan");
    if (phase === 1) {
      assert.equal(store.state.chats.length, 0);
      assert.equal(store.state.profiles.length, 0);
      // A protected local API must reject missing credentials, then accept the supplied key.
      auth = http.createServer((req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/v1/models") {
          if (req.headers.authorization !== "Bearer alpha-fixture-key") {
            res.statusCode = 401;
            return res.end("{}");
          }
          return res.end('{"data":[{"id":"alpha-auth-fixture"}]}');
        }
        res.statusCode = 404;
        res.end("{}");
      });
      await new Promise((r) => auth.listen(0, "127.0.0.1", r));
      const authBase = "http://127.0.0.1:" + auth.address().port;
      await assert.rejects(
        call("connect", {
          base: authBase,
          key: "wrong",
          protocol: "openai",
          compatibilityMode: "known",
        }),
        /401|Unauthorized/,
      );
      await call("connect", {
        base: authBase,
        key: "alpha-fixture-key",
        protocol: "openai",
        compatibilityMode: "known",
      });
      assert.ok(store.state.connections.some((c) => c.base === authBase));
      auth.closeAllConnections();
      await new Promise((r) => auth.close(r));
      auth = null;
      result.authentication = true;
      await js("discoverEnvironment(" + port + ")");
      assert.match(
        await js("document.getElementById('discovery-state').textContent"),
        /No running inference server/,
      );
      result.noServerFallback = true;
      choose = path.join(fixture, "missing-server.exe");
      await js("setupRunner()");
      await wait(
        () => js("!!document.querySelector('#runner-setup-dialog[open]')"),
        "missing executable dialog",
      );
      await js("document.getElementById('profile-form').requestSubmit()");
      await wait(
        () =>
          js(
            "document.querySelector('#runner-setup-dialog [role=status]').textContent.includes('existing trusted')",
          ),
        "missing executable error",
      );
      assert.equal(store.state.profiles.length, 0);
      await js("document.getElementById('runner-setup-dialog').close()");
      await wait(
        () => js("!document.getElementById('runner-setup-dialog')"),
        "closed missing-executable dialog",
      );
      result.missingExecutableRejected = true;
      choose = command;
      await js("setupRunner()");
      await wait(
        () => js("!!document.querySelector('#runner-setup-dialog[open]')"),
        "runner setup",
      );
      await js(
        "[...document.querySelectorAll('#runner-setup-dialog button')].find(b=>b.textContent==='Choose GGUF model…').click()",
      );
      await wait(
        () =>
          js(
            "document.getElementById('profile-args').value.includes('model.gguf')",
          ),
        "GGUF selection",
      );
      const args = [
        "--model",
        modelFile,
        "--alias",
        "alpha-test",
        "--host",
        "127.0.0.1",
        "--port",
        String(port),
        "--ctx-size",
        "2048",
        "--parallel",
        "1",
        "--threads",
        "4",
        "--threads-batch",
        "4",
        "--n-gpu-layers",
        "0",
        "--batch-size",
        "128",
        "--ubatch-size",
        "128",
        "--reasoning",
        "off",
      ];
      await js(
        "document.getElementById('profile-name').value='Alpha CPU test';document.getElementById('profile-base').value=" +
          JSON.stringify("http://127.0.0.1:" + port) +
          ";document.getElementById('profile-args').value=" +
          JSON.stringify(JSON.stringify(args)) +
          ";document.getElementById('profile-recover').checked=false;document.getElementById('profile-form').requestSubmit()",
      );
      await wait(() => store.state.profiles.length === 1, "profile save");
      await wait(
        () =>
          js(
            "[...document.querySelectorAll('#runner-setup-dialog #profile-list button')].some(b=>b.textContent==='Start')",
          ),
        "saved profile rendering",
      );
      profileId = store.state.profiles[0].id;
      const clickStart = () =>
        js(
          "[...document.querySelectorAll('#runner-setup-dialog #profile-list button')].find(b=>b.textContent==='Start').click()",
        );
      await clickStart();
      await wait(
        () =>
          js(
            "document.querySelector('#runner-setup-dialog [role=status]').textContent.includes('cancelled')",
          ),
        "cancel Start",
      );
      result.cancelledStart = true;
      occupied = http.createServer((_q, r) => r.end("occupied"));
      await new Promise((r) => occupied.listen(port, "127.0.0.1", r));
      answer = 1;
      await clickStart();
      await wait(
        () =>
          js(
            "document.querySelector('#runner-setup-dialog [role=status]').textContent.includes('occupied')",
          ),
        "occupied endpoint error",
      );
      assert.equal(
        await fetch("http://127.0.0.1:" + port).then((r) => r.text()),
        "occupied",
      );
      occupied.closeAllConnections();
      await new Promise((r) => occupied.close(r));
      occupied = null;
      result.occupiedPortPreserved = true;
      await clickStart();
      await wait(
        () => js("!document.getElementById('runner-setup-dialog')"),
        "managed start",
      );
    } else {
      const previous = JSON.parse(
        fs.readFileSync(path.join(root, "alpha-onboarding-1.json")),
      );
      assert.ok(previous.passed);
      profileId = store.state.profiles.find(
        (p) => p.name === "Alpha CPU test",
      )?.id;
      assert.ok(profileId);
      assert.ok(
        store.state.chats.some(
          (c) =>
            c.id === previous.chatId &&
            c.messages.some(
              (m) => m.id === previous.replyId && m.status === "complete",
            ),
        ),
      );
      result.savedReplyRetained = true;
      answer = 1;
      await call("runner", { id: profileId, action: "start" });
    }
    const base = "http://127.0.0.1:" + port;
    await wait(async () => {
      try {
        return (await fetch(base + "/health")).ok;
      } catch {
        return false;
      }
    }, "real CPU engine readiness");
    await wait(() => js("!discoveryBusy"), "prior scan completion");
    const found = await call("discover", { port });
    assert.equal(found.candidates.length, 1);
    await call("approve-environment", found.candidates[0].id);
    const state = await call("bootstrap"),
      connection = state.connections.find((c) => c.base === base);
    assert.equal(connection.kind, "llama.cpp");
    result.nativeDiscovery = true;
    await call("control-enable", { base, model: "alpha-test" });
    const plan = await call("control-preview", {
      base,
      model: "alpha-test",
      patch: { max_tokens: 64, temperature: 0 },
    });
    await call("control-apply", plan.token);
    const chatId =
      phase === 1
        ? await call("new-chat", {
            connectionId: connection.id,
            model: "alpha-test",
          })
        : JSON.parse(
            fs.readFileSync(path.join(root, "alpha-onboarding-1.json")),
          ).chatId;
    const priorReplies = new Set(
      store.state.chats.find((c) => c.id === chatId).messages.map((m) => m.id),
    );
    await call("send", {
      id: chatId,
      mode: "chat",
      text:
        phase === 1
          ? "Reply with exactly ALPHA_OK."
          : "Reply with exactly RESTART_OK.",
    });
    await wait(async () => {
      const c = store.state.chats.find((c) => c.id === chatId);
      return (
        c.messages.at(-1)?.role === "assistant" &&
        c.messages.at(-1)?.status === "complete" &&
        !priorReplies.has(c.messages.at(-1).id) &&
        !(await call("bootstrap")).busyChatIds.includes(chatId)
      );
    }, "real answer");
    const chat = store.state.chats.find((c) => c.id === chatId);
    assert.ok(chat.messages.at(-1).content.trim());
    result.chatId = chatId;
    result.replyId = chat.messages.at(-1).id;
    result.realInference = true;
    if (phase === 2) result.newReplyAfterRestart = true;
    result.answer = chat.messages.at(-1).content.slice(0, 200);
    await call("runner", { id: profileId, action: "stop" });
    profileId = null;
    assert.equal(renderErrors.length, 0);
    result.passed = true;
  } catch (e) {
    result.error = e.stack;
    throw e;
  } finally {
    if (profileId)
      await call("runner", { id: profileId, action: "stop" }).catch(() => {});
    for (const server of [occupied, auth]) {
      server?.closeAllConnections();
      server?.close();
    }
    dialog.showOpenDialog = oldOpen;
    dialog.showMessageBox = oldMessage;
    fs.writeFileSync(
      path.join(root, "alpha-onboarding-" + phase + ".json"),
      JSON.stringify(result, null, 2),
    );
  }
}
module.exports = { run };
