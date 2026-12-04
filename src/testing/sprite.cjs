"use strict";
// Source-app acceptance with real Electron decoding/canvas/IPC and a local HTTP
// generator fixture. It deliberately does not claim model-generated image quality.
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict");
async function run({ app, win, store, dialog, sprite, renderErrors }) {
  if (
    app.isPackaged ||
    !process.env.INFERINT_SPRITE_TEST_DIR ||
    path.resolve(process.env.INFERINT_SPRITE_TEST_DIR) !==
      path.resolve(store.root) ||
    !fs.existsSync(path.join(store.root, ".sprite-test"))
  )
    throw Error("Use a marked disposable source-app sprite test profile");
  win.webContents.setBackgroundThrottling(false);
  const kit = require("../../test/fixtures/sprite-kit.cjs"),
    M = require("../sprite/manifest.cjs"),
    root = store.root,
    restart = process.argv.includes("--sprite-test-restart"),
    result = {
      passed: false,
      version: app.getVersion(),
      sourceApp: true,
      restart,
      generatorFixtureOnly: true,
      realGenerationQualityVerified: false,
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
    console.log("Sprite check: " + label);
    for (let i = 0; i < 600; i++) {
      if (await fn()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw Error("Sprite fixture timed out: " + label);
  };
  let server;
  const originalOpen = dialog.showOpenDialog,
    originalMessage = dialog.showMessageBox;
  try {
    await wait(
      () => js("!!window.InferintSprite&& !discoveryBusy"),
      "renderer readiness",
    );
    await call("advanced-mode", true);
    if (restart) {
      await wait(
        () => js('document.body.dataset.onboarding!=="true"'),
        "restored chat layout",
      );
      const before = JSON.parse(
        fs.readFileSync(path.join(root, "sprite-acceptance.json")),
      );
      assert.ok(before.passed);
      assert.equal(sprite.service.status().settings.activeId, before.activeId);
      assert.equal(sprite.service.status().settings.enabled, true);
      await wait(
        () => js("window.InferintSprite.status().sheetLoaded"),
        "restored avatar",
      );
      result.activeId = before.activeId;
      assert.equal(sprite.service.config.windowWidth, 512);
      assert.equal(sprite.service.config.windowHeight, 580);
      assert.equal(sprite.service.config.upscaling, "smooth");
      if (before.windowModeAtExit) {
        assert.equal(sprite.service.config.position, "window");
        await wait(
          () => !!sprite.display.window()?.isVisible(),
          "restored separate window",
        );
      }
      result.restored = true;
      result.passed = true;
      return;
    }
    assert.equal(sprite.service.status().settings.enabled, false);
    assert.equal(await js("window.InferintSprite.status().animating"), false);
    fs.writeFileSync(path.join(root, "sheet.png"), kit.png());
    fs.writeFileSync(
      path.join(root, "manifest.json"),
      JSON.stringify(M.target()),
    );
    fs.writeFileSync(path.join(root, "reference.png"), kit.png(128, 64));
    server = http.createServer(async (req, res) => {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const b = Buffer.concat(chunks);
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/v1/models")
        return res.end('{"data":[{"id":"sprite-fixture-model"}]}');
      if (req.url === "/system_stats")
        return res.end('{"devices":[{"type":"cpu","vram_free":0}]}');
      if (req.url === "/upload/image") {
        const name = /filename="([^"]+)"/.exec(b.toString())[1];
        return res.end(
          JSON.stringify({
            name,
            subfolder: "inferint-sprites",
            type: "input",
          }),
        );
      }
      if (req.url === "/prompt")
        return res.end('{"prompt_id":"sprite-fixture-job"}');
      if (req.url === "/history/sprite-fixture-job")
        return res.end(
          JSON.stringify({
            "sprite-fixture-job": {
              status: { completed: true, status_str: "success" },
              outputs: {
                9: {
                  images: [
                    {
                      filename: "sheet.png",
                      subfolder: "inferint-sprites",
                      type: "output",
                    },
                  ],
                },
              },
            },
          }),
        );
      if (req.url.startsWith("/view?")) {
        res.setHeader("Content-Type", "image/png");
        return res.end(kit.png());
      }
      res.statusCode = 404;
      res.end("{}");
    });
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    const found = await call("discover", { port: server.address().port });
    const intended = found.candidates.find(
      (c) => c.endpoint.base === "http://127.0.0.1:" + server.address().port,
    );
    assert.ok(intended, "Exact local generator fixture is discovered");
    await js(
      "showDiscoveryResults(" +
        JSON.stringify({ ...found, candidates: [intended] }) +
        ');document.querySelector("#discovery-results button").click()',
    );
    await wait(
      () => js('document.body.dataset.onboarding!=="true"'),
      "approved chat layout",
    );
    fs.writeFileSync(
      path.join(root, "generator.json"),
      JSON.stringify(kit.profile("http://127.0.0.1:" + server.address().port)),
    );
    dialog.showOpenDialog = async (_w, o) => ({
      canceled: false,
      filePaths: [
        path.join(
          root,
          o.title.includes("reference image")
            ? "reference.png"
            : o.title.includes("workflow profile")
              ? "generator.json"
              : "manifest.json",
        ),
      ],
    });
    dialog.showMessageBox = async () => ({ response: 1 });
    const click = (text) =>
      js(
        '[...document.querySelectorAll("button")].find(b=>b.textContent===' +
          JSON.stringify(text) +
          ").click()",
      );
    const initialAvatars = sprite.service.status().avatars.length;
    await click("Avatar");
    await click("Import sprite sheet…");
    await wait(
      () => sprite.service.status().avatars.length === initialAvatars + 1,
      "native import",
    );
    assert.equal(await js("window.InferintSprite.status().enabled"), false);
    await js(
      'document.querySelector(".sprite-options input[type=checkbox]").click()',
    );
    await wait(
      () => js("window.InferintSprite.status().sheetLoaded"),
      "decoded canvas",
    );
    await wait(
      () =>
        js(
          'document.querySelector(".sprite-ambient").dataset.sequence==="idle"',
        ),
      "idle playback",
    );
    assert.equal(
      await js(
        'getComputedStyle(document.querySelector(".sprite-ambient")).pointerEvents',
      ),
      "none",
    );
    assert.equal(
      await js(
        'document.querySelector(".sprite-ambient canvas").getContext("2d").getImageData(0,0,1,1).data[3]>0',
      ),
      true,
    );
    // Real native pickers/IPC plus aspect-preserving layout in all three modes.
    await click("View sprite-sheet JSON requirements");
    await wait(
      () =>
        js(
          '[...document.querySelectorAll("dialog[open] pre")].some(p=>p.textContent.includes("inferint.sprite-sheet/1"))',
        ),
      "published JSON example",
    );
    await click("Close format");
    await click("Choose reference image…");
    await wait(
      () => sprite.service.status().reference?.ready,
      "reference chosen",
    );
    await click("Use reference as static avatar");
    await wait(
      () =>
        js(
          "window.InferintSprite.status().sheetLoaded&&!window.InferintSprite.status().animating",
        ),
      "static picture without timer",
    );
    await call("sprite-settings", { position: "prompt", opacity: 0.9 });
    await wait(
      () =>
        js(
          'document.querySelector(".sprite-with-prompt > .sprite-ambient")!==null',
        ),
      "prompt frame",
    );
    assert.equal(
      await js(
        'getComputedStyle(document.querySelector(".sprite-ambient canvas")).objectFit',
      ),
      "contain",
    );
    await call("sprite-settings", { position: "background" });
    await wait(
      () =>
        js(
          'document.querySelector(".sprite-with-background > .sprite-ambient")!==null',
        ),
      "conversation background",
    );
    assert.ok(
      await js(
        'Number(getComputedStyle(document.querySelector(".sprite-ambient")).opacity)<=.2',
      ),
    );
    assert.ok(
      await js(
        '(()=>{const a=document.querySelector(".sprite-message-stage").getBoundingClientRect(),b=document.querySelector(".sprite-message-stage>.sprite-ambient").getBoundingClientRect();return Math.abs(a.width-b.width)<2&&Math.abs(a.height-b.height)<2})()',
      ),
    );
    await call("sprite-settings", { position: "window", upscaling: "smooth" });
    await wait(
      () => !!sprite.display.window()?.isVisible(),
      "detached avatar window",
    );
    const detached = sprite.display.window();
    await wait(
      () =>
        detached.webContents.executeJavaScript(
          'document.querySelector("canvas").width===128&&document.querySelector("canvas").height===64',
        ),
      "detached static decoding",
    );
    assert.equal(
      await detached.webContents.executeJavaScript("typeof window.inferint"),
      "undefined",
      "Detached display has no harness bridge",
    );
    assert.equal(
      await detached.webContents.executeJavaScript(
        'getComputedStyle(document.querySelector("canvas")).objectFit',
      ),
      "contain",
    );
    assert.equal(
      await detached.webContents.executeJavaScript(
        'getComputedStyle(document.querySelector("canvas")).imageRendering',
      ),
      "auto",
    );
    detached.setSize(512, 580);
    await wait(
      () =>
        sprite.service.config.windowWidth === 512 &&
        sprite.service.config.windowHeight === 580,
      "persisted window resizing",
    );
    fs.writeFileSync(
      path.join(root, "sprite-window.png"),
      (await detached.webContents.capturePage()).toPNG(),
    );
    detached.close();
    await wait(
      () => sprite.service.config.position === "prompt",
      "closing window returns avatar beside prompt",
    );
    await call("sprite-settings", {
      activeId: sprite.service
        .status()
        .avatars.find((a) => a.presentation !== "static").id,
    });
    await wait(
      () => js("window.InferintSprite.status().animating"),
      "animated sheet after static picture",
    );
    result.displayLayouts = ["prompt", "window", "background"];
    result.staticNoTimer = true;
    result.windowResizePersisted = true;
    result.windowBridgeIsolated = true;
    result.publishedJson = true;
    const connection = store.state.connections.find(
      (c) => c.base === "http://127.0.0.1:" + server.address().port,
    );
    const signalChat = await call("new-chat", {
      connectionId: connection.id,
      model: "sprite-fixture-model",
    });
    await js(
      "(async()=>{chatId=" +
        JSON.stringify(signalChat) +
        ';state=await window.inferint.call("bootstrap");render()})()',
    );
    const message = {
      id: "sprite-signal-fixture",
      role: "assistant",
      status: "writing",
      content: "Fixture [[sprite:blink]]",
    };
    store.state.chats.find((c) => c.id === signalChat).messages.push(message);
    store.save();
    await js(
      '(async()=>{state=await window.inferint.call("bootstrap");render()})()',
    );
    message.status = "complete";
    store.save();
    await js(
      '(async()=>{state=await window.inferint.call("bootstrap");render()})()',
    );
    assert.equal(await js("window.InferintSprite.status().sequence"), "blink");
    result.modelSignals = true;
    for (const name of M.REQUIRED) {
      await js(
        "window.InferintSprite.stop();window.InferintSprite.play_sequence(" +
          JSON.stringify(name) +
          ")",
      );
      assert.equal(await js("window.InferintSprite.status().sequence"), name);
    }
    await js('document.getElementById("view-chat").hidden=true');
    await wait(
      () => js("!window.InferintSprite.status().animating"),
      "hidden timer stopped",
    );
    await js('document.getElementById("view-chat").hidden=false');
    await wait(
      () => js("window.InferintSprite.status().animating"),
      "visible timer resumed",
    );
    await js(
      'window.InferintSprite.stop();window.dispatchEvent(new CustomEvent("inferint-playback",{detail:{scope:"voice",active:true}}))',
    );
    assert.equal(await js("window.InferintSprite.status().sequence"), "talk");
    await js(
      'window.dispatchEvent(new CustomEvent("inferint-playback",{detail:{scope:"voice",active:false}}))',
    );
    assert.equal(await js("window.InferintSprite.status().sequence"), "idle");
    await click("Import advanced ComfyUI workflow…");
    await wait(
      () => !!sprite.service.status().generator,
      "local generator configuration",
    );
    await click("Choose references and create…");
    await wait(
      () =>
        sprite.service.status().avatars.length === initialAvatars + 3 &&
        !sprite.service.status().job,
      "local protocol generation",
    );
    result.activeId = sprite.service.status().settings.activeId;
    await js(
      'document.querySelector(".sprite-options input[type=checkbox]").click()',
    );
    await wait(
      () =>
        js(
          "!window.InferintSprite.status().sheetLoaded&&!window.InferintSprite.status().animating",
        ),
      "disabled display released",
    );
    await js(
      'document.querySelector(".sprite-options input[type=checkbox]").click()',
    );
    await wait(
      () => js("window.InferintSprite.status().sheetLoaded"),
      "reenabled avatar",
    );
    await js('document.querySelector(".sprite-options").close()');
    await wait(
      () => js('document.body.dataset.onboarding==="false"'),
      "chat remains visible",
    );
    await js(
      "new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))",
    );
    fs.writeFileSync(
      path.join(root, "sprite-chat.png"),
      (await win.webContents.capturePage()).toPNG(),
    );
    assert.equal(renderErrors.length, 0);
    result.actualPngDecode = true;
    result.canvasDraw = true;
    result.allSequences = true;
    result.hiddenAndDisabledNoTimer = true;
    result.audioHint = true;
    result.localWorkflowProtocol = true;
    await call("sprite-settings", { position: "window" });
    await wait(
      () => !!sprite.display.window()?.isVisible(),
      "separate window saved at exit",
    );
    await js('document.getElementById("view-chat").hidden=true');
    await wait(
      () => js("!window.InferintSprite.status().animating"),
      "main player suspended while detached display remains available",
    );
    await js('window.InferintSprite.play_sequence("thinking")');
    await wait(
      () =>
        sprite.display
          .window()
          .webContents.executeJavaScript(
            'document.querySelector("canvas").dataset.sequence==="thinking"',
          ),
      "detached state while chat is hidden",
    );
    await js(
      'window.InferintSprite.stop();document.getElementById("view-chat").hidden=false',
    );
    result.detachedStateWhileChatHidden = true;
    result.windowModeAtExit = true;
    result.passed = true;
  } catch (e) {
    console.error(
      "Avatar diagnostics",
      sprite.status(),
      sprite.display?.window()?.webContents.getURL(),
    );
    result.error = e.stack;
    throw e;
  } finally {
    server?.closeAllConnections();
    server?.close();
    dialog.showOpenDialog = originalOpen;
    dialog.showMessageBox = originalMessage;
    fs.writeFileSync(
      path.join(
        root,
        restart ? "sprite-restart.json" : "sprite-acceptance.json",
      ),
      JSON.stringify(result, null, 2),
    );
  }
}
module.exports = { run };
