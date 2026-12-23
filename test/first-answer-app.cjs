"use strict";
const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: delay } = require("node:timers/promises");
const {
  startInferenceServer,
  answer,
  models,
} = require("./fixtures/inference-server.cjs");
const r02=process.env.INFERINT_R02_DESKTOP==="1";
const prompts = [
  "Repeat this word exactly, without punctuation: ORANGE",
  "Compose a long original poem about a sailboat in the moonlight. Use twenty verses.",
  "Repeat this word exactly, without punctuation: PURPLE",
];
if((r02||process.env.INFERINT_R01_DESKTOP==="1") && process.env.INFERINT_O2_LIVE==="yes"){
  prompts[0]="Output only the single word ORANGE. /no_think";
  prompts[2]="Output only the single word PURPLE. /no_think";
}
// Opt-in GPU acceptance. Only the model response is scripted.
const imageRoot = process.env.INFERINT_TEST_IMAGE_ROOT;
if (imageRoot) prompts.push("Generate a sprite sheet in ink");
const manual = process.env.INFERINT_TEST_MANUAL_API === "1";
const remote = process.argv[2] === "--https" || !!process.env.INFERINT_O8_CERT;
function certificate(root, name) {
  const cert = path.join(root, name + ".crt"),
    key = path.join(root, name + ".key");
  require("node:child_process").execFileSync(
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
      "/CN=" + name,
      "-addext",
      "subjectAltName=IP:127.0.0.1",
      "-keyout",
      key,
      "-out",
      cert,
    ],
    { stdio: "ignore" },
  );
  return { cert: fs.readFileSync(cert), key: fs.readFileSync(key) };
}
function checkOutput(root, output, keys) {
  const check = (buf) => {
    for (const key of keys)
      if (buf.includes(key) || buf.includes(Buffer.from(key, "utf16le")))
        throw Error("Credential appeared in test output or stored files");
  };
  check(Buffer.from(output));
  for (const item of fs.readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (item.isFile())
      check(fs.readFileSync(path.join(item.parentPath, item.name)));
  }
}
async function run() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "inferint-o2-"));
  const live = remote ? null : process.argv[2];
  const key = require("node:crypto").randomUUID(),
    wrong = require("node:crypto").randomUUID();
  let bad;
  let fixture;
  try {
    if (imageRoot) {
      assert(!live && !remote);
      for (const file of ["sprite-generator/klein-q4-0915ceb", "sprite-display/generator.json",
        "sprite-display/reference.json", "sprite-display/reference.png"]) {
        fs.cpSync(path.join(imageRoot, file), path.join(root, "data", file), { recursive: true });
      }
    }
    if (live) assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(live));
    else {
      if (remote)
        bad = await startInferenceServer({
          tls: certificate(root, "untrusted"),
          key,
        });
      fixture = await startInferenceServer(
        remote
          ? {
              tls: certificate(root, "trusted"),
              key,
              anthropic: manual,
              omitList: manual,
            }
          : { requestSprite: !!imageRoot },
      );
      fixture.next();
      fixture.next({ mode: "stall" });
    }
    for (const phase of ["chat", "reopen"]) {
      const args =
        process.platform === "linux" && process.env.WAYLAND_DISPLAY
          ? ["--ozone-platform=wayland", "--password-store=gnome-libsecret"]
          : [];
      const child = spawn(require("electron"), [...args, __filename], {
        stdio: remote ? ["ignore", "pipe", "pipe"] : "inherit",
        env: {
          ...process.env,
          ...(remote
            ? {
                NODE_EXTRA_CA_CERTS: path.join(root, "trusted.crt"),
                INFERINT_O8_CERT: path.join(root, "trusted.crt"),
                INFERINT_O8_BAD: bad.base,
                INFERINT_O8_KEY: key,
                INFERINT_O8_REJECTED: wrong,
              }
            : {}),
          INFERINT_O2_ROOT: root,
          INFERINT_O2_BASE: live || fixture.base,
          INFERINT_O2_PHASE: phase,
          INFERINT_O2_LIVE: live ? "yes" : "no",
        },
        timeout: imageRoot ? 420000 : 145000,
      });
      let output = "";
      if (remote)
        for (const stream of [child.stdout, child.stderr])
          stream.on("data", (buf) => {
            output += buf;
          });
      const [code] = await once(child, "close");
      if (remote) {
        checkOutput(root, output, [key, wrong]);
        if (code !== 0) console.error(fixture.requests, output);
      }
      assert.equal(code, 0, phase);
      assert(fs.existsSync(path.join(root, phase + ".json")));
    }
    if (fixture) {
      if (remote) {
        assert.equal(bad.requests.length, 0);
        assert(fixture.requests.some((r) => !r.authorized));
        assert(
          fixture.requests.some((r) => r.authorized && r.method === "GET"),
        );
        assert(
          fixture.requests
            .filter((r) => r.method === "POST")
            .every((r) => r.authorized),
        );
      }
      const calls = fixture.requests.filter((r) => r.method === "POST");
      assert.equal(calls.length, imageRoot ? 5 : 3);
      if (imageRoot) assert.equal(calls[3].spriteOffered, true);
      assert(calls.every((r) => r.stream && r.model === models[1]));
      assert.equal(calls[1].closedEarly, true);
    }
    console.log(
      manual
        ? "B2 manual Messages protocol without listing PASS"
        : remote
          ? "O8 authenticated HTTPS PASS"
          : "O2 PASS",
      live ? (r02?"Ollama":"llama.cpp") : "G3 fixture",
      "stream, stop, send again, relaunch",
    );
  } finally {
    await bad?.close();
    await fixture?.close();
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  }
}
if (!process.versions.electron) {
  run().catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
  return;
}
if (remote)
  require("node:tls").setDefaultCACertificates([
    fs.readFileSync(process.env.INFERINT_O8_CERT, "utf8"),
  ]);
const { app } = require("electron");
const {
  INFERINT_O2_ROOT: root,
  INFERINT_O2_BASE: base,
  INFERINT_O2_PHASE: phase,
} = process.env;
const live = process.env.INFERINT_O2_LIVE === "yes";
if(r02&&live){
  require("electron").dialog.showMessageBox=async (_,options)=>{
    assert.equal(options.title,"Enable scoped runner controls");
    assert.equal(options.defaultId,0);
    assert(options.detail.includes(base));
    return {response:1};
  };
}
assert(root && path.isAbsolute(root) && ["chat", "reopen"].includes(phase));
process.env.INFERINT_DATA_DIR = path.join(root, "data");
app.setPath("userData", root);
app.getAppPath = () => path.resolve(__dirname, "..");
app.disableHardwareAcceleration();
const schemes = require("../src/native/protocols.cjs");
schemes.registerAppSchemes(require("electron").protocol);
schemes.registerAppSchemes = () => {};
const core = require("../src/core.cjs"),
  inspect = core.inspect;
core.inspect = async (url, ...args) => {
  if (
    url !== base &&
    !(remote && [base + "/v1", process.env.INFERINT_O8_BAD].includes(url))
  )
    throw Error("Outside test endpoint");
  return inspect(url, ...args);
};
require("../src/platform.cjs").PlatformAdapter.prototype.listeningEndpoints =
  async () => [{ host: "127.0.0.1", port: Number(new URL(base).port) }];
const verifyHandoff = imageRoot && phase === "chat" && process.env.INFERINT_TEST_HANDOFF === "1"
  ? require("./fixtures/chat-handoff.cjs")(base, models[1]) : null;
function fail(e) {
  console.error(e);
  app.exit(1);
}
process.on("unhandledRejection", fail);
process.on("uncaughtException", fail);
setTimeout(() => fail(Error("O2 timed out")), imageRoot ? 410000 : 135000).unref();
app
  .whenReady()
  .then(() => {
    app.once("browser-window-created", (_, win) => {
      win.webContents.setBackgroundThrottling(false);
      win.webContents.once("did-finish-load", async () => {
        const js = async (s) => {
          try {return await win.webContents.executeJavaScript(s);}
          catch(e){if(process.env.INFERINT_R01_DESKTOP==="1" && live)console.error("Live desktop step failed",s.slice(0,130));throw e;}
        };
        const snapshot = () =>
          js(
            "({id:chatId,model:chat()?.model,selected:$('model').value,total:state.chats.length,messages:chat()?.messages.map(({id,role,content,status,groundingDraft,tool_calls})=>({id,role,content,status,groundingDraft:!!groundingDraft,tool_calls:tool_calls?.length?[true]:[]}))})",
          );
        async function wait(expr) {
          for (let i = 0; i < (imageRoot ? 7800 : 1150); i++) {
            if (await js(expr)) return;
            await delay(45);
          }
          console.error(
            await js("chat()?.messages.at(-1)?.error"),
            await snapshot(),
            await js("document.body.innerText.slice(-450)"),
          );
          throw Error("Timed out: " + expr);
        }
        if (phase === "chat") {
          if (remote) {
            await js("$('setup-remote').click()");
            async function submit(address, key) {
              await js(
                "$('setup-address').value=" +
                  JSON.stringify(address) +
                  ";$('setup-key').value=" +
                  JSON.stringify(key) +
                  ";$('setup-remote-page').requestSubmit()",
              );
              await wait("!setupSaving");
              assert(await js("$('setup-key').value===''"));
              return js("$('discovery-state').textContent");
            }
            const env = process.env;
            const invalid = await submit(
              env.INFERINT_O8_BAD,
              env.INFERINT_O8_KEY,
            );
            assert.match(invalid, /Certificate verification failed/);
            assert.equal(
              await js("document.activeElement.id"),
              "setup-address",
            );
            const rejected = await submit(base, env.INFERINT_O8_REJECTED);
            assert.match(rejected, /rejected access/);
            assert.equal(await js("document.activeElement.id"), "setup-key");
            assert(
              await js(
                "window.inferint.call('bootstrap').then(s=>!s.connections.length&&!s.environment.approved)",
              ),
            );
            if (manual) {
              const missing = await submit(base, env.INFERINT_O8_KEY);
              assert.match(missing, /No model list/);
              assert(
                await js(
                  "$('setup-api-options').open && document.activeElement.id==='setup-model-hint'",
                ),
              );
              await js(
                "$('setup-protocol').value='anthropic';$('setup-model-hint').value=" +
                  JSON.stringify(models[1]),
              );
            }
            const result = await submit(base + "/v1", env.INFERINT_O8_KEY);
            assert(
              await js("document.body.dataset.onboarding==='false'"),
              result,
            );
          } else {
            await js("document.getElementById('setup-existing').click()");
            await wait(
              "!!document.querySelector('#discovery-results article button.primary:not(:disabled)')",
            );
            await js(
              "document.querySelector('#discovery-results article button.primary').click()",
            );
          }
          await wait(
            "document.body.dataset.onboarding==='false' && $('model').options.length",
          );
          const target = live
            ? r02 ? process.env.OLLAMA_TEST_MODEL : await js("$('model').options[0].value")
            : models[1];
          await js(
            "$('model').value=" +
              JSON.stringify(target) +
              ";$('model').dispatchEvent(new Event('change'))",
          );
          await wait(
            "!modelSwitching && $('model').value===" +
              JSON.stringify(target) +
              " && !$('send').disabled",
          );
          if (imageRoot) assert.match(await js("$('handoff-warning').innerText"), /unload/i);
          if(live&&r02)await require("./fixtures/ollama-desktop.cjs")({js,target});
          if (live && process.env.INFERINT_R01_DESKTOP==="1") {
            await js("setView('health')");
            await wait("!!document.querySelector('#runner-control-panel .model-report')");
            const report=await js("document.querySelector('.model-report').textContent");
            const limit=await js("connection().models.find(m=>m.id===$('model').value).metadata.n_ctx_train");
            assert(report.includes("Training context (model metadata) · "+limit));
            assert.match(report,/Active context per slot.*4096/);
            await js("[...$('runner-control-panel').querySelectorAll('button')].find(b=>b.textContent==='Tune requests').click()");
            await wait("!!document.querySelector('#runner-control-panel [data-setting-id=temperature] .setting-exact')");
            await js(`(()=>{
             const field=document.querySelector('#runner-control-panel [data-setting-id=temperature]');
             const input=field.querySelector('.setting-exact');
             if(input.disabled)field.querySelector('.widget-choose').click();
             input.value='0';input.dispatchEvent(new Event('input'));
             [...$('runner-control-panel').querySelectorAll('button')].find(b=>b.textContent==='Review selected changes').click();
            })()`);
            await wait("!!document.querySelector('#control-review button')");
            await js("document.querySelector('#control-review button').click()");
            await wait("state.runnerControls.some(v=>v.requestOnly&&v.overrides.temperature===0)");
            console.log("R01 verified model report and applied request-only temperature");
            await js("setView('chat')");
          }
          // Simulate the locked startup snapshot without touching the user's keyring.
          assert.equal(
            await js("state.secureStorage.restartRequired"),
            false,
            "Unlock protected storage before running O2",
          );
          await js(
            "state.secureStorage.restartRequired=true;renderProtectedStorage();$('input').value='pending draft';$('composer').requestSubmit()",
          );
          await wait("$('notice').textContent.includes('Retry and reopen')");
          assert.equal(await js("$('input').value"), "pending draft");
          assert.equal(
            await js(
              "window.inferint.call('bootstrap').then(s=>s.chats.length)",
            ),
            0,
          );
          await js(
            "state.secureStorage.restartRequired=false;renderProtectedStorage()",
          );
          if(r02&&live){
            await js("$('input').value='Write a short poem';$('input').dispatchEvent(new Event('input'))");
            await wait("!$('chat-budget').hidden && !$('chat-budget').textContent.includes('Checking chat budget')");
            const preview=await js("$('chat-budget').textContent");
            console.log("Ollama draft preview",preview);
            assert.match(preview,/Model BPE/);
          }
          for (const [i, text] of prompts.entries()) {
            await js(
              "$('input').value=" +
                JSON.stringify(text) +
                ";$('input').dispatchEvent(new Event('input'));$('composer').requestSubmit()",
            );
            const current =
              "chat()?.messages.filter(m=>m.role==='user').length===" +
              (i + 1) +
              " && chat().messages.at(-1)?.role==='assistant'";
            if (imageRoot && i === 3) {
              await wait("!$('image-job-status').hidden && $('image-job-status').textContent.includes('Generating 1/')");
              console.log("Chat progress",await js("$('image-job-status').textContent"));
            }
            if (i === 1) {
              await wait(
                current +
                  " && working && !$('stop').hidden && chat().messages.at(-1).content.length>0",
              );
              await js("$('stop').click()");
            }
            await wait(
              current +
                " && !working && chat().messages.at(-1).status===" +
                JSON.stringify(i === 1 ? "interrupted" : "complete"),
            );
          }
        } else
          await wait(
            "typeof state!=='undefined' && state?.chats?.length && chat()?.messages?.length && !$('send').disabled",
          );
        if(live && process.env.INFERINT_R01_DESKTOP==="1" && phase==="reopen")
          assert(await js("state.runnerControls.some(v=>v.requestOnly&&v.overrides.temperature===0)"));
        if (remote && phase === "reopen") {
          const refreshed = await js(
            "window.inferint.call('refresh',connection().id)",
          );
          assert(refreshed.models.some((m) => m.id === models[1]));
        }
        const result = await snapshot();
        assert.equal(result.total, 1);
        assert.equal(result.selected, result.model);
        if (!live) assert.equal(result.messages.length, imageRoot ? 10 : 6);
        if (imageRoot) {
          const tool = result.messages.find(m => m.role === "tool");
          assert.ok(tool, JSON.stringify(result));
          const descriptor = JSON.parse(tool.content);
          assert.equal(descriptor.ok, true, tool.content);
          verifyHandoff?.();
          const selector = "#messages .sprite-result img";
          await wait("document.querySelector('" + selector + "')?.naturalWidth===1024");
          assert.equal(await js("document.querySelector('" + selector + "').naturalHeight"), 768);
          assert(await js("$('image-job-status').hidden"));
          await js("setView('studio')");
          await wait("document.querySelector('#image-studio-panel .studio-preview')?.naturalWidth===1024");
          await wait("$('studio-plan')?.textContent.includes('RAM needed')");
          assert.equal(await js("$('studio-backend').value"),descriptor.imageBackend);
          await js("setView('chat')");
          console.log(phase, "verified studio plan, preview and inline sprite", descriptor.artifactId);
        }
        if(r02&&live){
          assert(await js("!$('chat-activity').hidden&&!$('chat-activity').open"));
          await js("$('chat-activity').querySelector('summary').click()");
          await wait("$('chat-activity').querySelectorAll('li').length>0");
          assert(await js("!document.querySelector('#messages .tool')"));
          console.log("Verified collapsed activity, expanded request records and chat separation");
        }
        assert.equal(
          new Set(result.messages.map((m) => m.id)).size,
          result.messages.length,
        );
        assert.deepEqual(
          result.messages
            .filter((m) => m.role === "user")
            .map((m) => m.content),
          prompts,
        );
        const replies = result.messages.filter(
          (m) =>
            m.role === "assistant" &&
            m.content &&
            !m.groundingDraft &&
            !m.tool_calls?.length,
        );
        assert.deepEqual(
          replies.map((m) => m.status),
          prompts.map((_, i) => i === 1 ? "interrupted" : "complete"),
        );
        if (!live) {
          assert.equal(result.model, models[1]);
          assert.deepEqual(
            replies.map((m) => m.content),
            prompts.map((_, i) => i === 1 ? "Inferint " : answer),
          );
        } else {
          console.log(
            r02?"Ollama":"llama.cpp",
            result.model,
            replies.map((m) => m.content.slice(0, 50)),
          );
          assert.match(replies[0].content.trim(), /^ORANGE$/i);
          assert.match(replies[2].content.trim(), /^PURPLE$/i);
        }
        await wait(
          "document.querySelectorAll('#messages .message.user').length===" + prompts.length + " && document.querySelectorAll('#messages .message.assistant').length===" + prompts.length,
        );
        if (phase === "reopen")
          assert.deepEqual(
            result,
            JSON.parse(fs.readFileSync(path.join(root, "chat.json"), "utf8")),
          );
        fs.writeFileSync(
          path.join(root, phase + ".json"),
          JSON.stringify(result),
        );
        await delay(750);
        win.close();
      });
    });
    process.argv.push("--web-ui-test");
    require("../src/main.cjs");
  })
  .catch(fail);
